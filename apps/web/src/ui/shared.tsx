import { useState } from "react";
import { CalendarOutlined, DownOutlined } from "@ant-design/icons";
import { Popover } from "./index";
import { useSearchParams, Link } from "react-router-dom";
import dayjs from "dayjs";
import type { ReactNode } from "react";
import { Button, DatePicker, Alert, Spin, Tag, Empty, Form } from "./index";
import { useLocale, errorText } from "../app/context";
import { DEMO_DATE, type Status, type Range } from "../domain/types";
import { validDate } from "../domain/rules";
export function useRange(defaultFrom = DEMO_DATE) {
  const [params, setParams] = useSearchParams();
  const from = params.get("from") || defaultFrom;
  const to = params.get("to") || DEMO_DATE;
  const range =
    validDate(from) && validDate(to) && from <= to
      ? { from, to }
      : { from: defaultFrom, to: DEMO_DATE };
  return { range, params, setParams };
}
export function RangePicker({
  range,
  onChange,
}: {
  range: Range;
  onChange: (v: Range) => void;
}) {
  const { t } = useLocale();
  return (
    <Form.Item noStyle>
      <DatePicker
        mode="range"
        label={t("日期范围", "Date range")}
        value={[dayjs(range.from), dayjs(range.to)]}
        onChange={(value) => {
          if (value?.[0] && value[1])
            onChange({
              from: value[0].format("YYYY-MM-DD"),
              to: value[1].format("YYYY-MM-DD"),
            });
        }}
      />
    </Form.Item>
  );
}
export const statusLabels: Record<Status, [string, string]> = {
  NEEDS_REVIEW: ["待审核", "Needs review"],
  APPROVED: ["已审核", "Approved"],
  FAILED: ["处理失败", "Failed"],
  UPLOADED: ["已上传", "Uploaded"],
  PROCESSING: ["模拟处理中", "Processing"],
  INTERRUPTED: ["处理中断", "Interrupted"],
};
export function StatusTag({ status }: { status: Status }) {
  const { locale } = useLocale();
  return (
    <Tag
      color={
        status === "APPROVED"
          ? "success"
          : status === "NEEDS_REVIEW"
            ? "warning"
            : ["FAILED", "INTERRUPTED"].includes(status)
              ? "error"
              : "processing"
      }
    >
      {statusLabels[status][locale === "zh-CN" ? 0 : 1]}
    </Tag>
  );
}
export function PageTitle({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="page-title">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      <div className="actions">{actions}</div>
    </header>
  );
}
export function QueryState({
  loading,
  error,
  children,
}: {
  loading: boolean;
  error?: unknown;
  children?: ReactNode;
}) {
  const { locale, t } = useLocale();
  if (loading)
    return (
      <div
        className="loading"
        role="status"
        aria-label={t("加载中", "Loading")}
      >
        <Spin size="large" />
      </div>
    );
  if (error)
    return <Alert type="error" showIcon message={errorText(error, locale)} />;
  return <>{children}</>;
}
export function NoData() {
  const { t } = useLocale();
  return (
    <Empty
      description={t(
        "暂无数据，请调整筛选条件",
        "No data. Adjust your filters.",
      )}
    />
  );
}
export function InvoiceLink({
  id,
  children,
  back,
}: {
  id: string;
  children: ReactNode;
  back?: string;
}) {
  return (
    <Link
      to={
        "/invoices/" +
        encodeURIComponent(id) +
        (back ? "?back=" + encodeURIComponent(back) : "")
      }
    >
      {children}
    </Link>
  );
}
export function SourceLink({
  range,
  categoryId,
  vendorId,
  children,
}: {
  range: Range;
  categoryId?: string;
  vendorId?: string;
  children: ReactNode;
}) {
  const p = new URLSearchParams({
    ...range,
    status: "APPROVED",
    ...(categoryId ? { categoryId } : {}),
    ...(vendorId ? { vendorId } : {}),
  });
  return <Link to={"/invoices?" + p}>{children}</Link>;
}
export function Placeholder({ title }: { title: [string, string] }) {
  const { t } = useLocale();
  return (
    <>
      <PageTitle title={t(...title)} />
      <section className="panel phase">
        <Tag color="blue">{t("后续迭代", "Next iteration")}</Tag>
        <h2>
          {t(
            "本次先完成发票审核闭环",
            "Invoice review is the current milestone",
          )}
        </h2>
        <p>
          {t(
            "此模块已预留路由，尚未实现。请从经营概览进入发票审核。",
            "This route is reserved. Start with the dashboard and invoice review.",
          )}
        </p>
        <Link to="/dashboard">
          <Button type="primary">{t("返回经营概览", "Open dashboard")}</Button>
        </Link>
      </section>
    </>
  );
}

// List filters use a compact pill trigger; the documented Kit DatePicker stays inside the popover.
export function DateRangeFilter({
  range,
  onChange,
}: {
  range: Range;
  onChange: (range: Range) => void;
}) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(range);
  return (
    <Popover
      trigger="click"
      open={open}
      onOpenChange={(next) => {
        if (next) setDraft(range);
        setOpen(next);
      }}
      placement="bottomLeft"
      content={
        <div className="date-filter-popover">
          <RangePicker range={draft} onChange={setDraft} />
          <div className="date-filter-actions">
            <Button type="text" onClick={() => setOpen(false)}>
              {t("取消", "Cancel")}
            </Button>
            <Button
              type="primary"
              onClick={() => {
                onChange(draft);
                setOpen(false);
              }}
            >
              {t("应用", "Apply")}
            </Button>
          </div>
        </div>
      }
    >
      <Button
        type="text"
        className="filter-pill"
        icon={<CalendarOutlined />}
        aria-label={t("日期筛选", "Filter by date")}
        aria-expanded={open}
      >
        {t("日期", "Date")}
        <span className="filter-value">
          {range.from} ~ {range.to}
        </span>
        <DownOutlined className="filter-chevron" />
      </Button>
    </Popover>
  );
}
