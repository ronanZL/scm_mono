import { Input, Tag, Alert, Button } from "../ui";
import { useEffect, useRef, useState } from "react";
import {
  Card,
  Descriptions,
  Form,
  Modal,
  PolicySelect as Select,
  Space,
  Table,
  Typography,
} from "../ui/business";
import type {
  Capability,
  PurchaseRecordView as Row,
  PurchaseDetailView as Purchase,
  PurchasePolicyView as Policy,
  Resource,
  VersionedRecord,
} from "../../../../packages/contracts";
import { list, request } from "./http";

const statusLabels: Record<string, string> = {
  DRAFT: "草稿",
  POSTED: "已入库",
  CANCELLED: "已撤销",
};
const kindLabels: Record<string, string> = {
  PAYMENT: "实际付款",
  REFUND: "实际退款",
  CORRECTION: "误记冲销",
  RECEIPT: "采购入库",
  RETURN: "原单退货",
  CANCEL: "来源撤销",
};
const required = [{ required: true, message: "请填写此项" }];
const show = (v: unknown) => String(v ?? "");

export function Purchases({
  store,
  caps,
  timeZone,
}: {
  store: string;
  caps: Capability[];
  timeZone: string;
}) {
  const base = "/stores/" + store + "/purchases";
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const [rows, setRows] = useState<Purchase[]>([]),
    [selected, setSelected] = useState<Purchase | null>(null);
  const [policy, setPolicy] = useState<Policy | null>(null),
    [refs, setRefs] = useState<Record<string, VersionedRecord[]>>({});
  const [files, setFiles] = useState<Row[]>([]),
    [invoices, setInvoices] = useState<Row[]>([]),
    [stock, setStock] = useState<Row[]>([]);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [mode, setMode] = useState("");
  const [form] = Form.useForm();
  const pending = useRef<{ signature: string; key: string }>();
  const can = (c: Capability) => caps.includes(c);
  const options = (kind: string) =>
    (refs[kind] || []).map((r) => ({
      value: r.id,
      label: show(r.name || r.code),
    }));
  const fileOptions = files.map((f) => ({
    value: f.id,
    label: show(f.originalName),
  }));
  const name = (kind: string, id: string) =>
    show(refs[kind]?.find((r) => r.id === id)?.name || id);
  async function reload(id?: string) {
    let cursor: string | null = null;
    const all: Purchase[] = [];
    do {
      const page: { items: Purchase[]; nextCursor: string | null } =
        await request(base + (cursor ? "?cursor=" + cursor : ""));
      all.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor);
    const [nextPolicy, inv, inventory] = await Promise.all([
      request<Policy | null>(base + "/policy"),
      request<{ items: Row[] }>(base + "/invoices"),
      request<{
        items: {
          warehouseId: string;
          itemId: string;
          _sum: { quantity: string; cost: string };
        }[];
      }>(base + "/stock"),
    ]);
    setRows(all);
    setPolicy(nextPolicy);
    setInvoices(inv.items);
    setStock(
      inventory.items.map((s) => ({
        id: s.warehouseId + s.itemId,
        ...s,
        quantity: s._sum.quantity,
        cost: s._sum.cost,
      })),
    );
    if (id) setSelected(await request<Purchase>(base + "/" + id));
  }
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const kinds: Resource[] = [
          "suppliers",
          "warehouses",
          "items",
          "units",
          "categories",
        ];
        const entries = can("masterdata.view")
          ? await Promise.all(
              kinds.map(async (k) => [k, await list(store, k)] as const),
            )
          : [];
        const attachments = can("attachments.view")
          ? await request<{ items: Row[] }>("/stores/" + store + "/attachments")
          : { items: [] };
        if (!live) return;
        setRefs(Object.fromEntries(entries));
        setFiles(attachments.items);
        await reload();
      } catch (e) {
        if (live) setError((e as Error).message);
      }
    })();
    return () => {
      live = false;
    };
  }, [store]);
  async function send(path: string, body: unknown) {
    const signature = JSON.stringify({ path, body });
    if (pending.current?.signature !== signature)
      pending.current = { signature, key: crypto.randomUUID() };
    const result = await request<Row>(path, {
      method: "POST",
      headers: { "Idempotency-Key": pending.current.key },
      body: JSON.stringify(body),
    });
    pending.current = undefined;
    return result;
  }
  async function perform(path: string, body: unknown, target = selected?.id) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await send(path, body);
      setMode("");
      await reload(target || (path === base ? result.id : undefined));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function open(next: string) {
    setMode(next);
    form.resetFields();
    setError("");
    if (next === "draft")
      form.setFieldsValue(
        selected?.status === "DRAFT"
          ? selected.input
          : {
              businessDate: today,
              lines: [{ quantity: "1", discount: "0", tax: "0" }],
              freight: [],
            },
      );
    else if (next === "policy")
      form.setFieldsValue(
        policy || { taxInCost: undefined, rounding: undefined },
      );
    else form.setFieldsValue({ businessDate: today, kind: "PAYMENT" });
  }
  const selectedPath = base + "/" + selected?.id;
  async function submit(values: Record<string, unknown>) {
    if (mode === "policy")
      return perform(base + "/policy", {
        ...values,
        expectedVersion: policy?.version || 0,
      });
    if (mode === "draft")
      return selected?.status === "DRAFT"
        ? perform(selectedPath + "/draft", {
            expectedVersion: selected.version,
            data: values,
          })
        : perform(base, values);
    if (mode === "invoice") return perform(base + "/invoices", values);
    if (!selected) return;
    const body = { ...values, expectedVersion: selected.version };
    if (mode === "return")
      return perform(selectedPath + "/returns", {
        expectedVersion: selected.version,
        businessDate: values.businessDate,
        reason: values.reason,
        attachmentId: values.attachmentId,
        lines: [{ lineId: values.lineId, quantity: values.quantity }],
      });
    if (mode === "payment") return perform(selectedPath + "/payments", body);
    if (mode === "cancel") return perform(selectedPath + "/cancel", body);
    if (mode === "link") return perform(selectedPath + "/invoices", body);
  }
  const dateField = (
    <Form.Item
      name="businessDate"
      label="业务日期（门店当地日期）"
      rules={required}
    >
      <Input type="date" max={today} />
    </Form.Item>
  );
  const evidenceFields = (
    <>
      <Form.Item name="reason" label="业务说明／凭证依据" rules={required}>
        <Input.TextArea maxLength={500} />
      </Form.Item>
      <Form.Item
        name="attachmentId"
        label="凭证（先在“门店凭证”上传）"
        rules={required}
      >
        <Select options={fileOptions} />
      </Form.Item>
    </>
  );
  return (
    <>
      {error && <Alert type="error" showIcon message={error} />}
      <Card
        title="直接采购与来源结算"
        extra={
          <Space>
            <Button
              disabled={busy}
              onClick={() => {
                void reload(selected?.id).catch((e) => setError(e.message));
              }}
            >
              刷新
            </Button>
            {can("purchase.configure") && (
              <Button onClick={() => open("policy")}>采购配置</Button>
            )}
            {can("purchase.edit") && (
              <Button onClick={() => open("invoice")}>登记发票</Button>
            )}
            {can("purchase.edit") && (
              <Button
                type="primary"
                disabled={!policy || !can("masterdata.view")}
                onClick={() => {
                  setSelected(null);
                  setMode("draft");
                  form.resetFields();
                  form.setFieldsValue({
                    businessDate: today,
                    lines: [{ quantity: "1", discount: "0", tax: "0" }],
                    freight: [],
                  });
                }}
              >
                新建采购入库
              </Button>
            )}
          </Space>
        }
      >
        {!policy && (
          <Alert
            type="warning"
            message="请先配置税额是否计入库存成本及舍入方式，再录入采购。"
          />
        )}
        <Typography.Paragraph type="secondary">
          线下已成功付款、退款才登记；缺票只提示，不阻断付款。采购审批后生成库存、来源应付及预算使用。
        </Typography.Paragraph>
        <Table
          rowKey="id"
          dataSource={rows}
          columns={[
            {
              title: "采购单",
              dataIndex: "id",
              render: (v) => (
                <Button
                  type="link"
                  onClick={() => {
                    void request<Purchase>(base + "/" + v)
                      .then(setSelected)
                      .catch((e) => setError(e.message));
                  }}
                >
                  {String(v).slice(0, 8)}
                </Button>
              ),
            },
            {
              title: "业务日期",
              dataIndex: "businessDate",
              render: (v) => String(v).slice(0, 10),
            },
            {
              title: "供应商",
              dataIndex: "supplierId",
              render: (v) => name("suppliers", v),
            },
            {
              title: "状态",
              dataIndex: "status",
              render: (v) => <Tag>{statusLabels[v]}</Tag>,
            },
            {
              title: "原单金额",
              render: (_, r) => r.snapshot.payable + " " + r.currency,
            },
          ]}
        />
      </Card>
      {selected && (
        <Card
          title={"采购单 " + selected.id}
          extra={<Button onClick={() => setSelected(null)}>关闭详情</Button>}
        >
          <Descriptions
            items={[
              {
                key: "status",
                label: "状态",
                children: statusLabels[selected.status],
              },
              {
                key: "payable",
                label: "当前来源应付",
                children: selected.payable,
              },
              { key: "net", label: "净付款", children: selected.netPaid },
              { key: "unpaid", label: "未付", children: selected.outstanding },
              { key: "refund", label: "待退款", children: selected.refundDue },
              {
                key: "budget",
                label:
                  selected.status === "DRAFT"
                    ? "审核预算金额（未使用）"
                    : "原单预算使用",
                children: selected.snapshot.budget,
              },
              {
                key: "cost",
                label: "原单入库成本",
                children: selected.snapshot.cost,
              },
              {
                key: "invoice",
                label: "当前应付－已关联发票",
                children: selected.invoiceDifference,
              },
            ]}
          />
          {selected.missingInvoice && (
            <Alert
              type="warning"
              message="尚未关联发票，可继续登记实际付款。"
            />
          )}
          <Table
            rowKey={(_, i) => String(i)}
            pagination={false}
            dataSource={selected.snapshot.lines}
            columns={[
              { title: "物品", dataIndex: "name" },
              { title: "采购数量", dataIndex: "quantity" },
              { title: "库存数量", dataIndex: "baseQuantity" },
              { title: "优惠后未税金额", dataIndex: "net" },
              { title: "商品税", dataIndex: "tax" },
              { title: "分摊运费", dataIndex: "freight" },
              { title: "运费税", dataIndex: "freightTax" },
              { title: "应付", dataIndex: "payable" },
              { title: "预算", dataIndex: "budget" },
              { title: "成本", dataIndex: "cost" },
            ]}
          />
          <Space wrap style={{ margin: "16px 0" }}>
            {selected.status === "DRAFT" && can("purchase.edit") && (
              <Button onClick={() => open("draft")}>编辑／重新核价</Button>
            )}
            {selected.status === "DRAFT" && can("purchase.approve") && (
              <Button
                type="primary"
                loading={busy}
                onClick={() =>
                  Modal.confirm({
                    title: "审核并生成库存、应付与预算使用？",
                    content:
                      "请确认上方金额及业务日期。审核后价格与成本快照冻结。",
                    onOk: () =>
                      perform(selectedPath + "/approve", {
                        expectedVersion: selected.version,
                        snapshotHash: selected.snapshotHash,
                      }),
                  })
                }
              >
                审核入库
              </Button>
            )}
            {selected.status === "POSTED" && can("purchase.approve") && (
              <>
                <Button onClick={() => open("return")}>原单退货</Button>
                <Button danger onClick={() => open("cancel")}>
                  撤销来源
                </Button>
              </>
            )}
            {selected.postedAt && can("payments.record") && (
              <Button onClick={() => open("payment")}>付款／退款／冲销</Button>
            )}
            {can("purchase.edit") && (
              <Button onClick={() => open("link")}>关联发票</Button>
            )}
          </Space>
          <Typography.Title level={5}>
            库存来源明细（退货使用库存基本单位）
          </Typography.Title>
          <Table
            rowKey="id"
            dataSource={selected.lines}
            columns={[
              { title: "物品", render: (_, r) => r.snapshot.name },
              { title: "原入库数量", dataIndex: "quantity" },
              { title: "已退数量", dataIndex: "returnedQuantity" },
              { title: "来源剩余库存", dataIndex: "remainingQuantity" },
            ]}
          />
          <Typography.Title level={5}>入库／退货／撤销记录</Typography.Title>
          <Table
            rowKey="id"
            dataSource={selected.events}
            columns={[
              {
                title: "类型",
                dataIndex: "kind",
                render: (v) => kindLabels[String(v)],
              },
              {
                title: "业务日期",
                dataIndex: "businessDate",
                render: (v) => show(v).slice(0, 10),
              },
              { title: "应付变化", dataIndex: "payableDelta" },
              { title: "预算变化", dataIndex: "budgetDelta" },
              { title: "库存金额变化", dataIndex: "costDelta" },
              { title: "说明", dataIndex: "reason" },
            ]}
          />
          <Typography.Title level={5}>
            资金记录（正数付款，负数减少净付款）
          </Typography.Title>
          <Table
            rowKey="id"
            dataSource={selected.payments}
            columns={[
              {
                title: "类型",
                dataIndex: "kind",
                render: (v) => kindLabels[String(v)],
              },
              { title: "金额", dataIndex: "amount" },
              {
                title: "业务日期",
                dataIndex: "businessDate",
                render: (v) => show(v).slice(0, 10),
              },
              { title: "说明", dataIndex: "reason" },
              {
                title: "凭证",
                dataIndex: "attachmentId",
                render: (v) =>
                  can("attachments.view") ? (
                    <a
                      href={
                        "/api/v1/stores/" + store + "/attachments/" + show(v)
                      }
                      target="_blank"
                      rel="noreferrer"
                    >
                      查看
                    </a>
                  ) : (
                    "无查看权限"
                  ),
              },
            ]}
          />
        </Card>
      )}
      <Card title="仓库库存">
        <Table
          rowKey="id"
          dataSource={stock}
          columns={[
            {
              title: "仓库",
              dataIndex: "warehouseId",
              render: (v) => name("warehouses", v),
            },
            {
              title: "物品",
              dataIndex: "itemId",
              render: (v) => name("items", v),
            },
            { title: "数量", dataIndex: "quantity" },
            { title: "库存金额", dataIndex: "cost" },
          ]}
        />
      </Card>
      <Modal
        width={1000}
        title={
          {
            policy: "采购金额配置",
            draft: "采购入库草稿",
            payment: "登记线下资金记录",
            return: "原单退货",
            cancel: "撤销采购来源",
            invoice: "登记发票",
            link: "关联发票",
          }[mode]
        }
        open={!!mode}
        onCancel={() => !busy && setMode("")}
        onOk={() => form.submit()}
        confirmLoading={busy}
        destroyOnClose
      >
        {error && <Alert type="error" message={error} />}
        <Form form={form} layout="vertical" onFinish={submit}>
          {mode === "policy" && (
            <>
              <Alert
                type="info"
                message="税额归属由财务确定；配置变化不会改写已审核单据。"
              />
              <Form.Item
                name="taxInCost"
                label="采购及运费税额是否计入库存成本"
                rules={required}
              >
                <Select
                  options={[
                    { value: true, label: "全部计入" },
                    { value: false, label: "全部不计入" },
                  ]}
                />
              </Form.Item>
              <Form.Item name="rounding" label="门店舍入方式" rules={required}>
                <Select
                  options={[
                    { value: "HALF_UP", label: "四舍五入" },
                    { value: "DOWN", label: "向下" },
                    { value: "UP", label: "向上" },
                    { value: "HALF_EVEN", label: "半偶" },
                  ]}
                />
              </Form.Item>
            </>
          )}
          {mode === "draft" && (
            <>
              <Alert
                type="info"
                message="按业务日期匹配协议。协议金额作为未税计价依据；商品税额单列。已含在商品价中的运费不要再次填写。"
              />
              <Form.Item name="supplierId" label="供应商" rules={required}>
                <Select options={options("suppliers")} />
              </Form.Item>
              <Form.Item name="warehouseId" label="收货仓库" rules={required}>
                <Select options={options("warehouses")} />
              </Form.Item>
              {dateField}
              <Form.Item
                name="reason"
                label="业务说明／补录原因"
                rules={required}
              >
                <Input.TextArea />
              </Form.Item>
              <Form.Item
                name="attachmentId"
                label="收货凭证（补录历史日期必填）"
              >
                <Select allowClear options={fileOptions} />
              </Form.Item>
              <Form.List name="lines">
                {(fields, { add, remove }) => (
                  <>
                    {fields.map((f) => (
                      <Card
                        size="small"
                        key={f.key}
                        title={"商品行 " + (f.name + 1)}
                        extra={
                          <Button onClick={() => remove(f.name)}>移除</Button>
                        }
                      >
                        <Space wrap align="start">
                          <Form.Item
                            name={[f.name, "itemId"]}
                            label="物品"
                            rules={required}
                          >
                            <Select
                              style={{ width: 180 }}
                              options={options("items")}
                            />
                          </Form.Item>
                          <Form.Item
                            name={[f.name, "unitId"]}
                            label="协议采购单位"
                            rules={required}
                          >
                            <Select
                              style={{ width: 140 }}
                              options={options("units")}
                            />
                          </Form.Item>
                          {[
                            ["quantity", "数量（最多6位小数）"],
                            ["discount", "商品优惠金额"],
                            ["tax", "商品税额"],
                            ["weight", "行总重量（同一重量单位）"],
                          ].map(([key, label]) => (
                            <Form.Item
                              key={key}
                              name={[f.name, key]}
                              label={label}
                              rules={key === "weight" ? [] : required}
                            >
                              <Input
                                style={{ width: 145 }}
                                inputMode="decimal"
                              />
                            </Form.Item>
                          ))}
                        </Space>
                      </Card>
                    ))}
                    <Button
                      onClick={() =>
                        add({ quantity: "1", discount: "0", tax: "0" })
                      }
                    >
                      添加商品
                    </Button>
                  </>
                )}
              </Form.List>
              <Typography.Paragraph>
                跨分类运费请先按实际归属填写各分类金额，再由系统按分类配置分摊到商品行。重量缺失时会阻止分摊。
              </Typography.Paragraph>
              <Form.List name="freight">
                {(fields, { add, remove }) => (
                  <>
                    {fields.map((f) => (
                      <Space key={f.key} wrap>
                        <Form.Item
                          name={[f.name, "categoryId"]}
                          label="运费所属分类"
                          rules={required}
                        >
                          <Select
                            style={{ width: 180 }}
                            options={options("categories")}
                          />
                        </Form.Item>
                        <Form.Item
                          name={[f.name, "amount"]}
                          label="未税运费"
                          rules={required}
                        >
                          <Input />
                        </Form.Item>
                        <Form.Item
                          name={[f.name, "tax"]}
                          label="运费税额"
                          rules={required}
                        >
                          <Input />
                        </Form.Item>
                        <Button onClick={() => remove(f.name)}>移除</Button>
                      </Space>
                    ))}
                    <Button onClick={() => add({ amount: "0", tax: "0" })}>
                      添加分类运费
                    </Button>
                  </>
                )}
              </Form.List>
            </>
          )}
          {mode === "payment" && (
            <>
              <Alert
                type="info"
                message="只记录已经成功的线下付款／退款。误记冲销不代表供应商实际退款。"
              />
              <Form.Item name="kind" label="记录类型" rules={required}>
                <Select
                  options={[
                    { value: "PAYMENT", label: "实际付款" },
                    { value: "REFUND", label: "实际退款" },
                    { value: "CORRECTION", label: "误记冲销（减少原记录）" },
                  ]}
                />
              </Form.Item>
              <Form.Item noStyle shouldUpdate={(a, b) => a.kind !== b.kind}>
                {({ getFieldValue }) =>
                  getFieldValue("kind") === "CORRECTION" ? (
                    <Form.Item
                      name="originalId"
                      label="原付款／退款"
                      rules={required}
                      preserve={false}
                    >
                      <Select
                        options={selected?.payments
                          .filter((p) => p.kind !== "CORRECTION")
                          .map((p) => ({
                            value: p.id,
                            label:
                              kindLabels[String(p.kind)] +
                              " " +
                              p.amount +
                              " / " +
                              p.id.slice(0, 8),
                          }))}
                      />
                    </Form.Item>
                  ) : null
                }
              </Form.Item>
              <Form.Item name="amount" label="金额（正数）" rules={required}>
                <Input inputMode="decimal" />
              </Form.Item>
              {dateField}
              {evidenceFields}
            </>
          )}
          {mode === "return" && (
            <>
              <Form.Item name="lineId" label="原入库行" rules={required}>
                <Select
                  options={selected?.lines.map((l) => ({
                    value: l.id,
                    label: l.snapshot.name + " / 可用 " + l.remainingQuantity,
                  }))}
                />
              </Form.Item>
              <Form.Item
                name="quantity"
                label="退货数量（库存基本单位）"
                rules={required}
              >
                <Input inputMode="decimal" />
              </Form.Item>
              {dateField}
              {evidenceFields}
            </>
          )}
          {mode === "cancel" && (
            <>
              <Alert
                type="warning"
                message="仅未耗用、未发生退货的来源允许整体撤销；真实资金记录全部保留，已付款显示待退款。撤销后回到草稿，可重新核价审核入库。"
              />
              {dateField}
              {evidenceFields}
            </>
          )}
          {mode === "invoice" && (
            <>
              <Form.Item name="supplierId" label="供应商" rules={required}>
                <Select options={options("suppliers")} />
              </Form.Item>
              <Form.Item name="number" label="发票号码" rules={required}>
                <Input />
              </Form.Item>
              <Form.Item
                name="amount"
                label="发票金额（门店币种）"
                rules={required}
              >
                <Input inputMode="decimal" />
              </Form.Item>
              <Form.Item name="attachmentId" label="发票附件" rules={required}>
                <Select options={fileOptions} />
              </Form.Item>
            </>
          )}
          {mode === "link" && (
            <>
              <Form.Item name="invoiceId" label="发票" rules={required}>
                <Select
                  options={invoices
                    .filter((i) => i.supplierId === selected?.supplierId)
                    .map((i) => ({
                      value: i.id,
                      label: show(i.number) + " / " + i.amount,
                    }))}
                />
              </Form.Item>
              <Form.Item
                name="amount"
                label="分配到本单的发票金额（重新关联会更新该金额）"
                rules={required}
              >
                <Input inputMode="decimal" />
              </Form.Item>
              <Alert
                type="info"
                message="支持一票多单、一单多票。关联只核验凭据，不增加采购、库存或应付。"
              />
            </>
          )}
        </Form>
      </Modal>
    </>
  );
}
