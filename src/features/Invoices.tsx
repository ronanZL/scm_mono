import { sum } from "../domain/rules";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  UploadOutlined,
  FileTextOutlined,
  ReloadOutlined,
  InfoCircleOutlined,
} from "@ant-design/icons";
import { useApi, useLocale, useQuery, errorText } from "../app/context";
import {
  Button,
  Modal,
  SearchInput,
  SelectFilter,
  Table,
  Tag,
  Alert,
  Pagination,
  Tooltip,
} from "../ui";
import {
  DateRangeFilter,
  useRange,
  StatusTag,
  statusLabels,
  InvoiceLink,
  NoData,
} from "../ui/shared";
import {
  nameOf,
  vendors,
  categories,
  type Status,
  type Invoice,
} from "../domain/types";
export function Invoices() {
  const api = useApi();
  const { t, locale, format } = useLocale();
  const { range, params, setParams } = useRange("2026-10-03");
  const location = useLocation();
  const navigate = useNavigate();
  const [upload, setUpload] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const filter = {
    ...range,
    search: params.get("search") || "",
    status: (params.get("status") || undefined) as Status | undefined,
    vendorId: params.get("vendorId") || undefined,
    categoryId: params.get("categoryId") || undefined,
    page: Number(params.get("page")) || 1,
    pageSize: 8,
  };
  const q = useQuery("invoices" + params.toString(), () =>
    api.listInvoices(filter),
  );
  const update = (values: Record<string, string>) =>
    setParams({ ...Object.fromEntries(params), page: "1", ...values });
  const addSample = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const invoice = await api.createSample(crypto.randomUUID());
      setUpload(false);
      navigate(
        "/invoices/" +
          invoice.id +
          "?back=" +
          encodeURIComponent("/invoices" + location.search),
      );
      void api.processInvoice(invoice.id).catch(() => {});
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <section
        className="panel list-panel"
        aria-label={t("发票列表", "Invoices")}
      >
        <h1 className="sr-only">{t("发票列表", "Invoices")}</h1>
        <div className="list-toolbar">
          <SearchInput
            aria-label={t("搜索发票", "Search invoices")}
            placeholder={t(
              "搜索发票号或供应商",
              "Search invoice number or vendor",
            )}
            value={filter.search}
            onSearch={(value) => update({ search: value || "" })}
          />
          <Button
            type="primary"
            icon={<UploadOutlined />}
            onClick={() => setUpload(true)}
          >
            {t("上传示例发票", "Upload sample invoice")}
          </Button>
        </div>
        <div className="filter-row">
          <SelectFilter
            label={t("状态", "Status")}
            value={filter.status || ""}
            options={Object.entries(statusLabels).map(([value, label]) => ({
              value,
              label: label[locale === "zh-CN" ? 0 : 1],
            }))}
            onChange={(value) => update({ status: String(value) })}
          />
          <SelectFilter
            label={t("供应商", "Vendor")}
            value={filter.vendorId || ""}
            options={vendors.map((v) => ({
              value: v.id,
              label: nameOf(vendors, v.id, locale),
            }))}
            onChange={(value) => update({ vendorId: String(value) })}
          />
          <DateRangeFilter
            range={range}
            onChange={(value) => update({ ...value })}
          />
          <Button
            type="text"
            className="reset-filter"
            icon={<ReloadOutlined />}
            onClick={() => setParams({})}
          >
            {t("重置", "Reset")}
          </Button>
          {filter.categoryId && (
            <Tag closable onClose={() => update({ categoryId: "" })}>
              {nameOf(categories, filter.categoryId, locale)}
            </Tag>
          )}
          <Tooltip
            title={t(
              "仅已审核发票计入采购；发票与付款分别统计。全部为演示数据。",
              "Only approved invoices count toward purchases; payments are separate. All data is simulated.",
            )}
            iconPosition={null}
          >
            <Button
              type="text"
              className="list-info"
              aria-label={t("统计口径说明", "About purchase metrics")}
              icon={<InfoCircleOutlined />}
            />
          </Tooltip>
        </div>
        {Boolean(q.error) && (
          <Alert type="error" message={errorText(q.error, locale)} />
        )}
        <Table<Invoice>
          rowKey="id"
          loading={q.loading}
          dataSource={q.data?.items || []}
          locale={{ emptyText: <NoData /> }}
          scroll={{ x: 790 }}
          pagination={false}
          columns={[
            {
              title: t("发票编号", "Invoice"),
              dataIndex: "number",
              render: (value: string, row) => (
                <InvoiceLink
                  id={row.id}
                  back={location.pathname + location.search}
                >
                  <span className="invoice-id">
                    <FileTextOutlined />
                    {value}
                  </span>
                </InvoiceLink>
              ),
            },
            {
              title: t("供应商", "Vendor"),
              dataIndex: "vendorId",
              render: (id) => nameOf(vendors, id, locale),
            },
            { title: t("单据日期", "Document date"), dataIndex: "date" },
            {
              title: t("状态", "Status"),
              dataIndex: "status",
              render: (status) => <StatusTag status={status} />,
            },
            {
              title: filter.categoryId
                ? t("本类别金额 (USD)", "Category amount (USD)")
                : t("金额 (USD)", "Amount (USD)"),
              dataIndex: "total",
              align: "right",
              render: (value: string, row) => (
                <span className="amount">
                  {row.type === "CREDIT" ? "−" : ""}
                  {format(
                    filter.categoryId
                      ? sum(
                          row.lines
                            .filter((l) => l.categoryId === filter.categoryId)
                            .map((l) => l.amount),
                        )
                      : value,
                  )}
                  {row.type === "CREDIT" && (
                    <small className="credit-label">
                      {t("信用单", "Credit note")}
                    </small>
                  )}
                </span>
              ),
            },
            {
              title: t("操作", "Action"),
              key: "action",
              align: "right",
              render: (_, row) => (
                <InvoiceLink
                  id={row.id}
                  back={location.pathname + location.search}
                >
                  {row.status === "NEEDS_REVIEW"
                    ? t("审核", "Review")
                    : t("查看", "View")}
                </InvoiceLink>
              ),
            },
          ]}
        />
        <div className="list-footer">
          <span>
            {t(
              `共 ${q.data?.total || 0} 张发票`,
              `${q.data?.total || 0} invoices`,
            )}
          </span>
          <Pagination
            current={q.data?.page || filter.page}
            pageSize={8}
            total={q.data?.total || 0}
            showSizeChanger={false}
            onChange={(page) =>
              setParams({ ...Object.fromEntries(params), page: String(page) })
            }
          />
        </div>
      </section>
      <Modal
        open={upload}
        title={t("上传示例发票", "Upload sample invoice")}
        onClose={() => {
          if (!busy) setUpload(false);
        }}
        onConfirm={() => void addSample()}
        confirmDisabled={busy}
        confirmText={
          busy
            ? t("正在上传…", "Uploading…")
            : t("使用此样本并模拟识别", "Use sample & simulate extraction")
        }
        width={640}
      >
        <Alert
          type="info"
          showIcon
          message={t(
            "预设识别演示，不调用真实 OCR",
            "Preset extraction demo. No real OCR service.",
          )}
        />
        <div className="sample-preview">
          <FileTextOutlined />
          <div>
            <h3>
              {t("丰收农场 · 采购发票", "Harvest Farm · Purchase invoice")}
            </h3>
            <p>
              2026-12-01 · $500.00 ·{" "}
              {t("食材 $300 + 包材 $200", "Food $300 + Packaging $200")}
            </p>
          </div>
        </div>
        <p>
          {t(
            "使用虚构样本完成上传、模拟处理和审核。原件随项目打包，可反复演示。",
            "Use a synthetic sample to demonstrate upload, processing and approval. The source document is bundled locally.",
          )}
        </p>
        {Boolean(error) && (
          <Alert type="error" message={errorText(error, locale)} />
        )}
      </Modal>
    </>
  );
}
