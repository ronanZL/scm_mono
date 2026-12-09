import { useApi, useLocale, useQuery } from "../app/context";
import {
  PageTitle,
  RangePicker,
  useRange,
  QueryState,
  SourceLink,
  NoData,
} from "../ui/shared";
import { Segmented, Alert } from "../ui";
import { categories, vendors, nameOf } from "../domain/types";
import { cents } from "../domain/rules";
export function Costs() {
  const api = useApi();
  const { t, locale, format } = useLocale();
  const { range, params, setParams } = useRange();
  const dimension =
    params.get("dimension") === "vendor" ? "vendor" : "category";
  const q = useQuery("costs" + params.toString(), async () => ({
    metrics: await api.getMetrics(range),
    rows: await api.getCosts(range, dimension),
  }));
  const max = Math.max(
    1,
    ...(q.data?.rows.map((x) => Math.abs(cents(x.amount))) || []),
  );
  return (
    <>
      <PageTitle
        title={t("成本分析", "Purchase analysis")}
        description={t(
          "已审核采购构成，可追溯至每一张原始发票。",
          "Approved purchase breakdown, traceable to every source invoice.",
        )}
        actions={
          <RangePicker
            range={range}
            onChange={(value) =>
              setParams({ ...Object.fromEntries(params), ...value })
            }
          />
        }
      />
      <QueryState {...q}>
        {q.data && (
          <>
            <div className="cost-summary panel">
              <div>
                <p>{t("已审核采购合计", "Total approved purchases")}</p>
                <strong data-testid="cost-total">
                  {format(q.data.metrics.purchase)}
                </strong>
              </div>
              <div>
                <p>{t("来源单据", "Source documents")}</p>
                <strong>{q.data.metrics.approved}</strong>
              </div>
              <SourceLink range={range}>
                {t("查看全部来源", "View all sources")}
              </SourceLink>
            </div>
            <section className="panel">
              <div className="section-heading">
                <h2>{t("采购构成", "Purchase breakdown")}</h2>
                <Segmented
                  value={dimension}
                  options={[
                    { label: t("按类别", "By category"), value: "category" },
                    { label: t("按供应商", "By vendor"), value: "vendor" },
                  ]}
                  onChange={(value) =>
                    setParams({
                      ...Object.fromEntries(params),
                      dimension: value,
                    })
                  }
                />
              </div>
              {q.data.rows.length ? (
                q.data.rows.map((row) => (
                  <div className="cost-row" key={row.id}>
                    <div className="cost-row-top">
                      <span>
                        {nameOf(
                          dimension === "category" ? categories : vendors,
                          row.id,
                          locale,
                        )}
                      </span>
                      <strong>{format(row.amount)}</strong>
                      <SourceLink
                        range={range}
                        categoryId={
                          dimension === "category" ? row.id : undefined
                        }
                        vendorId={dimension === "vendor" ? row.id : undefined}
                      >
                        {t("来源明细", "Sources")}
                      </SourceLink>
                    </div>
                    <div className="cost-track">
                      <div
                        style={{
                          width:
                            (Math.abs(cents(row.amount)) / max) * 100 + "%",
                          background:
                            cents(row.amount) < 0 ? "#b7c2d3" : undefined,
                        }}
                      />
                    </div>
                  </div>
                ))
              ) : (
                <NoData />
              )}
            </section>
            <Alert
              className="spaced"
              type="info"
              showIcon
              message={t(
                "采购按单据日期统计，已减信用单。付款不再重复计入，采购额不等于实际耗用或利润。",
                "Purchases use document dates and subtract credits. Payments are not added again. Purchases are not consumption or profit.",
              )}
            />
          </>
        )}
      </QueryState>
    </>
  );
}
