import type { DemoApi } from "./contracts";
import { DEMO_DATE, type Locale } from "../domain/types";
import { DomainError } from "../domain/rules";

export interface AgentContext {
  pathname: string;
  search: string;
  locale: Locale;
}
export interface AgentReply {
  text: string;
  link?: { to: string; label: string };
  locale?: Locale;
  proposal?: AgentProposal;
}
export interface AgentProposal {
  title: string;
  execute: () => Promise<AgentReply>;
}
export interface AgentTransport {
  send(message: string, context: AgentContext): Promise<AgentReply>;
}

// Local, explicit command matching. A real agent backend can replace this adapter.
// All data access stays behind DemoApi, including validation and subscriptions.
export class DemoAgentTransport implements AgentTransport {
  constructor(private readonly api: DemoApi) {}

  async send(message: string, context: AgentContext): Promise<AgentReply> {
    const text = message.trim();
    const t = (zh: string, en: string) =>
      context.locale === "zh-CN" ? zh : en;
    const date = new URLSearchParams(context.search).get("date") || DEMO_DATE;
    const propose = (
      title: string,
      execute: () => Promise<AgentReply>,
    ): AgentReply => {
      const revision = this.api.revision();
      let completed = false;
      let running = false;
      return {
        text: t("请确认以下操作。", "Please confirm this operation."),
        proposal: {
          title,
          execute: async () => {
            if (completed || running)
              throw new Error("Operation already submitted");
            // A reset or concurrent edit invalidates the preview, including its target.
            if (this.api.revision() !== revision)
              throw new DomainError("VERSION_CONFLICT");
            running = true;
            try {
              const result = await execute();
              completed = true;
              return result;
            } finally {
              running = false;
            }
          },
        },
      };
    };

    if (/^(切换英文|切换为英文|switch to english)$/i.test(text)) {
      return propose(
        t("将界面语言切换为 English", "Switch interface to English"),
        async () => ({ text: "Switched to English.", locale: "en-US" }),
      );
    }
    if (/^(切换中文|切换为中文|switch to chinese)$/i.test(text)) {
      return propose(
        t("将界面语言切换为简体中文", "Switch interface to Chinese"),
        async () => ({ text: "已切换为简体中文。", locale: "zh-CN" }),
      );
    }
    if (/^(查看经营概览|查询经营数据|business overview)$/i.test(text)) {
      const metrics = await this.api.getMetrics({
        from: DEMO_DATE,
        to: DEMO_DATE,
      });
      const money = (value: string | null) =>
        value === null
          ? "—"
          : new Intl.NumberFormat(context.locale, {
              style: "currency",
              currency: "USD",
            }).format(Number(value));
      return {
        text:
          t(
            `${DEMO_DATE} 演示经营数据\n净销售：${money(metrics.sales)}\n已审核采购：${money(metrics.purchase)}\n现金净流量：${money(metrics.cash)}\n待审核：${metrics.pending} 张`,
            `${DEMO_DATE} demo overview\nNet sales: ${money(metrics.sales)}\nApproved purchases: ${money(metrics.purchase)}\nNet cash flow: ${money(metrics.cash)}\nPending review: ${metrics.pending}`,
          ) +
          (metrics.complete
            ? ""
            : t(
                "\n数据覆盖不完整，请查看来源。",
                "\nCoverage is incomplete. Review the sources.",
              )),
        link: {
          to: `/dashboard?from=${DEMO_DATE}&to=${DEMO_DATE}`,
          label: t("打开经营概览", "Open overview"),
        },
      };
    }
    if (/^(查看待审核发票|待审核发票|pending invoices)$/i.test(text)) {
      const range = { from: "2026-10-03", to: DEMO_DATE };
      const result = await this.api.listInvoices({
        ...range,
        status: "NEEDS_REVIEW",
        page: 1,
        pageSize: 5,
      });
      return {
        text:
          t(
            `演示日期范围 ${range.from} 至 ${range.to}：共 ${result.total} 张待审核发票。`,
            `Demo range ${range.from} to ${range.to}: ${result.total} invoices pending review.`,
          ) +
          "\n" +
          result.items.map((x) => `${x.number} · USD ${x.total}`).join("\n") +
          (result.total > 5
            ? t("\n仅展示前 5 张。", "\nShowing the first 5.")
            : ""),
        link: {
          to: `/invoices?from=${range.from}&to=${range.to}&status=NEEDS_REVIEW`,
          label: t("查看发票列表", "View invoices"),
        },
      };
    }
    if (/^(创建示例发票|新增示例发票|create sample invoice)$/i.test(text)) {
      const operationId = crypto.randomUUID();
      return propose(
        t(
          "新增一张 USD 500.00 的示例发票并模拟识别，不会自动审核。",
          "Create a USD 500.00 sample invoice and simulate extraction; no automatic approval.",
        ),
        async () => {
          const invoice = await this.api.createSample(operationId);
          await this.api.processInvoice(invoice.id);
          return {
            text: t(
              "示例发票已创建，等待审核。",
              "Sample invoice created and ready for review.",
            ),
            link: {
              to: `/invoices/${invoice.id}`,
              label: t("打开新发票", "Open new invoice"),
            },
          };
        },
      );
    }
    if (/^(生成每日摘要|生成摘要|generate daily digest)$/i.test(text)) {
      const operationId = crypto.randomUUID();
      return propose(
        t(
          `生成 ${date} 的规则摘要新版本（非 AI 分析）。`,
          `Generate a new rule-based digest for ${date} (not AI analysis).`,
        ),
        async () => {
          const digest = await this.api.generateDigest(date, operationId);
          return {
            text: t(
              `已生成 ${date} 摘要 v${digest.version}。`,
              `Generated ${date} digest v${digest.version}.`,
            ),
            link: {
              to: `/digests?date=${date}`,
              label: t("查看每日摘要", "View daily digest"),
            },
          };
        },
      );
    }
    const rename = text.match(
      /^(?:把当前发票号改为|修改当前发票号为|rename current invoice to)\s*([A-Za-z0-9][A-Za-z0-9_-]{0,63})$/i,
    );
    if (rename) {
      const id = context.pathname.match(/^\/invoices\/([^/]+)$/)?.[1];
      if (!id)
        return {
          text: t(
            "请先打开发票详情，再发送修改命令。",
            "Open an invoice detail page first, then send the rename command.",
          ),
        };
      const invoice = await this.api.getInvoice(decodeURIComponent(id));
      if (invoice.status !== "NEEDS_REVIEW") throw new DomainError("READ_ONLY");
      const command = {
        id: invoice.id,
        version: invoice.version,
        operationId: crypto.randomUUID(),
        draft: {
          vendorId: invoice.vendorId,
          number: rename[1],
          date: invoice.date,
          total: invoice.total,
          lines: invoice.lines,
        },
      };
      return propose(
        t(
          `发票 ${invoice.number} → ${rename[1]}。仅保存草稿，不审核；页面将刷新，尚未保存的编辑会被丢弃。`,
          `Rename ${invoice.number} → ${rename[1]}. Save draft only; the page will refresh and discard unsaved edits.`,
        ),
        async () => {
          const saved = await this.api.saveInvoice(command);
          return {
            text: t(
              `发票号已更新为 ${saved.number}，页面已同步最新草稿。`,
              `Invoice number updated to ${saved.number}. The page now reflects the saved draft.`,
            ),
            link: {
              to: "/invoices",
              label: t("返回发票列表", "Back to invoices"),
            },
          };
        },
      );
    }
    return {
      text: t(
        "这是本地规则演示，尚未接入大模型。支持以下单条指令：\n• 查看经营概览\n• 查看待审核发票\n• 创建示例发票\n• 生成每日摘要\n• 切换英文 / 切换中文\n• 把当前发票号改为 DEMO-2026（在待审核发票详情页）\n暂不支持删除或任意自然语言请求。",
        "This is a local rule-based demo, not an LLM. Supported single commands:\n• Business overview\n• Pending invoices\n• Create sample invoice\n• Generate daily digest\n• Switch to English / Switch to Chinese\n• Rename current invoice to DEMO-2026 (on a pending invoice detail page)\nDeletion and arbitrary natural-language requests are not supported.",
      ),
    };
  }
}
