import { DigestOverview } from "./Digests";
import { SalesSources } from "./SalesSources";
import { pendingPos } from "../domain/pos";
import { CashBreakdown } from "./Transactions";
import { Link } from "react-router-dom";
import {
  DollarOutlined,
  ShoppingCartOutlined,
  TeamOutlined,
  SwapOutlined,
  CheckCircleOutlined,
  FileTextOutlined,
} from "@ant-design/icons";
import { useApi, useLocale, useQuery } from "../app/context";
import { Alert, Button, Tag } from "../ui";
import {
  PageTitle,
  QueryState,
  RangePicker,
  useRange,
  InvoiceLink,
  SourceLink,
  NoData,
} from "../ui/shared";
import { nameOf, vendors } from "../domain/types";
import { cents } from "../domain/rules";
export function Dashboard() {
  const api = useApi();
  const { t, locale, format } = useLocale();
  const { range, params, setParams } = useRange();
  const q = useQuery("dashboard" + JSON.stringify(range), async () => ({
    metrics: await api.getMetrics(range),
    ledger: await api.getLedger(),
    pos: await api.getPos(),
    pending: await api.listInvoices({
      ...range,
      status: "NEEDS_REVIEW",
      page: 1,
      pageSize: 5,
    }),
    trend: await api.getDays({ from: "2026-11-25", to: "2026-12-01" }),
  }));
  const m = q.data?.metrics;
  const cards = m
    ? [
        {
          label: t("净销售额", "Net sales"),
          salesSource: true,
          value: m.sales,
          icon: <DollarOutlined />,
          tone: "blue",
          note: t("不含税费与小费", "Excludes taxes and tips"),
        },
        {
          label: t("已审核采购", "Approved purchases"),
          value: m.purchase,
          icon: <ShoppingCartOutlined />,
          tone: "purple",
          note: t("仅统计已审核发票和信用单", "Approved invoices less credits"),
          link: true,
        },
        {
          label: t("人工成本", "Labor cost"),
          value: m.labor,
          icon: <TeamOutlined />,
          tone: "orange",
          note: t(
            "独立模拟数据，非 POS 接口",
            "Independent mock data, not POS",
          ),
        },
        {
          label: t("现金净流量", "Net cash flow"),
          value: m.cash,
          icon: <SwapOutlined />,
          tone: "green",
          note: t("入账流水流入减流出", "Posted cash in less cash out"),
        },
      ]
    : [];
  return (
    <div className="dashboard-page">
      <PageTitle
        title={t("经营概览", "Business overview")}
        description={t(
          "看清门店经营，让每一笔采购都有据可查。",
          "A clear view of your restaurant, with every purchase traceable.",
        )}
        actions={
          <RangePicker
            range={range}
            onChange={(value) => {
              setParams({ ...Object.fromEntries(params), ...value });
            }}
          />
        }
      />
      {params.get("sales") === "1" && (
        <SalesSources
          range={range}
          onClose={() => {
            const next = new URLSearchParams(params);
            next.delete("sales");
            setParams(next);
          }}
        />
      )}
      <QueryState {...q}>
        {m && (
          <>
            {q.data && pendingPos(q.data.pos, range).length > 0 && (
              <Alert
                className="spaced"
                type="warning"
                showIcon
                message={t(
                  "POS 同步尚未完整：当前指标只包含已成功分片，请重试缺失数据。",
                  "POS sync is incomplete: metrics contain successful shards only. Retry missing data.",
                )}
                description={
                  <Link to="/connections">
                    {t("查看同步记录", "View sync history")}
                  </Link>
                }
              />
            )}
            <div className="metric-grid">
              {cards.map((card) => (
                <section className="metric panel" key={card.label}>
                  <div className="metric-heading">
                    <span>{card.label}</span>
                    <span className={"metric-icon " + card.tone}>
                      {card.icon}
                    </span>
                  </div>
                  <div
                    className="metric-value"
                    data-testid={card.link ? "purchase-total" : undefined}
                  >
                    {format(card.value)}
                  </div>
                  <p>{card.note}</p>
                  {card.salesSource && (
                    <Link
                      to={
                        "/dashboard?" +
                        new URLSearchParams({
                          ...Object.fromEntries(params),
                          ...range,
                          sales: "1",
                        })
                      }
                    >
                      {t("查看销售来源", "View sales sources")}
                    </Link>
                  )}
                  {card.link && (
                    <SourceLink range={range}>
                      {t("查看采购来源", "View purchase sources")}
                    </SourceLink>
                  )}
                </section>
              ))}
            </div>
            <div className="dashboard-actions">
              <section className="welcome">
                <div>
                  <span className="welcome-eyebrow">
                    {t("经营工作台", "Your business workspace")}
                  </span>
                  <h2>
                    {m.pending
                      ? t(
                          `有 ${m.pending} 张发票等待你审核`,
                          `You have ${m.pending} invoices to review`,
                        )
                      : t(
                          "当前期间的发票已处理完成",
                          "Invoices for this period are up to date",
                        )}
                  </h2>
                  <p>
                    {t(
                      "审核后，采购指标、成本构成与待办会同步更新。",
                      "Approval updates purchase metrics, cost breakdowns and your to-do list.",
                    )}
                  </p>
                  <Link
                    to={
                      "/invoices?" +
                      new URLSearchParams({ ...range, status: "NEEDS_REVIEW" })
                    }
                  >
                    <Button type="primary">
                      {t("查看待审核发票", "Review invoices")}
                    </Button>
                  </Link>
                </div>
              </section>
              <DigestOverview range={range} />
            </div>
            <section className="panel spaced">
              {q.data && <CashBreakdown ledger={q.data.ledger} range={range} />}
            </section>
            <div className="two-column">
              <section className="panel">
                <div className="section-heading">
                  <h2>{t("近 7 日净销售", "Net sales · last 7 days")}</h2>
                  <Tag>{t("固定演示趋势", "Fixed demo period")}</Tag>
                </div>
                {q.data?.trend.length ? (
                  <div
                    className="bar-chart"
                    role="img"
                    aria-label={t(
                      "11月25日至12月1日销售趋势",
                      "Sales from Nov 25 to Dec 1",
                    )}
                  >
                    {q.data.trend.map((day) => (
                      <div className="bar-column" key={day.date}>
                        <span>{format(day.sales)}</span>
                        <div
                          style={{
                            height: Math.max(8, cents(day.sales) / 6500),
                          }}
                        />
                        <small>{day.date.slice(5)}</small>
                      </div>
                    ))}
                  </div>
                ) : (
                  <NoData />
                )}
                <p className="muted">
                  {t(
                    "2026-11-25 至 2026-12-01 · 合成 POS 数据",
                    "Nov 25 – Dec 1, 2026 · Synthetic POS data",
                  )}
                </p>
              </section>
              <section className="panel">
                <div className="section-heading">
                  <h2>{t("待处理事项", "To do")}</h2>
                  <Tag color="orange" data-testid="pending-count">
                    {m.pending}
                  </Tag>
                </div>
                {q.data?.pending.items.length ? (
                  q.data.pending.items.map((invoice) => (
                    <div className="todo" key={invoice.id}>
                      <div className="todo-icon">
                        <FileTextOutlined />
                      </div>
                      <div>
                        <strong>
                          {nameOf(vendors, invoice.vendorId, locale)}
                        </strong>
                        <p>
                          {invoice.number} · {format(invoice.total)}
                        </p>
                      </div>
                      <InvoiceLink id={invoice.id}>
                        {t("审核", "Review")}
                      </InvoiceLink>
                    </div>
                  ))
                ) : (
                  <div className="all-done">
                    <CheckCircleOutlined />
                    <p>
                      {t(
                        "当前期间没有待审核发票",
                        "No invoices awaiting review in this period",
                      )}
                    </p>
                  </div>
                )}
                <div className="source-health">
                  <span>{t("数据完整性", "Data completeness")}</span>
                  <Tag color={m.complete ? "success" : "warning"}>
                    {m.complete
                      ? t("样本覆盖完整", "Sample coverage complete")
                      : t("部分数据 / 未覆盖", "Partial / uncovered")}
                  </Tag>
                </div>
                <p className="muted">
                  {t(
                    "未审核发票不计入采购。人工数据为独立模拟样本。",
                    "Unapproved invoices are excluded. Labor data is simulated separately.",
                  )}
                </p>
              </section>
            </div>
          </>
        )}
      </QueryState>
    </div>
  );
}
