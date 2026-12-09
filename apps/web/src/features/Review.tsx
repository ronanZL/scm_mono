import { InvoicePayments } from "./Transactions";
import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams, useBlocker } from "react-router-dom";
import {
  LeftOutlined,
  CheckOutlined,
  SaveOutlined,
  FileTextOutlined,
  ReloadOutlined,
  CheckCircleOutlined,
} from "@ant-design/icons";
import { useApi, useLocale, useQuery, errorText } from "../app/context";
import {
  Alert,
  Button,
  Modal,
  Input,
  InputNumber,
  Select,
  DatePicker,
  Form,
  Splitter,
  Segmented,
  FeedbackProvider,
  Tag,
} from "../ui";
import { PageTitle, QueryState, StatusTag, SourceLink } from "../ui/shared";
import {
  vendors,
  categories,
  nameOf,
  type Invoice,
  type InvoiceDraft,
} from "../domain/types";
import { cents, money, DomainError, validateDraft } from "../domain/rules";
import dayjs from "dayjs";
export function Review() {
  const { id } = useParams();
  const api = useApi();
  const q = useQuery("review:" + id, () => api.getInvoice(id!));
  return (
    <QueryState {...q}>
      {q.data && (
        <ReviewEditor key={q.data.id + ":" + q.data.version} invoice={q.data} />
      )}
    </QueryState>
  );
}
function ReviewEditor({ invoice }: { invoice: Invoice }) {
  const api = useApi();
  const { t, locale, format } = useLocale();
  const { message } = FeedbackProvider.useApp();
  const [params] = useSearchParams();
  const back =
    params.get("back")?.startsWith("/invoices") ||
    params.get("back")?.startsWith("/transactions?")
      ? params.get("back")!
      : "/invoices";
  const initial: InvoiceDraft = {
    vendorId: invoice.vendorId,
    number: invoice.number,
    date: invoice.date,
    total: invoice.total,
    lines: invoice.lines,
  };
  const [draft, setDraft] = useState<InvoiceDraft>(structuredClone(initial));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [confirm, setConfirm] = useState(false);
  const [tab, setTab] = useState("fields");
  const [narrow, setNarrow] = useState(window.innerWidth < 768);
  const dirty = JSON.stringify(initial) !== JSON.stringify(draft);
  const readOnly = invoice.status !== "NEEDS_REVIEW";
  const blocker = useBlocker(dirty && !busy);
  const history = useQuery("history:" + invoice.id, () =>
    api.getHistory(invoice.id),
  );
  useEffect(() => {
    const resize = () => setNarrow(window.innerWidth < 768);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const before = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", before);
    return () => window.removeEventListener("beforeunload", before);
  }, [dirty]);
  const errors = error instanceof DomainError ? error.fieldErrors : {};
  const update = (patch: Partial<InvoiceDraft>) => {
    setDraft({ ...draft, ...patch });
    setError(undefined);
  };
  const amountString = (value: string | number | null) => {
    if (value === null) return "";
    const s = String(value);
    return /^\d+(\.\d{0,2})?$/.test(s)
      ? s.split(".")[0] + "." + (s.split(".")[1] || "").padEnd(2, "0")
      : s;
  };
  const lineSum = (() => {
    try {
      return money(draft.lines.reduce((a, l) => a + cents(l.amount), 0));
    } catch {
      return null;
    }
  })();
  const field = (name: string) => ({
    validateStatus: errors[name] ? ("error" as const) : undefined,
    help: errors[name] ? errorText(errors[name], locale) : undefined,
  });
  const submit = async (approve: boolean) => {
    setBusy(true);
    setError(undefined);
    try {
      const command = {
        id: invoice.id,
        version: invoice.version,
        draft,
        operationId: crypto.randomUUID(),
      };
      await (approve ? api.approveInvoice(command) : api.saveInvoice(command));
      void message.success(
        approve
          ? t(
              "审核成功，采购指标与待办已更新",
              "Approved. Purchase metrics and to-do list updated.",
            )
          : t("草稿已保存", "Draft saved"),
      );
      setConfirm(false);
    } catch (e) {
      setError(e);
      setConfirm(false);
    } finally {
      setBusy(false);
    }
  };
  const requestApprove = () => {
    try {
      validateDraft(draft);
      setError(undefined);
      setConfirm(true);
    } catch (e) {
      setError(e);
    }
  };
  const retry = async () => {
    setBusy(true);
    try {
      await api.processInvoice(invoice.id);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  const original = (
    <div className="original-pane">
      <div className="section-heading">
        <h2>
          <FileTextOutlined /> {t("发票原件", "Source document")}
        </h2>
        <Tag>{t("虚构样本", "Synthetic sample")}</Tag>
      </div>
      <div className="paper-frame">
        <img
          src={
            "/demo-assets/" +
            (invoice.id.startsWith("INV-UPLOAD-")
              ? "INV-DEMO-001"
              : invoice.id) +
            ".svg"
          }
          alt={t(
            "发票原始样本，审核修改不会改变原件",
            "Original sample invoice. Review edits do not alter the source.",
          )}
        />
      </div>
      <p className="muted">
        {t(
          "原件保持不变；右侧为可编辑的模拟提取结果。上传演示复用同一原件，编号可编辑。",
          "The original is unchanged. Upload demonstrations reuse this sample; the extracted number is editable.",
        )}
      </p>
    </div>
  );
  const editor = (
    <div className="editor-pane">
      <div className="section-heading">
        <h2>{t("审核信息", "Review details")}</h2>
        <span className="muted">
          {t("版本", "Version")} {invoice.version}
        </span>
      </div>
      <Form layout="vertical" disabled={readOnly || busy} requiredMark={false}>
        <div className="form-grid">
          <Form.Item label={t("供应商", "Vendor")} {...field("vendorId")}>
            <Select
              aria-label={t("供应商", "Vendor")}
              value={draft.vendorId}
              options={vendors.map((v) => ({
                value: v.id,
                label: nameOf(vendors, v.id, locale),
              }))}
              onChange={(value) => update({ vendorId: String(value) })}
            />
          </Form.Item>
          <Form.Item
            label={t("发票编号", "Invoice number")}
            {...field("number")}
          >
            <Input
              aria-label={t("发票编号", "Invoice number")}
              trim={false}
              value={draft.number}
              onChange={(e) => update({ number: e.target.value })}
            />
          </Form.Item>
          <Form.Item label={t("单据日期", "Document date")} {...field("date")}>
            <DatePicker
              disabled={readOnly || busy}
              aria-label={t("单据日期", "Document date")}
              value={draft.date ? dayjs(draft.date) : null}
              onChange={(value) =>
                update({ date: value?.format("YYYY-MM-DD") || "" })
              }
            />
          </Form.Item>
          <Form.Item label={t("总额 (USD)", "Total (USD)")} {...field("total")}>
            <InputNumber
              aria-label={t("总额 (USD)", "Total (USD)")}
              stringMode
              controls={false}
              precision={2}
              value={draft.total}
              onChange={(value) => update({ total: amountString(value) })}
              style={{ width: "100%" }}
            />
          </Form.Item>
        </div>
        <div className="section-heading line-heading">
          <h3>{t("行项目与分类", "Line items & categories")}</h3>
          <span className="muted">
            {t("含税金额", "Tax-inclusive amounts")}
          </span>
        </div>
        {draft.lines.map((line, i) => (
          <div className="line-card" key={line.id}>
            <Form.Item
              label={t(`项目 ${i + 1}`, `Item ${i + 1}`)}
              {...field(`lines.${i}.description`)}
            >
              <Input
                aria-label={t(`项目 ${i + 1}`, `Item ${i + 1}`)}
                trim={false}
                value={line.description}
                onChange={(e) =>
                  update({
                    lines: draft.lines.map((x, j) =>
                      j === i ? { ...x, description: e.target.value } : x,
                    ),
                  })
                }
              />
            </Form.Item>
            <div className="form-grid">
              <Form.Item
                label={t("采购类别", "Purchase category")}
                {...field(`lines.${i}.categoryId`)}
              >
                <Select
                  aria-label={t(`项目 ${i + 1} 类别`, `Item ${i + 1} category`)}
                  value={line.categoryId}
                  options={categories.map((c) => ({
                    value: c.id,
                    label: nameOf(categories, c.id, locale),
                  }))}
                  onChange={(value) =>
                    update({
                      lines: draft.lines.map((x, j) =>
                        j === i ? { ...x, categoryId: String(value) } : x,
                      ),
                    })
                  }
                />
              </Form.Item>
              <Form.Item
                label={t("行金额 (USD)", "Line amount (USD)")}
                {...field(`lines.${i}.amount`)}
              >
                <InputNumber
                  aria-label={t(`项目 ${i + 1} 金额`, `Item ${i + 1} amount`)}
                  stringMode
                  precision={2}
                  controls={false}
                  value={line.amount}
                  onChange={(value) =>
                    update({
                      lines: draft.lines.map((x, j) =>
                        j === i ? { ...x, amount: amountString(value) } : x,
                      ),
                    })
                  }
                  style={{ width: "100%" }}
                />
              </Form.Item>
            </div>
          </div>
        ))}
        <div
          className={
            "sum-check " + (lineSum === draft.total ? "valid" : "invalid")
          }
        >
          <span>
            {lineSum === draft.total ? <CheckCircleOutlined /> : null}{" "}
            {t("行项目合计", "Line items total")}
          </span>
          <strong>{lineSum === null ? "—" : format(lineSum)}</strong>
        </div>
        {errors.lines && (
          <p className="field-error" role="alert">
            {errorText(errors.lines, locale)}
          </p>
        )}
      </Form>
      <div className="review-help">
        <h3>{t("审核后会发生什么？", "What happens after approval?")}</h3>
        <p>
          {t(
            "此发票按单据日期计入采购，并更新概览、成本构成和待办。不会生成第二笔付款成本。",
            "This invoice counts toward purchases on its document date, updating the dashboard, breakdowns and to-do list. It does not add another payment cost.",
          )}
        </p>
      </div>
    </div>
  );
  return (
    <>
      <Link className="back-link" to={back}>
        <LeftOutlined /> {t("返回发票列表", "Back to invoices")}
      </Link>
      <PageTitle
        title={invoice.number}
        description={
          nameOf(vendors, invoice.vendorId, locale) + " · " + invoice.date
        }
        actions={
          <>
            <StatusTag status={invoice.status} />
            {!readOnly && (
              <>
                <Button
                  icon={<SaveOutlined />}
                  loading={busy && !confirm}
                  disabled={busy}
                  onClick={() => void submit(false)}
                >
                  {t("保存草稿", "Save draft")}
                </Button>
                <Button
                  type="primary"
                  icon={<CheckOutlined />}
                  disabled={busy}
                  onClick={requestApprove}
                >
                  {t("审核通过", "Approve invoice")}
                </Button>
              </>
            )}
          </>
        }
      />
      {Boolean(error) && (
        <Alert
          className="spaced"
          type="error"
          showIcon
          message={errorText(error, locale)}
          action={
            error instanceof DomainError &&
            error.code === "VERSION_CONFLICT" ? (
              <Button onClick={() => window.location.reload()}>
                {t("重新载入", "Reload")}
              </Button>
            ) : undefined
          }
        />
      )}
      <Alert
        className="review-notice"
        type={invoice.status === "APPROVED" ? "success" : "info"}
        showIcon
        message={
          invoice.status === "APPROVED"
            ? t(
                "已审核并计入采购。此版本只读，不会重复累计。",
                "Approved and included in purchases. This version is read-only and cannot be counted twice.",
              )
            : t(
                "模拟提取结果，请对照原件确认供应商、金额与类别。",
                "Simulated extraction. Verify vendor, amounts and categories against the original.",
              )
        }
        action={
          invoice.status === "APPROVED" ? (
            <SourceLink range={{ from: invoice.date, to: invoice.date }}>
              {t("查看采购来源", "View purchase sources")}
            </SourceLink>
          ) : undefined
        }
      />
      {["FAILED", "INTERRUPTED", "UPLOADED"].includes(invoice.status) && (
        <Alert
          className="spaced"
          type="warning"
          message={t(
            "模拟处理尚未完成，可重新处理",
            "Simulated extraction is incomplete. Retry processing.",
          )}
          action={
            <Button
              loading={busy}
              icon={<ReloadOutlined />}
              onClick={() => void retry()}
            >
              {t("重新处理", "Retry processing")}
            </Button>
          }
        />
      )}
      <section className="panel review-panel">
        {narrow ? (
          <>
            <Segmented
              block
              value={tab}
              options={[
                { value: "fields", label: t("审核字段", "Review fields") },
                { value: "original", label: t("原件", "Original") },
              ]}
              onChange={(value) => setTab(value)}
            />
            {tab === "fields" ? editor : original}
          </>
        ) : (
          <Splitter>
            <Splitter.Panel defaultSize="45%" min="30%">
              {original}
            </Splitter.Panel>
            <Splitter.Panel min="40%">{editor}</Splitter.Panel>
          </Splitter>
        )}
      </section>
      <InvoicePayments invoice={invoice} />
      <section className="panel history-panel">
        <h2>{t("操作历史", "Activity history")}</h2>
        {history.data?.length ? (
          history.data.map((event) => (
            <div className="history-row" key={event.id}>
              <span className="history-dot" />
              <strong>
                {
                  {
                    CREATE: t("上传示例", "Sample uploaded"),
                    PROCESS: t("模拟提取完成", "Extraction simulated"),
                    SAVE: t("草稿已保存", "Draft saved"),
                    APPROVE: t("审核通过", "Approved"),
                    INTERRUPT: t("处理被中断", "Processing interrupted"),
                  }[event.action]
                }
              </strong>
              <span>
                Alex ·{" "}
                {new Date(event.time).toLocaleString(locale, {
                  timeZone: "America/New_York",
                })}{" "}
                ET
              </span>
              <span>
                v{event.after.version} · {format(event.after.total)}
              </span>
            </div>
          ))
        ) : (
          <p className="muted">
            {t(
              "初始演示样本，暂无操作记录。",
              "Initial demo sample. No activity yet.",
            )}
          </p>
        )}
      </section>
      <Modal
        open={confirm}
        title={t("确认审核通过", "Confirm approval")}
        onClose={() => {
          if (!busy) setConfirm(false);
        }}
        confirmText={
          busy
            ? t("正在审核…", "Approving…")
            : t("确认审核", "Confirm approval")
        }
        confirmDisabled={busy}
        onConfirm={() => void submit(true)}
        width={560}
        fullScreen={narrow}
      >
        <p>
          {t(
            "此发票将以以下金额计入采购：",
            "This invoice will count toward purchases at:",
          )}
        </p>
        <div className="approval-amount">{format(draft.total)}</div>
        <p>
          {draft.date} · {nameOf(vendors, draft.vendorId, locale)}
        </p>
        <Alert
          type="info"
          message={t(
            "审核后此版本只读；经营概览、成本分析和待办同步更新。",
            "After approval this version is read-only. Dashboard, purchase analysis and to-do list update together.",
          )}
        />
      </Modal>
      <Modal
        open={blocker.state === "blocked"}
        title={t("有未保存的修改", "Unsaved changes")}
        onClose={() => blocker.state === "blocked" && blocker.reset()}
        confirmText={t("放弃修改并离开", "Discard and leave")}
        onConfirm={() => blocker.state === "blocked" && blocker.proceed()}
        width={520}
      >
        <p>
          {t(
            "离开后本次未保存的输入将丢失。",
            "Leaving will discard your unsaved edits.",
          )}
        </p>
      </Modal>
    </>
  );
}
