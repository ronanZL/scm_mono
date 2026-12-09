import { useState } from "react";
import { Link } from "react-router-dom";
import { ApiOutlined, ReloadOutlined } from "@ant-design/icons";
import { useApi, useLocale, useQuery, errorText } from "../app/context";
import {
  Button,
  Select,
  SelectFilter,
  Table,
  Tag,
  Alert,
  Drawer,
  Pagination,
} from "../ui";
import { PageTitle, QueryState, NoData } from "../ui/shared";
import { batchComplete } from "../domain/pos";
import type { SyncStatus, SyncOutcome, SyncRun } from "../domain/types";
export const syncLabels: Record<SyncStatus, [string, string]> = {
  RUNNING: ["同步中", "Syncing"],
  SUCCEEDED: ["成功", "Succeeded"],
  FAILED: ["失败", "Failed"],
  PARTIAL: ["部分成功", "Partial success"],
  INTERRUPTED: ["已中断", "Interrupted"],
};
export function Connections() {
  const api = useApi();
  const { t, locale } = useLocale();
  const q = useQuery("pos", () => api.getPos(), true);
  const pos = q.data;
  const [batchId, setBatchId] = useState("POS-1201");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [detail, setDetail] = useState<string>();
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(1);
  const running =
    busy ||
    pos?.connection === "CONNECTING" ||
    pos?.runs.some((r) => r.status === "RUNNING");
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  const selected = pos?.runs.find((r) => r.id === detail);
  const runs = pos?.runs.filter((r) => !filter || r.status === filter) || [];
  const currentPage = Math.min(page, Math.max(1, Math.ceil(runs.length / 8)));
  const status = (s: SyncStatus) => (
    <Tag
      color={
        s === "SUCCEEDED"
          ? "success"
          : s === "FAILED"
            ? "error"
            : s === "RUNNING"
              ? "processing"
              : "warning"
      }
    >
      {t(...syncLabels[s])}
    </Tag>
  );
  const name = (id: string) => {
    const b = pos?.batches.find((b) => b.id === id);
    return b ? (locale === "zh-CN" ? b.zh : b.en) : id;
  };
  const retryable = (r: SyncRun) =>
    ["PARTIAL", "FAILED", "INTERRUPTED"].includes(r.status) &&
    pos &&
    !batchComplete(pos, pos.batches.find((b) => b.id === r.batchId)!);
  const start = (id: string, retry?: string) =>
    void act(() => api.syncPos(id, crypto.randomUUID(), retry));
  const time = (value?: string) =>
    value
      ? new Date(value).toLocaleString(locale, {
          timeZone: "America/New_York",
        }) + " ET"
      : "—";
  return (
    <>
      <PageTitle
        title={t("数据连接", "Data connections")}
        description={t(
          "查看 POS 模拟连接、同步进度与数据完整性。",
          "Manage mock POS connections, sync progress and completeness.",
        )}
      />
      <QueryState loading={!pos && q.loading} error={q.error}>
        {pos && (
          <>
            <section className="panel connection-panel">
              <div className="section-heading">
                <div className="connection-name">
                  <ApiOutlined />
                  <h2>MenuSifu POS</h2>
                  <Tag
                    color={
                      pos.connection === "CONNECTED" ? "success" : "default"
                    }
                  >
                    {pos.connection === "CONNECTED"
                      ? t("已模拟连接", "Mock connected")
                      : pos.connection === "CONNECTING"
                        ? t("连接中", "Connecting")
                        : t("未连接", "Disconnected")}
                  </Tag>
                </div>
                <Button
                  type="primary"
                  disabled={Boolean(running) || pos.connection === "CONNECTED"}
                  onClick={() => void act(() => api.connectPos())}
                >
                  {pos.connection === "CONNECTED"
                    ? t("已连接", "Connected")
                    : t("建立模拟连接", "Connect mock POS")}
                </Button>
              </div>
              <p>
                {t("固定门店", "Fixed location")}: Maple & Main ·
                America/New_York · USD
              </p>
              <Alert
                type="info"
                showIcon
                message={t(
                  "仅本地 Mock，不调用真实 MenuSifu Open-API，无需凭证。销售来自原始样本加已同步订单/退款；人工和资金流水独立统计。",
                  "Local Mock only. No MenuSifu Open-API calls or credentials. Sales combine baseline samples with synced orders/refunds; labor and bank transactions remain separate.",
                )}
              />
              <div className="sync-controls">
                <label>
                  <span>{t("固定同步批次", "Fixed sync batch")}</span>
                  <Select
                    aria-label={t("固定同步批次", "Fixed sync batch")}
                    value={batchId}
                    disabled={Boolean(running)}
                    options={pos.batches.map((b) => ({
                      value: b.id,
                      label: name(b.id),
                    }))}
                    onChange={setBatchId}
                  />
                </label>
                <label>
                  <span>{t("下一次同步结果", "Next sync outcome")}</span>
                  <Select
                    aria-label={t("下一次同步结果", "Next sync outcome")}
                    value={pos.nextOutcome}
                    disabled={Boolean(running)}
                    options={[
                      { value: "SUCCESS", label: t("成功", "Success") },
                      { value: "FAILED", label: t("失败", "Failure") },
                      {
                        value: "PARTIAL",
                        label: t("部分成功", "Partial success"),
                      },
                    ]}
                    onChange={(v: SyncOutcome) => {
                      try {
                        api.setSyncOutcome(v);
                      } catch (e) {
                        setError(e);
                      }
                    }}
                  />
                </label>
                <Button
                  type="primary"
                  icon={<ReloadOutlined />}
                  disabled={Boolean(running) || pos.connection !== "CONNECTED"}
                  onClick={() => start(batchId)}
                >
                  {running
                    ? t("正在处理…", "Processing…")
                    : t("开始模拟同步", "Start mock sync")}
                </Button>
              </div>
              <p className="muted">
                {t(
                  "下一次结果用完自动恢复成功。重试只补缺失分片；若仅剩一个分片，“部分成功”会表现为失败。修订 v2 需先完成12月1日基础批次。",
                  "The next outcome resets to success after use. Retries fetch missing shards only. A partial outcome with one remaining shard becomes failure. Revision v2 requires the Dec 1 base batch.",
                )}
              </p>
              <p className="muted">
                {t("最近成功时间", "Last successful sync")}:{" "}
                {time(pos.lastSuccessAt)}
              </p>
              {pos.runs.find((r) => r.status === "RUNNING") && (
                <Alert
                  type="info"
                  message={t(
                    "正在分片同步，离开本页后仍会继续；刷新页面会中断，可从记录重试。",
                    "Syncing shards. Navigation does not stop the run; a page reload interrupts it and allows retry.",
                  )}
                />
              )}
              {Boolean(error) && (
                <Alert
                  type="error"
                  showIcon
                  message={errorText(error, locale)}
                />
              )}
            </section>
            <section className="panel list-panel sync-history">
              <div className="section-heading">
                <h2>{t("同步记录", "Sync history")}</h2>
                <SelectFilter
                  label={t("状态", "Status")}
                  value={filter}
                  options={Object.entries(syncLabels).map(([value, label]) => ({
                    value,
                    label: t(...label),
                  }))}
                  onChange={(v) => {
                    setFilter(String(v));
                    setPage(1);
                  }}
                />
              </div>
              <Table<SyncRun>
                rowKey="id"
                pagination={false}
                dataSource={runs.slice((currentPage - 1) * 8, currentPage * 8)}
                scroll={{ x: 1000 }}
                locale={{ emptyText: <NoData /> }}
                columns={[
                  {
                    title: t("开始时间", "Started"),
                    dataIndex: "startedAt",
                    render: time,
                  },
                  {
                    title: t("批次", "Batch"),
                    dataIndex: "batchId",
                    render: name,
                  },
                  { title: t("尝试", "Attempt"), dataIndex: "attempt" },
                  {
                    title: t("状态", "Status"),
                    dataIndex: "status",
                    render: status,
                  },
                  {
                    title: t("完成分片", "Successful shards"),
                    key: "shards",
                    render: (_, r) =>
                      r.shards.filter((s) => s.status === "SUCCEEDED").length +
                      " / " +
                      r.shards.length,
                  },
                  {
                    title: t("新增 / 更新 / 跳过", "New / Updated / Skipped"),
                    key: "counts",
                    render: (_, r) =>
                      (["inserted", "updated", "skipped"] as const)
                        .map((key) => r.shards.reduce((n, s) => n + s[key], 0))
                        .join(" / "),
                  },
                  {
                    title: t("操作", "Action"),
                    key: "actions",
                    render: (_, r) => (
                      <div className="actions">
                        <Button
                          className="table-link"
                          type="link"
                          onClick={() => setDetail(r.id)}
                        >
                          {t("详情", "Details")}
                        </Button>
                        {retryable(r) && (
                          <Button
                            className="table-link"
                            type="link"
                            disabled={
                              Boolean(running) || pos.connection !== "CONNECTED"
                            }
                            onClick={() => start(r.batchId, r.id)}
                          >
                            {t("重试缺失分片", "Retry missing shards")}
                          </Button>
                        )}
                      </div>
                    ),
                  },
                ]}
              />
              <div className="list-footer">
                <span>
                  {t(`共 ${runs.length} 次同步`, `${runs.length} sync runs`)}
                </span>
                <Pagination
                  current={currentPage}
                  total={runs.length}
                  pageSize={8}
                  showSizeChanger={false}
                  onChange={setPage}
                />
              </div>
            </section>
          </>
        )}
      </QueryState>
      <Drawer
        width={640}
        title={t("同步详情", "Sync details")}
        open={Boolean(detail)}
        onClose={() => setDetail(undefined)}
      >
        {selected && (
          <>
            <h2>{name(selected.batchId)}</h2>
            {status(selected.status)}
            <p className="muted">{selected.id}</p>
            <p>
              {t("开始 / 结束", "Started / Finished")}:{" "}
              {time(selected.startedAt)} / {time(selected.finishedAt)}
            </p>
            <p>
              {t("尝试次数", "Attempt")}: {selected.attempt} ·{" "}
              {selected.parentId
                ? t("从失败记录重试", "Retried from previous run")
                : t("手动同步", "Manual sync")}
            </p>
            {selected.shards.map((s) => (
              <div className="sync-shard" key={s.id}>
                <strong>{s.id}</strong>
                <Tag
                  color={
                    s.status === "SUCCEEDED"
                      ? "success"
                      : s.status === "FAILED"
                        ? "error"
                        : "processing"
                  }
                >
                  {s.status === "PENDING"
                    ? t("等待处理", "Pending")
                    : s.status === "SUCCEEDED"
                      ? t("成功", "Succeeded")
                      : t("失败", "Failed")}
                </Tag>
                <p>
                  {t("新增 / 更新 / 跳过", "New / Updated / Skipped")}:{" "}
                  {s.inserted} / {s.updated} / {s.skipped}
                </p>
                {s.error && (
                  <Alert
                    type="warning"
                    message={
                      s.error === "INTERRUPTED"
                        ? t(
                            "页面刷新中断；可重试此分片。",
                            "Interrupted by reload; retry this shard.",
                          )
                        : t(
                            "模拟接口失败；该分片没有写入，可重试。",
                            "Simulated API failure. This shard wrote no data; retry is available.",
                          )
                    }
                  />
                )}
              </div>
            ))}
            <Link
              to={
                "/dashboard?" +
                new URLSearchParams({
                  from: pos!.batches.find((b) => b.id === selected.batchId)!
                    .from,
                  to: pos!.batches.find((b) => b.id === selected.batchId)!.to,
                  sales: "1",
                })
              }
            >
              {t(
                "查看本批次日期的经营概览与销售来源",
                "View overview and sales sources for this batch",
              )}
            </Link>
          </>
        )}
      </Drawer>
    </>
  );
}
