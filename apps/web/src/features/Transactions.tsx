import { DigestNotice } from "./DigestNotice";
import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  ReloadOutlined,
  PlusOutlined,
  DeleteOutlined,
} from "@ant-design/icons";
import { useApi, useLocale, useQuery, errorText } from "../app/context";
import {
  Button,
  Modal,
  SearchInput,
  SelectFilter,
  Table,
  Pagination,
  Tag,
  Alert,
  Drawer,
  Select,
  InputNumber,
  FeedbackProvider,
} from "../ui";
import { DateRangeFilter, useRange, NoData, QueryState } from "../ui/shared";
import {
  cashCategories,
  nameOf,
  vendors,
  type Transaction,
  type Ledger,
  type TransactionDraft,
  type Invoice,
  type Range,
} from "../domain/types";
import { cents, money, inRange } from "../domain/rules";
import { cashSummary, invoicePaid } from "../domain/transactions";

export function Transactions() {
  const api = useApi();
  const { t, locale, format } = useLocale();
  const location = useLocation();
  const { range, params, setParams } = useRange("2026-10-03");
  const q = useQuery("ledger", () => api.getLedger());
  const [editor, setEditor] = useState<{
    tx: Transaction;
    mode: "classify" | "payments";
  }>();
  const selected = q.data?.transactions.find(
    (x) => x.id === params.get("detail"),
  );
  const update = (values: Record<string, string>) =>
    setParams({ ...Object.fromEntries(params), page: "1", ...values });
  const rows = (q.data?.transactions || [])
    .filter(
      (x) =>
        inRange(x.date, range) &&
        (!params.get("status") || x.status === params.get("status")) &&
        (!params.get("category") ||
          x.allocations.some((a) => a.categoryId === params.get("category"))) &&
        (!params.get("direction") || x.direction === params.get("direction")) &&
        (!params.get("external") || !x.internal) &&
        [x.id, x.description, nameOf(vendors, x.vendorId || "", locale)]
          .join(" ")
          .toLowerCase()
          .includes((params.get("search") || "").toLowerCase()),
    )
    .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  const page = Math.min(
    Math.max(1, Number(params.get("page")) || 1),
    Math.max(1, Math.ceil(rows.length / 8)),
  );
  const status = (x: Transaction) => (
    <Tag color={x.status === "POSTED" ? "success" : "warning"}>
      {x.status === "POSTED" ? t("已入账", "Posted") : t("待入账", "Pending")}
    </Tag>
  );
  const closeDetail = () => {
    const next = new URLSearchParams(params);
    next.delete("detail");
    setParams(next);
  };
  return (
    <>
      <section
        className="panel list-panel"
        aria-label={t("资金流水", "Transactions")}
      >
        <h1 className="sr-only">{t("资金流水", "Transactions")}</h1>
        <div className="list-toolbar">
          <SearchInput
            aria-label={t("搜索流水", "Search transactions")}
            placeholder={t(
              "搜索流水编号、摘要或供应商",
              "Search ID, description or vendor",
            )}
            value={params.get("search") || ""}
            onSearch={(value) => update({ search: value || "" })}
          />
          <Tag>{t("模拟银行流水 · USD", "Mock bank transactions · USD")}</Tag>
        </div>
        <div className="filter-row">
          <SelectFilter
            label={t("入账状态", "Posting status")}
            value={params.get("status") || ""}
            options={[
              { value: "POSTED", label: t("已入账", "Posted") },
              { value: "PENDING", label: t("待入账", "Pending") },
            ]}
            onChange={(v) => update({ status: String(v) })}
          />
          <SelectFilter
            label={t("分类", "Category")}
            value={params.get("category") || ""}
            options={cashCategories.map((c) => ({
              value: c.id,
              label: nameOf(cashCategories, c.id, locale),
            }))}
            onChange={(v) => update({ category: String(v) })}
          />
          <SelectFilter
            label={t("方向", "Direction")}
            value={params.get("direction") || ""}
            options={[
              { value: "IN", label: t("流入", "Inflow") },
              { value: "OUT", label: t("流出", "Outflow") },
            ]}
            onChange={(v) => update({ direction: String(v) })}
          />
          <DateRangeFilter range={range} onChange={(v) => update({ ...v })} />
          <Button
            type="text"
            icon={<ReloadOutlined />}
            onClick={() => setParams({})}
          >
            {t("重置", "Reset")}
          </Button>
          {params.get("external") && (
            <Tag closable onClose={() => update({ external: "" })}>
              {t("排除内部转账", "Excluding transfers")}
            </Tag>
          )}
        </div>
        {Boolean(q.error) && (
          <Alert type="error" message={errorText(q.error, locale)} />
        )}
        <Table<Transaction>
          rowKey="id"
          loading={q.loading}
          dataSource={rows.slice((page - 1) * 8, page * 8)}
          pagination={false}
          scroll={{ x: 1100 }}
          locale={{ emptyText: <NoData /> }}
          columns={[
            {
              title: t("流水 / 摘要", "Transaction / Description"),
              key: "description",
              render: (_, x) => (
                <>
                  <Button
                    type="link"
                    className="table-link"
                    onClick={() =>
                      setParams({ ...Object.fromEntries(params), detail: x.id })
                    }
                  >
                    {x.id}
                  </Button>
                  <div className="muted">
                    {x.description.split(" / ")[locale === "zh-CN" ? 1 : 0] ||
                      x.description}
                  </div>
                </>
              ),
            },
            { title: t("流水日期", "Transaction date"), dataIndex: "date" },
            {
              title: t("状态", "Status"),
              key: "status",
              render: (_, x) => status(x),
            },
            {
              title: t("分类", "Category"),
              key: "category",
              render: (_, x) => (
                <>
                  {x.internal ? (
                    <Tag>{t("内部转账", "Internal transfer")}</Tag>
                  ) : (
                    x.allocations.map((a, i) => (
                      <Tag key={i}>
                        {nameOf(cashCategories, a.categoryId, locale)}
                      </Tag>
                    ))
                  )}
                </>
              ),
            },
            {
              title: t("金额 (USD)", "Amount (USD)"),
              key: "amount",
              align: "right",
              render: (_, x) => (
                <span className="amount">
                  {x.direction === "IN" ? "+" : "−"}
                  {format(x.amount)}
                  {params.get("category") && (
                    <small className="credit-label">
                      {t("本分类 ", "This category ")}
                      {format(
                        money(
                          x.allocations
                            .filter(
                              (a) => a.categoryId === params.get("category"),
                            )
                            .reduce((n, a) => n + cents(a.amount), 0),
                        ),
                      )}
                    </small>
                  )}
                </span>
              ),
            },
            {
              title: t("已关联付款", "Linked payment"),
              key: "payment",
              align: "right",
              render: (_, x) =>
                format(
                  money(x.payments.reduce((n, p) => n + cents(p.amount), 0)),
                ),
            },
            {
              title: t("操作", "Action"),
              key: "action",
              align: "right",
              render: (_, x) => (
                <Button
                  type="link"
                  className="table-link"
                  onClick={() =>
                    setParams({ ...Object.fromEntries(params), detail: x.id })
                  }
                >
                  {t("查看", "View")}
                </Button>
              ),
            },
          ]}
        />
        <div className="list-footer">
          <span>
            {t(`共 ${rows.length} 笔流水`, `${rows.length} transactions`)}
          </span>
          <Pagination
            current={page}
            pageSize={8}
            total={rows.length}
            showSizeChanger={false}
            onChange={(p) =>
              setParams({ ...Object.fromEntries(params), page: String(p) })
            }
          />
        </div>
        <p className="muted">
          {t(
            "待入账与内部转账不计入现金净流量；分类汇总按支出拆分金额统计。",
            "Pending items and internal transfers are excluded from net cash flow. Category totals use allocated outflows.",
          )}
        </p>
        {q.data && <CashBreakdown ledger={q.data} range={range} />}
      </section>
      <Drawer
        width={600}
        title={t("流水详情", "Transaction details")}
        open={Boolean(params.get("detail"))}
        onClose={closeDetail}
      >
        <DigestNotice />
        {selected && q.data ? (
          <>
            <h2>{selected.id}</h2>
            <p>{selected.description}</p>
            <div className="transaction-facts">
              <span>{selected.date}</span>
              {status(selected)}
              <strong>
                {selected.direction === "IN" ? "+" : "−"}
                {format(selected.amount)}
              </strong>
            </div>
            <p className="muted">
              {nameOf(vendors, selected.vendorId || "", locale)} ·{" "}
              {selected.internal
                ? t(
                    "内部转账，不计入现金净流量",
                    "Internal transfer, excluded from cash flow",
                  )
                : t("外部流水", "External transaction")}
            </p>
            <div className="section-heading">
              <h3>{t("分类与金额拆分", "Categories & splits")}</h3>
              <Button
                onClick={() =>
                  setEditor({ tx: structuredClone(selected), mode: "classify" })
                }
              >
                {t("分类 / 拆分", "Classify / Split")}
              </Button>
            </div>
            {selected.allocations.map((a, i) => (
              <div className="transaction-line" key={i}>
                <span>{nameOf(cashCategories, a.categoryId, locale)}</span>
                <strong>{format(a.amount)}</strong>
              </div>
            ))}
            <div className="section-heading spaced">
              <h3>{t("发票付款关联", "Invoice payments")}</h3>
              <Button
                disabled={
                  selected.status !== "POSTED" ||
                  selected.direction !== "OUT" ||
                  selected.internal
                }
                onClick={() =>
                  setEditor({ tx: structuredClone(selected), mode: "payments" })
                }
              >
                {t("管理关联", "Manage links")}
              </Button>
            </div>
            <p className="muted">
              {t(
                "仅支持同供应商已审核普通发票。关联不改变采购或现金流。",
                "Approved invoices from the same vendor only. Linking does not change purchases or cash flow.",
              )}
            </p>
            {selected.payments.map((p) => (
              <div className="transaction-line" key={p.invoiceId}>
                <Link
                  to={
                    "/invoices/" +
                    p.invoiceId +
                    "?back=" +
                    encodeURIComponent(location.pathname + location.search)
                  }
                >
                  {q.data?.invoices.find((i) => i.id === p.invoiceId)?.number ||
                    p.invoiceId}
                </Link>
                <strong>{format(p.amount)}</strong>
              </div>
            ))}
            <p>
              {t("尚未关联金额", "Unlinked amount")}:{" "}
              {format(
                money(
                  cents(selected.amount) -
                    selected.payments.reduce((n, p) => n + cents(p.amount), 0),
                ),
              )}
            </p>
            <h3>{t("操作记录", "Activity")}</h3>
            {q.data.events
              .filter((e) => e.transactionId === selected.id)
              .slice()
              .reverse()
              .map((e) => (
                <p className="muted" key={e.id}>
                  Alex ·{" "}
                  {new Date(e.time).toLocaleString(locale, {
                    timeZone: "America/New_York",
                  })}{" "}
                  ET · v{e.after.version} ·{" "}
                  {t(
                    "更新分类 / 付款关联",
                    "Updated classification / payments",
                  )}
                </p>
              ))}
          </>
        ) : (
          <QueryState loading={q.loading} error={q.error}>
            <NoData />
          </QueryState>
        )}
      </Drawer>
      {editor && q.data && (
        <TransactionEditor
          tx={editor.tx}
          mode={editor.mode}
          ledger={q.data}
          onClose={() => setEditor(undefined)}
        />
      )}
    </>
  );
}

function normalized(value: string | number | null) {
  if (value === null || value === "") return "";
  const raw = String(value);
  const [whole, fraction = ""] = raw.split(".");
  return /^\d+(\.\d{0,2})?$/.test(raw)
    ? whole + "." + fraction.padEnd(2, "0")
    : raw;
}
function TransactionEditor({
  tx,
  mode,
  ledger,
  onClose,
}: {
  tx: Transaction;
  mode: "classify" | "payments";
  ledger: Ledger;
  onClose: () => void;
}) {
  const api = useApi();
  const { t, locale, format } = useLocale();
  const { message } = FeedbackProvider.useApp();
  const initial = { allocations: tx.allocations, payments: tx.payments };
  const [draft, setDraft] = useState<TransactionDraft>(
    structuredClone(initial),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [discard, setDiscard] = useState(false);
  const dirty = JSON.stringify(initial) !== JSON.stringify(draft);
  const [narrow, setNarrow] = useState(window.innerWidth < 768);
  useEffect(() => {
    const resize = () => setNarrow(window.innerWidth < 768);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const prevent = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", prevent);
    return () => window.removeEventListener("beforeunload", prevent);
  }, [dirty]);
  const close = () => {
    if (!busy) {
      if (dirty) setDiscard(true);
      else onClose();
    }
  };
  const save = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await api.saveTransaction({
        id: tx.id,
        version: tx.version,
        operationId: crypto.randomUUID(),
        draft,
      });
      message.success(
        t("已保存，关联指标已更新", "Saved. Linked metrics updated."),
      );
      onClose();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  let total: number | null = 0;
  try {
    total = (mode === "classify" ? draft.allocations : draft.payments).reduce(
      (n, a) => n + cents(a.amount),
      0,
    );
  } catch {
    total = null;
  }
  const eligible = ledger.invoices.filter(
    (i) =>
      i.status === "APPROVED" &&
      i.type === "INVOICE" &&
      i.vendorId === tx.vendorId,
  );
  return (
    <>
      <Modal
        open
        title={
          mode === "classify"
            ? t("流水分类与拆分", "Classify & split transaction")
            : t("管理发票付款关联", "Manage invoice payments")
        }
        subtitle={tx.id + " · " + format(tx.amount)}
        onClose={close}
        onConfirm={() => void save()}
        confirmText={
          busy ? t("保存中…", "Saving…") : t("保存更改", "Save changes")
        }
        confirmDisabled={busy}
        width={720}
        fullScreen={narrow}
      >
        <div className="transaction-editor-content">
          <p className="muted">
            {mode === "classify"
              ? t(
                  "每项金额大于零，合计必须等于流水金额。保存后同步更新支出分类汇总。",
                  "Each amount must be positive; the total must equal the transaction amount. Updates outflow category totals.",
                )
              : t(
                  "可部分付款或关联多张发票。移除行后保存即可解除关联；不改变已审核采购金额。",
                  "Partial payments and multiple invoices are supported. Remove a row and save to unlink. Approved purchases do not change.",
                )}
          </p>
          <fieldset className="transaction-fields" disabled={busy}>
            {mode === "classify"
              ? draft.allocations.map((a, i) => (
                  <div className="allocation-row" key={i}>
                    <label>
                      <span>
                        {t("分类", "Category")} {i + 1}
                      </span>
                      <Select
                        aria-label={t(`分类 ${i + 1}`, `Category ${i + 1}`)}
                        value={a.categoryId || undefined}
                        options={cashCategories.map((c) => ({
                          value: c.id,
                          label: nameOf(cashCategories, c.id, locale),
                        }))}
                        onChange={(categoryId) =>
                          setDraft({
                            ...draft,
                            allocations: draft.allocations.map((r, j) =>
                              i === j ? { ...r, categoryId } : r,
                            ),
                          })
                        }
                      />
                    </label>
                    <label>
                      <span>
                        {t("金额 (USD)", "Amount (USD)")} {i + 1}
                      </span>
                      <InputNumber
                        stringMode
                        min="0"
                        aria-label={t(
                          `拆分金额 ${i + 1}`,
                          `Split amount ${i + 1}`,
                        )}
                        value={a.amount}
                        onChange={(v) =>
                          setDraft({
                            ...draft,
                            allocations: draft.allocations.map((r, j) =>
                              i === j ? { ...r, amount: normalized(v) } : r,
                            ),
                          })
                        }
                      />
                    </label>
                    <Button
                      type="text"
                      danger
                      icon={<DeleteOutlined />}
                      aria-label={t(
                        `移除分类 ${i + 1}`,
                        `Remove category ${i + 1}`,
                      )}
                      onClick={() =>
                        setDraft({
                          ...draft,
                          allocations: draft.allocations.filter(
                            (_, j) => j !== i,
                          ),
                        })
                      }
                    />
                  </div>
                ))
              : draft.payments.map((p, i) => (
                  <div className="allocation-row" key={i}>
                    <label>
                      <span>
                        {t("发票", "Invoice")} {i + 1}
                      </span>
                      <Select
                        aria-label={t(
                          `关联发票 ${i + 1}`,
                          `Linked invoice ${i + 1}`,
                        )}
                        value={p.invoiceId || undefined}
                        options={eligible.map((inv) => ({
                          value: inv.id,
                          label:
                            inv.number +
                            " · " +
                            t("可用 ", "Available ") +
                            format(
                              money(
                                cents(inv.total) -
                                  invoicePaid(ledger, inv.id, tx.id),
                              ),
                            ),
                          disabled: draft.payments.some(
                            (a, j) => j !== i && a.invoiceId === inv.id,
                          ),
                        }))}
                        onChange={(invoiceId) =>
                          setDraft({
                            ...draft,
                            payments: draft.payments.map((r, j) =>
                              i === j ? { ...r, invoiceId } : r,
                            ),
                          })
                        }
                      />
                    </label>
                    <label>
                      <span>
                        {t("关联金额 (USD)", "Payment (USD)")} {i + 1}
                      </span>
                      <InputNumber
                        stringMode
                        min="0"
                        aria-label={t(
                          `关联金额 ${i + 1}`,
                          `Payment amount ${i + 1}`,
                        )}
                        value={p.amount}
                        onChange={(v) =>
                          setDraft({
                            ...draft,
                            payments: draft.payments.map((r, j) =>
                              i === j ? { ...r, amount: normalized(v) } : r,
                            ),
                          })
                        }
                      />
                    </label>
                    <Button
                      type="text"
                      danger
                      icon={<DeleteOutlined />}
                      aria-label={t(
                        `移除关联 ${i + 1}`,
                        `Remove payment ${i + 1}`,
                      )}
                      onClick={() =>
                        setDraft({
                          ...draft,
                          payments: draft.payments.filter((_, j) => j !== i),
                        })
                      }
                    />
                  </div>
                ))}
            <Button
              type="dashed"
              icon={<PlusOutlined />}
              disabled={busy || (mode === "payments" && !eligible.length)}
              onClick={() =>
                mode === "classify"
                  ? setDraft({
                      ...draft,
                      allocations: [
                        ...draft.allocations,
                        { categoryId: "", amount: "" },
                      ],
                    })
                  : setDraft({
                      ...draft,
                      payments: [
                        ...draft.payments,
                        { invoiceId: "", amount: "" },
                      ],
                    })
              }
            >
              {mode === "classify"
                ? t("添加拆分项", "Add split")
                : t("添加发票关联", "Add invoice payment")}
            </Button>
          </fieldset>
          {mode === "payments" && !eligible.length && (
            <Alert
              type="info"
              message={t(
                "没有可关联发票。请先审核此供应商的发票。",
                "No eligible invoices. Approve an invoice for this vendor first.",
              )}
            />
          )}
          <div className="sum-check spaced">
            <span>{t("合计 / 流水金额", "Total / Transaction")}</span>
            <strong>
              {total === null ? "—" : format(money(total))} /{" "}
              {format(tx.amount)}
            </strong>
          </div>
          {Boolean(error) && (
            <Alert type="error" showIcon message={errorText(error, locale)} />
          )}
        </div>
      </Modal>
      <Modal
        open={discard}
        title={t("放弃未保存的修改？", "Discard unsaved changes?")}
        onClose={() => setDiscard(false)}
        onConfirm={onClose}
        confirmText={t("放弃修改", "Discard changes")}
        width={480}
      >
        <p>
          {t(
            "关闭后将保留上次已保存的分类和付款关联。",
            "Previously saved categories and payment links will remain.",
          )}
        </p>
      </Modal>
    </>
  );
}

export function CashBreakdown({
  ledger,
  range,
}: {
  ledger: Ledger;
  range: Range;
}) {
  const { t, locale, format } = useLocale();
  const summary = cashSummary(ledger, range);
  const href = (extra: Record<string, string> = {}) =>
    "/transactions?" + new URLSearchParams({ ...range, ...extra });
  return (
    <section className="cash-summary">
      <div className="section-heading">
        <h2>
          {t("期间现金流与支出分类", "Period cash flow & outflow categories")}
        </h2>
        <Link to={href({ status: "POSTED", external: "1" })}>
          {t("查看入账来源", "View posted sources")}
        </Link>
      </div>
      <p className="muted">
        {t(
          "仅按日期区间汇总，不受列表其他筛选影响。",
          "Totals use the date range only, independent of other list filters.",
        )}
      </p>
      <div className="cash-totals">
        <span>
          {t("入账流入", "Posted inflow")}
          <strong>{format(summary.incoming)}</strong>
        </span>
        <span>
          {t("入账流出", "Posted outflow")}
          <strong>{format(summary.outgoing)}</strong>
        </span>
        <span>
          {t("现金净流量", "Net cash flow")}
          <strong>{format(summary.net)}</strong>
        </span>
      </div>
      <p className="muted">
        {t(
          "待入账流入 / 流出（不计入净流量）",
          "Pending inflow / outflow (excluded from net flow)",
        )}
        : {format(summary.pendingIn)} / {format(summary.pendingOut)}
      </p>
      {summary.categories.length ? (
        summary.categories.map((c) => (
          <div className="transaction-line" key={c.id}>
            <Link
              to={href({
                category: c.id,
                status: "POSTED",
                direction: "OUT",
                external: "1",
              })}
            >
              {nameOf(cashCategories, c.id, locale)}
            </Link>
            <strong>{format(c.amount)}</strong>
          </div>
        ))
      ) : (
        <NoData />
      )}
      <Link
        to={href({ category: "unclassified", status: "POSTED", external: "1" })}
      >
        {t(
          `待分类入账流水 ${summary.unclassified} 笔`,
          `Unclassified posted transactions: ${summary.unclassified}`,
        )}
      </Link>
    </section>
  );
}
export function InvoicePayments({ invoice }: { invoice: Invoice }) {
  const api = useApi();
  const { t, format } = useLocale();
  const q = useQuery("payments:" + invoice.id, () => api.getLedger());
  if (invoice.status !== "APPROVED" || invoice.type !== "INVOICE") return null;
  const paid = q.data ? invoicePaid(q.data, invoice.id) : 0;
  return (
    <section className="panel history-panel">
      <h2>{t("付款关联", "Linked payments")}</h2>
      <QueryState {...q}>
        {q.data && (
          <>
            <p>
              {t("已关联 / 剩余未付", "Linked / Outstanding")}:{" "}
              {format(money(paid))} /{" "}
              {format(money(cents(invoice.total) - paid))}
            </p>
            {q.data.transactions
              .filter((tx) =>
                tx.payments.some((p) => p.invoiceId === invoice.id),
              )
              .map((tx) => (
                <div className="transaction-line" key={tx.id}>
                  <Link to={"/transactions?detail=" + tx.id}>
                    {tx.id} · {tx.date}
                  </Link>
                  <strong>
                    {format(
                      tx.payments.find((p) => p.invoiceId === invoice.id)!
                        .amount,
                    )}
                  </strong>
                </div>
              ))}
            <p className="muted">
              {t(
                "付款关联与采购分别统计；此处金额为本地演示关联记录。",
                "Payments and purchases are counted separately. These are local demo links.",
              )}
            </p>
          </>
        )}
      </QueryState>
    </section>
  );
}
