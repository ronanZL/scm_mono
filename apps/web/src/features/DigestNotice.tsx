import { Link, useSearchParams } from "react-router-dom";
import { useApi, useLocale, useQuery, errorText } from "../app/context";
import { Alert } from "../ui";
export function DigestNotice() {
  const [params] = useSearchParams();
  const id = params.get("digest");
  return id ? <Notice id={id} /> : null;
}
function Notice({ id }: { id: string }) {
  const api = useApi();
  const { t, locale, format } = useLocale();
  const q = useQuery("digest-context:" + id, () => api.getDigest(id));
  if (q.error)
    return (
      <Alert
        className="spaced"
        type="warning"
        message={errorText(q.error, locale)}
      />
    );
  if (!q.data) return null;
  const { digest: d, stale } = q.data;
  return (
    <Alert
      className="spaced"
      showIcon
      type={stale ? "warning" : "info"}
      message={
        stale
          ? t(
              "当前数据已变化；以下页面展示当前记录，旧摘要快照保持不变。",
              "Data has changed. This page shows current records; the old digest snapshot is unchanged.",
            )
          : t(
              "正在查看摘要来源对应的当前记录。",
              "Viewing current records referenced by the digest.",
            )
      }
      description={
        <>
          {d.date} · v{d.version} ·{" "}
          {t("快照净销售 / 采购", "Snapshot sales / purchases")}:{" "}
          {format(d.metrics.sales)} / {format(d.metrics.purchase)} ·{" "}
          <Link
            to={
              "/digests?" +
              new URLSearchParams({ date: d.date, version: String(d.version) })
            }
          >
            {t("返回此摘要版本", "Return to this digest version")}
          </Link>
        </>
      }
    />
  );
}
