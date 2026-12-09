import { DigestNotice } from "./DigestNotice";
import { useApi, useLocale, useQuery } from "../app/context";
import { Drawer, Table } from "../ui";
import { QueryState } from "../ui/shared";
import { money, cents } from "../domain/rules";
import { posAmount } from "../domain/pos";
import type { Range } from "../domain/types";
export function SalesSources({
  range,
  onClose,
}: {
  range: Range;
  onClose: () => void;
}) {
  const api = useApi();
  const { t, format } = useLocale();
  const q = useQuery("sales-sources" + JSON.stringify(range), () =>
    api.getSalesSources(range),
  );
  const rows = q.data
    ? [
        ...q.data.baseline.map((d) => ({
          id: "BASE-" + d.date,
          date: d.date,
          type: t("原始日汇总样本", "Baseline daily sample"),
          amount: d.sales,
          details: t(
            "既有合成汇总，非真实订单",
            "Existing synthetic aggregate, not real orders",
          ),
        })),
        ...q.data.records.map((r) => ({
          id: r.id,
          date: r.date,
          type:
            r.status === "CANCELLED"
              ? t("已取消订单", "Cancelled order")
              : r.kind === "REFUND"
                ? t("退款", "Refund")
                : t("订单", "Order"),
          amount: money(posAmount(r)),
          details:
            `v${r.version} · ` +
            t("原价/折扣/税/小费: ", "Gross/Discount/Tax/Tip: ") +
            [r.gross, r.discount, r.tax, r.tip].map(format).join(" / "),
        })),
      ].sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id))
    : [];
  return (
    <Drawer
      width={850}
      title={t("净销售来源", "Net sales sources")}
      open
      onClose={onClose}
    >
      <DigestNotice />
      <QueryState {...q}>
        <p>
          {range.from} ~ {range.to}
        </p>
        <h2>
          {t("净销售合计", "Net sales total")}:{" "}
          {format(money(rows.reduce((n, r) => n + cents(r.amount), 0)))}
        </h2>
        <p className="muted">
          {t(
            "原始样本 + 同步订单原价 − 折扣 − 退款；税和小费不计入，取消订单为零。退款归属退款发生日。未完成批次只包含已成功分片，完整性见概览。",
            "Baseline + synced gross − discounts − refunds. Tax/tips are excluded and cancelled orders contribute zero. Refunds use the refund date. Incomplete batches include successful shards only; see overview for coverage.",
          )}
        </p>
        <Table
          rowKey="id"
          dataSource={rows}
          scroll={{ x: 700 }}
          pagination={{ pageSize: 8, showSizeChanger: false }}
          columns={[
            { title: t("来源编号", "Source ID"), dataIndex: "id" },
            { title: t("日期", "Date"), dataIndex: "date" },
            {
              title: t("类型 / 口径", "Type / Basis"),
              key: "type",
              render: (_, r) => (
                <>
                  {r.type}
                  <p className="muted">{r.details}</p>
                </>
              ),
            },
            {
              title: t("净额 (USD)", "Net (USD)"),
              dataIndex: "amount",
              align: "right",
              render: format,
            },
          ]}
        />
      </QueryState>
    </Drawer>
  );
}
