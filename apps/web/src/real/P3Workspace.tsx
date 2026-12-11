import { Input, Select, Tag, Alert, Button, Drawer } from "../ui";
import { useEffect, useRef, useState } from "react";
import {
  Card,
  Descriptions,
  Form,
  Modal,
  Space,
  Switch,
  Table,
  Typography,
} from "../ui/business";
import type {
  Capability,
  Resource,
  SessionView,
  VersionedRecord,
} from "../../../../packages/contracts";
import { list, request } from "./http";
type Row = {
  id: string;
  version: number;
  status: string;
  kind: string;
  input: Record<string, unknown>;
  snapshot: Record<string, unknown>;
  snapshotHash: string;
  [key: string]: unknown;
};
type Data = {
  requests?: Row[];
  orders?: Row[];
  shipments?: Row[];
  documents?: Row[];
  layers?: Row[];
  transits?: Row[];
  config?: Record<string, unknown>;
};
const required = [{ required: true, message: "请填写此项" }];
const text = (v: unknown) => String(v ?? "");
const kinds: Record<string, string> = {
  OPENING: "期初入库",
  COUNT: "盘点",
  ISSUE: "领用出库",
  LOSS: "报损出库",
  MOVE: "店内移库",
  TRANSFER: "跨店调拨",
  ADJUST: "当前库存金额调整",
};
const statuses: Record<string, string> = {
  DRAFT: "草稿",
  APPROVED: "已审核／待收货",
  POSTED: "已生效",
  CLOSED: "已收齐",
  CANCELLED: "已取消",
  PENDING: "待处理",
  ERROR: "处理异常",
  RECEIVED: "已收货",
  BLOCKED: "待处理差异",
  RESOLVED: "已登记处理结果",
  REVERSED: "已反审",
};

export function P3Workspace({
  store,
  caps,
  stores,
  section,
}: {
  store: SessionView["stores"][number];
  caps: Capability[];
  stores: SessionView["stores"];
  section: "procurement" | "inventory";
}) {
  const root = "/stores/" + store.id,
    base = root + "/" + section;
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: store.timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const [data, setData] = useState<Data>({}),
    [refs, setRefs] = useState<Record<string, VersionedRecord[]>>({}),
    [targetRefs, setTargetRefs] = useState<Record<string, VersionedRecord[]>>(
      {},
    ),
    [files, setFiles] = useState<Row[]>([]);
  const [selected, setSelected] = useState<Row | null>(null),
    [mode, setMode] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [form] = Form.useForm();
  const kind = Form.useWatch("kind", form),
    target = Form.useWatch("targetStoreId", form);
  const pending = useRef<{ signature: string; key: string }>();
  const can = (cap: Capability) => caps.includes(cap);
  const options = (k: string, remote = false) =>
    (remote ? targetRefs[k] : refs[k] || [])?.map((r) => ({
      value: r.id,
      label: text(r.name || r.code),
    })) || [];
  const fileOptions = files.map((f) => ({
    value: f.id,
    label: text(f.originalName),
  }));
  const name = (k: string, id: unknown) =>
    text(refs[k]?.find((r) => r.id === id)?.name || id);
  const reload = async (id?: string) => {
    setData(await request<Data>(base));
    if (id)
      setSelected(
        await request<Row>(
          base + (section === "procurement" ? "/orders/" : "/") + id,
        ),
      );
  };
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const keys: Resource[] = [
          "suppliers",
          "warehouses",
          "units",
          "items",
          "categories",
        ];
        const entries = can("masterdata.view")
          ? await Promise.all(
              keys.map(async (k) => [k, await list(store.id, k)] as const),
            )
          : [];
        const attachments = can("attachments.view")
          ? await request<{ items: Row[] }>(root + "/attachments")
          : { items: [] };
        if (live) {
          setRefs(Object.fromEntries(entries));
          setFiles(attachments.items);
          await reload();
        }
      } catch (e) {
        if (live) setError((e as Error).message);
      }
    })();
    return () => {
      live = false;
    };
  }, [store.id, section]);
  useEffect(() => {
    let live = true;
    setTargetRefs({});
    if (target && target !== store.id)
      void Promise.all(
        (["warehouses", "items"] as Resource[]).map(
          async (k) => [k, await list(target, k)] as const,
        ),
      )
        .then((r) => {
          if (live) setTargetRefs(Object.fromEntries(r));
        })
        .catch((e) => {
          if (live) setError(e.message);
        });
    return () => {
      live = false;
    };
  }, [target, store.id]);
  async function action(path: string, body: unknown, refreshId?: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    const signature = JSON.stringify({ path, body });
    if (pending.current?.signature !== signature)
      pending.current = { signature, key: crypto.randomUUID() };
    try {
      const result = await request<Row>(path, {
        method: "POST",
        headers: { "Idempotency-Key": pending.current.key },
        body: JSON.stringify(body),
      });
      pending.current = undefined;
      setMode("");
      await reload(refreshId);
      return result;
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function open(next: string, row: Row | null = selected) {
    setSelected(row);
    setMode(next);
    setError("");
    form.resetFields();
    if (next === "config") form.setFieldsValue(data.config);
    else if (next === "order" || next === "request")
      form.setFieldsValue({
        businessDate: today,
        reason: "",
        lines: [{ quantity: "1", discount: "0", tax: "0" }],
        freight: [],
      });
    else if (next === "edit-order" || next === "edit-request")
      form.setFieldsValue(row?.input);
    else if (next === "from-request")
      form.setFieldsValue({ ...row?.input, requestId: row?.id });
    else if (next === "stock")
      form.setFieldsValue({
        kind: "OPENING",
        businessDate: today,
        lines: [{ quantity: "1" }],
      });
    else if (next === "edit-stock") form.setFieldsValue(row?.input.data);
    else if (next === "receive" || next === "shipment")
      form.setFieldsValue({
        businessDate: today,
        lines: ((row?.lines as Row[]) || []).map((l) => ({
          lineId: l.id,
          quantity: "0",
        })),
        freight: [],
      });
    else form.setFieldsValue({ businessDate: today, kind: "RECEIVE" });
  }
  async function submit(v: Record<string, unknown>) {
    const version = { expectedVersion: selected?.version };
    if (mode === "config")
      return action(base + "/config", {
        ...v,
        expectedVersion: data.config?.version || 0,
      });
    if (mode === "request") return action(base + "/requests", v);
    if (mode === "edit-request")
      return action(base + "/requests/" + selected?.id + "/draft", {
        ...version,
        data: v,
      });
    if (["order", "from-request", "edit-order"].includes(mode)) {
      const { requestId, ...input } = v;
      const value = {
        ...(requestId
          ? { requestId }
          : selected?.requestId && mode === "edit-order"
            ? { requestId: selected.requestId }
            : {}),
        data: input,
      };
      return mode === "edit-order"
        ? action(
            base + "/orders/" + selected?.id + "/draft",
            { ...version, value },
            selected?.id,
          )
        : action(base + "/orders", value);
    }
    if (mode === "receive" || mode === "shipment") {
      const { externalId, ...fields } = v;
      const body = {
        ...fields,
        ...version,
        lines: (v.lines as { lineId: string; quantity: string }[]).filter(
          (l) => l.quantity && !/^0(?:\.0+)?$/.test(l.quantity),
        ),
      };
      return action(
        base +
          "/orders/" +
          selected?.id +
          (mode === "receive" ? "/receive" : "/shipments"),
        mode === "receive" ? body : { externalId, receipt: body },
        selected?.id,
      );
    }
    if (mode === "cancel-order")
      return action(
        base + "/orders/" + selected?.id + "/cancel",
        { ...version, ...v },
        selected?.id,
      );
    if (mode === "cancel-shipment")
      return action(base + "/shipments/" + selected?.id + "/cancel", {
        reason: v.reason,
        attachmentId: v.attachmentId,
      });
    if (mode === "stock" || mode === "edit-stock")
      return mode === "stock"
        ? action(base, v)
        : action(
            base + "/" + selected?.id + "/draft",
            { ...version, data: v },
            selected?.id,
          );
    if (mode === "transit")
      return action(base + "/transit/" + selected?.id, { ...version, ...v });
    if (mode === "reverse" || mode === "resolve")
      return action(
        base + "/" + selected?.id + "/" + mode,
        { ...version, ...v },
        selected?.id,
      );
  }
  const dateField = (
    <Form.Item
      name="businessDate"
      label="业务日期（门店当地）"
      rules={required}
    >
      <Input type="date" max={today} />
    </Form.Item>
  );
  const evidence = (
    <>
      <Form.Item name="reason" label="原因／业务说明" rules={required}>
        <Input.TextArea maxLength={500} />
      </Form.Item>
      <Form.Item
        name="attachmentId"
        label="凭证（先在门店凭证上传）"
        rules={required}
      >
        <Select options={fileOptions} />
      </Form.Item>
    </>
  );
  const freightFields = (
    <>
      <Typography.Paragraph>
        填写本次实际承担的分类未税运费及税额；商品价内已含运费不重复填写。
      </Typography.Paragraph>
      <Form.List name="freight">
        {(fields, { add, remove }) => (
          <>
            {fields.map((f) => (
              <Space key={f.key} wrap>
                <Form.Item
                  name={[f.name, "categoryId"]}
                  label="分类"
                  rules={required}
                >
                  <Select
                    style={{ width: 170 }}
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
                  label="运费税"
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
  );
  const purchaseFields = (
    <>
      <Form.Item name="supplierId" label="供应商" rules={required}>
        <Select options={options("suppliers")} />
      </Form.Item>
      <Form.Item name="warehouseId" label="收货仓库" rules={required}>
        <Select options={options("warehouses")} />
      </Form.Item>
      {dateField}
      {evidence}
      <Form.List name="lines">
        {(fields, { add, remove }) => (
          <>
            {fields.map((f) => (
              <Card
                key={f.key}
                size="small"
                title={"商品 " + (f.name + 1)}
                extra={<Button onClick={() => remove(f.name)}>移除</Button>}
              >
                <Space wrap>
                  <Form.Item
                    name={[f.name, "itemId"]}
                    label="物品"
                    rules={required}
                  >
                    <Select style={{ width: 170 }} options={options("items")} />
                  </Form.Item>
                  <Form.Item
                    name={[f.name, "unitId"]}
                    label="协议采购单位"
                    rules={required}
                  >
                    <Select style={{ width: 140 }} options={options("units")} />
                  </Form.Item>
                  {[
                    ["quantity", "数量"],
                    ["discount", "商品优惠"],
                    ["tax", "商品税额"],
                    ["weight", "行总重量"],
                  ].map(([key, label]) => (
                    <Form.Item
                      key={key}
                      name={[f.name, key]}
                      label={label}
                      rules={key === "weight" ? [] : required}
                    >
                      <Input style={{ width: 130 }} />
                    </Form.Item>
                  ))}
                </Space>
              </Card>
            ))}
            <Button
              onClick={() => add({ quantity: "1", discount: "0", tax: "0" })}
            >
              添加物品
            </Button>
          </>
        )}
      </Form.List>
      {freightFields}
    </>
  );
  const mainRows = section === "procurement" ? data.orders : data.documents;
  const [detailOpen, setDetailOpen] = useState(false);
  const view = async (row: Row) => {
    try {
      setSelected(
        await request<Row>(
          base + (section === "procurement" ? "/orders/" : "/") + row.id,
        ),
      );
      setDetailOpen(true);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const titles: Record<string, string> = {
    config: "采购路径配置",
    request: "新建采购申请",
    order: "新建采购订单",
    "from-request": "从申请生成订单",
    "edit-request": "编辑采购申请",
    "edit-order": "编辑订单草稿",
    receive: "登记本次实际收货",
    shipment: "登记实际发货来源",
    "cancel-order": "取消订单未收部分",
    "cancel-shipment": "取消未收货发货记录",
    stock: "新建库存业务",
    "edit-stock": "编辑库存草稿",
    reverse: "反审库存来源",
    resolve: "登记差异处理结果",
    transit: "在途收货／退回／核销",
  };
  return (
    <>
      {error && <Alert type="error" showIcon message={error} />}
      <Card
        title={
          section === "procurement" ? "申请、订单与分批收货" : "库存与调拨"
        }
        extra={
          <Space wrap>
            <Button
              disabled={busy}
              onClick={() => {
                void reload().catch((e) => setError(e.message));
              }}
            >
              刷新
            </Button>
            {section === "procurement" ? (
              <>
                {can("purchase.configure") && (
                  <Button onClick={() => open("config", null)}>采购路径</Button>
                )}
                {can("procurement.manage") && can("purchase.edit") && (
                  <>
                    <Button onClick={() => open("request", null)}>
                      新建申请
                    </Button>
                    <Button type="primary" onClick={() => open("order", null)}>
                      新建订单
                    </Button>
                  </>
                )}
              </>
            ) : (
              can("inventory.edit") && (
                <Button type="primary" onClick={() => open("stock", null)}>
                  新建库存业务
                </Button>
              )
            )}
          </Space>
        }
      >
        <Typography.Paragraph type="secondary">
          {section === "procurement"
            ? "订单审核占用预算；分批收货将对应占用转为实际使用，付款与退货在“采购入库与结算”办理。自动收货只处理登记的实际发货来源，不使用预计量。"
            : "库存出库按仓库 FIFO。盘点只录实盘数量，审核直接生成盈亏；无成本盘盈、零库存金额调整保留差异记录，不自动套用未来价格。"}
        </Typography.Paragraph>
        <Table
          rowKey="id"
          dataSource={mainRows || []}
          columns={[
            {
              title: "单据",
              dataIndex: "id",
              render: (_, r) => (
                <Button type="link" onClick={() => void view(r)}>
                  {r.id.slice(0, 8)}
                </Button>
              ),
            },
            {
              title: "类型",
              dataIndex: "kind",
              render: (v) => kinds[text(v)] || "采购订单",
            },
            {
              title: "业务日期",
              dataIndex: "businessDate",
              render: (v) => text(v).slice(0, 10),
            },
            {
              title: "状态",
              dataIndex: "status",
              render: (v) => <Tag>{statuses[text(v)] || text(v)}</Tag>,
            },
            ...(section === "procurement"
              ? [{ title: "剩余预算占用", dataIndex: "reserved" }]
              : []),
          ]}
        />
      </Card>
      {section === "procurement" && (
        <>
          <Card title="采购申请">
            <Table
              rowKey="id"
              dataSource={data.requests || []}
              columns={[
                {
                  title: "编号",
                  dataIndex: "id",
                  render: (v) => text(v).slice(0, 8),
                },
                {
                  title: "状态",
                  dataIndex: "status",
                  render: (v) => statuses[text(v)],
                },
                { title: "业务说明", render: (_, r) => text(r.input.reason) },
                {
                  title: "操作",
                  render: (_, r) => (
                    <Space wrap>
                      {r.status === "DRAFT" && can("purchase.edit") && (
                        <Button onClick={() => open("edit-request", r)}>
                          编辑
                        </Button>
                      )}
                      {r.status === "DRAFT" && can("purchase.approve") && (
                        <Button
                          disabled={busy}
                          onClick={() =>
                            void action(
                              base + "/requests/" + r.id + "/approve",
                              { expectedVersion: r.version },
                            )
                          }
                        >
                          审核申请
                        </Button>
                      )}
                      {r.status === "APPROVED" && can("purchase.edit") && (
                        <Button onClick={() => open("from-request", r)}>
                          据此建单
                        </Button>
                      )}
                    </Space>
                  ),
                },
              ]}
            />
          </Card>
          <Card title="实际发货来源与异常">
            <Table
              rowKey="id"
              dataSource={data.shipments || []}
              columns={[
                { title: "来源编号", dataIndex: "externalId" },
                {
                  title: "状态",
                  dataIndex: "status",
                  render: (v) => statuses[text(v)],
                },
                { title: "异常", dataIndex: "error" },
                {
                  title: "收货单",
                  dataIndex: "purchaseId",
                  render: (v) => text(v).slice(0, 8),
                },
                {
                  title: "操作",
                  render: (_, r) =>
                    (r.status === "PENDING" || r.status === "ERROR") &&
                    can("purchase.approve") ? (
                      <Space>
                        <Button
                          disabled={busy}
                          onClick={() =>
                            void action(
                              base + "/shipments/" + r.id + "/process",
                              {},
                            )
                          }
                        >
                          按发货量收货／重试
                        </Button>
                        <Button onClick={() => open("cancel-shipment", r)}>
                          取消来源
                        </Button>
                      </Space>
                    ) : null,
                },
              ]}
            />
          </Card>
        </>
      )}
      {detailOpen && selected && selected.input && (
        <Drawer
          open
          width="min(920px, 100vw)"
          onClose={() => {
            setDetailOpen(false);
            setSelected(null);
          }}
          title={"单据详情 " + selected.id.slice(0, 8)}
        >
          {error && <Alert type="error" showIcon message={error} />}
          <Descriptions
            items={[
              {
                key: "status",
                label: "状态",
                children: statuses[selected.status],
              },
              { key: "version", label: "版本", children: selected.version },
              ...(section === "procurement"
                ? [
                    {
                      key: "reserve",
                      label: "剩余预算占用",
                      children: text(selected.reserved),
                    },
                    {
                      key: "month",
                      label: "预算归属月",
                      children: text(selected.budgetMonth),
                    },
                    {
                      key: "budget",
                      label: "原订单预算",
                      children: text(selected.snapshot?.budget),
                    },
                  ]
                : [
                    {
                      key: "reason",
                      label: "业务说明",
                      children: text(
                        (selected.input.data as Record<string, unknown>)
                          ?.reason,
                      ),
                    },
                  ]),
            ]}
          />
          {!!selected.resolution && (
            <Alert
              type="warning"
              message={text(
                (selected.resolution as Record<string, unknown>).reason ||
                  "已登记处理意见（未自动变更库存）",
              )}
            />
          )}
          {section === "procurement" && (
            <Table
              rowKey="id"
              pagination={false}
              dataSource={
                selected.status === "DRAFT"
                  ? ((selected.snapshot?.lines as Row[]) || []).map(
                      (line, index) => ({
                        ...selected,
                        id: String(index),
                        quantity: line.quantity,
                        received: "0",
                        released: "0",
                        snapshot: line,
                      }),
                    )
                  : (selected.lines as Row[]) || []
              }
              columns={[
                { title: "物品", render: (_, r) => text(r.snapshot?.name) },
                { title: "订单量", dataIndex: "quantity" },
                { title: "已收量", dataIndex: "received" },
                { title: "已释放占用", dataIndex: "released" },
              ]}
            />
          )}
          {section === "inventory" && (
            <Table
              rowKey="id"
              pagination={false}
              dataSource={(selected.entries as Row[]) || []}
              columns={[
                {
                  title: "物品",
                  dataIndex: "itemId",
                  render: (v) => name("items", v),
                },
                { title: "数量变化", dataIndex: "quantity" },
                { title: "金额变化", dataIndex: "cost" },
                { title: "业务类型", dataIndex: "action" },
              ]}
            />
          )}
          <Space wrap>
            {selected.status === "DRAFT" && (
              <>
                {(section === "procurement"
                  ? can("purchase.edit")
                  : can("inventory.edit")) && (
                  <Button
                    onClick={() =>
                      open(
                        section === "procurement" ? "edit-order" : "edit-stock",
                      )
                    }
                  >
                    编辑／重新核对
                  </Button>
                )}
                {(section === "procurement"
                  ? can("purchase.approve")
                  : can("inventory.approve")) && (
                  <Button
                    loading={busy}
                    type="primary"
                    onClick={() =>
                      Modal.confirm({
                        title: "确认审核生效？",
                        content:
                          section === "procurement"
                            ? "订单将占用预算，价格快照冻结。"
                            : "会产生库存流水；盘点盈亏不再另行审核。",
                        onOk: () =>
                          action(
                            base +
                              (section === "procurement" ? "/orders/" : "/") +
                              selected.id +
                              "/approve",
                            {
                              expectedVersion: selected.version,
                              ...(section === "procurement"
                                ? { snapshotHash: selected.snapshotHash }
                                : {}),
                            },
                            selected.id,
                          ),
                      })
                    }
                  >
                    审核
                  </Button>
                )}
              </>
            )}
            {section === "procurement" &&
              selected.status === "APPROVED" &&
              can("purchase.approve") && (
                <>
                  <Button onClick={() => open("receive")}>分批收货</Button>
                  <Button onClick={() => open("shipment")}>登记实际发货</Button>
                  <Button danger onClick={() => open("cancel-order")}>
                    取消未收部分
                  </Button>
                </>
              )}
            {section === "inventory" &&
              selected.status === "POSTED" &&
              can("inventory.approve") && (
                <Button danger onClick={() => open("reverse")}>
                  反审来源
                </Button>
              )}
            {section === "inventory" &&
              selected.status === "BLOCKED" &&
              can("inventory.approve") && (
                <Button onClick={() => open("resolve")}>
                  登记差异处理结果
                </Button>
              )}
          </Space>
          {section === "procurement" && (
            <>
              <Typography.Title level={5}>来源收货单</Typography.Title>
              <Table
                rowKey="id"
                dataSource={(selected.receipts as Row[]) || []}
                columns={[
                  {
                    title: "收货单",
                    dataIndex: "id",
                    render: (v) => text(v).slice(0, 8),
                  },
                  {
                    title: "收货日期",
                    dataIndex: "businessDate",
                    render: (v) => text(v).slice(0, 10),
                  },
                  { title: "原应付", dataIndex: "payable" },
                  { title: "预算使用", dataIndex: "budget" },
                ]}
              />
            </>
          )}
        </Drawer>
      )}
      {section === "inventory" && (
        <>
          <Card title="仓库来源库存">
            <Table
              rowKey="id"
              dataSource={data.layers || []}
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
                { title: "剩余数量", dataIndex: "remaining" },
                { title: "剩余金额", dataIndex: "remainingCost" },
                { title: "批次", dataIndex: "batchCode" },
                {
                  title: "保质期",
                  dataIndex: "expiresAt",
                  render: (v) => text(v).slice(0, 10),
                },
              ]}
            />
          </Card>
          <Card title="调拨在途（两侧门店均需授权）">
            <Table
              rowKey="id"
              dataSource={data.transits || []}
              columns={[
                {
                  title: "编号",
                  dataIndex: "id",
                  render: (v) => text(v).slice(0, 8),
                },
                { title: "调出量", dataIndex: "quantity" },
                { title: "在途量", dataIndex: "remaining" },
                { title: "在途金额", dataIndex: "remainingCost" },
                {
                  title: "操作",
                  render: (_, r) =>
                    can("inventory.approve") && text(r.remaining) !== "0" ? (
                      <Button onClick={() => open("transit", r)}>
                        收货／退回／核销
                      </Button>
                    ) : null,
                },
              ]}
            />
          </Card>
        </>
      )}
      <Modal
        title={titles[mode]}
        width={1000}
        open={!!mode}
        onCancel={() => !busy && setMode("")}
        onOk={() => form.submit()}
        confirmLoading={busy}
        destroyOnClose
      >
        {error && <Alert type="error" message={error} />}
        <Form form={form} layout="vertical" onFinish={submit}>
          {mode === "config" && (
            <>
              {[
                ["requireOrder", "必须通过订单收货"],
                ["requireRequest", "订单必须来源于已审核申请"],
                ["autoReceive", "登记实际发货后自动按发货量收货"],
              ].map(([k, label]) => (
                <Form.Item
                  key={k}
                  name={k}
                  label={label}
                  valuePropName="checked"
                >
                  <Switch />
                </Form.Item>
              ))}
              <Alert
                type="info"
                message="自动收货仍执行相同权限、预算与供货范围校验，失败进入发货异常，不使用预计数量。"
              />
            </>
          )}
          {[
            "request",
            "order",
            "from-request",
            "edit-order",
            "edit-request",
          ].includes(mode) && (
            <>
              {mode === "from-request" && (
                <Form.Item name="requestId" hidden>
                  <Input />
                </Form.Item>
              )}
              {purchaseFields}
            </>
          )}
          {(mode === "receive" || mode === "shipment") && (
            <>
              {mode === "shipment" && (
                <Form.Item
                  name="externalId"
                  label="实际发货来源唯一编号"
                  rules={required}
                >
                  <Input />
                </Form.Item>
              )}
              {dateField}
              {evidence}
              <Typography.Paragraph>
                本次不收的行保留0。商品价和税费沿用已审核订单快照；以下运费按本次实际归属填写。
              </Typography.Paragraph>
              <Form.List name="lines">
                {(fields) => (
                  <>
                    {fields.map((f) => {
                      const line = (selected?.lines as Row[])?.[f.name];
                      return (
                        <Space key={f.key}>
                          <Form.Item name={[f.name, "lineId"]} hidden>
                            <Input />
                          </Form.Item>
                          <Form.Item
                            name={[f.name, "quantity"]}
                            label={
                              text(line?.snapshot?.name) +
                              "（订单 " +
                              text(line?.quantity) +
                              " / 已收 " +
                              text(line?.received) +
                              "）"
                            }
                            rules={required}
                          >
                            <Input inputMode="decimal" />
                          </Form.Item>
                        </Space>
                      );
                    })}
                  </>
                )}
              </Form.List>
              {freightFields}
            </>
          )}
          {["cancel-order", "cancel-shipment", "reverse", "resolve"].includes(
            mode,
          ) && (
            <>
              {mode !== "cancel-shipment" && dateField}
              {evidence}
              {mode === "resolve" && (
                <Alert
                  type="info"
                  message="这里只登记差异的处理依据，不改变库存、不将零库存差额分摊给未来新入库。"
                />
              )}
            </>
          )}
          {(mode === "stock" || mode === "edit-stock") && (
            <>
              <Form.Item name="kind" label="库存业务类型" rules={required}>
                <Select
                  options={Object.entries(kinds).map(([value, label]) => ({
                    value,
                    label,
                  }))}
                />
              </Form.Item>
              <Form.Item name="warehouseId" label="本店仓库" rules={required}>
                <Select options={options("warehouses")} />
              </Form.Item>
              {dateField}
              {evidence}
              {kind === "OPENING" && (
                <>
                  <Form.Item
                    name="businessConfirmation"
                    label="业务负责人核对确认说明"
                    rules={required}
                  >
                    <Input />
                  </Form.Item>
                  <Form.Item
                    name="financeConfirmation"
                    label="财务核对确认说明"
                    rules={required}
                  >
                    <Input />
                  </Form.Item>
                  <Alert
                    type="info"
                    message="期初仅数量和金额，不要求补历史实际批次；历史未结业务须先处理。"
                  />
                </>
              )}
              {(kind === "COUNT" || kind === "ADJUST") && (
                <Form.Item
                  name="sourcePurchaseId"
                  label="关联采购来源编号（晚入库更正时填写）"
                  preserve={false}
                >
                  <Input placeholder="填写采购单完整编号；更正原因和凭据请在上方说明" />
                </Form.Item>
              )}
              {kind === "TRANSFER" && (
                <Form.Item
                  name="targetStoreId"
                  label="调入门店"
                  rules={required}
                  preserve={false}
                >
                  <Select
                    options={stores
                      .filter((s) => s.id !== store.id)
                      .map((s) => ({ value: s.id, label: s.name }))}
                  />
                </Form.Item>
              )}
              {(kind === "MOVE" || kind === "TRANSFER") && (
                <Form.Item
                  name="targetWarehouseId"
                  label="调入仓库"
                  rules={required}
                  preserve={false}
                >
                  <Select
                    options={options("warehouses", kind === "TRANSFER")}
                  />
                </Form.Item>
              )}
              <Form.List name="lines">
                {(fields, { add, remove }) => (
                  <>
                    {fields.map((f) => (
                      <Card
                        key={f.key}
                        size="small"
                        title={"物品 " + (f.name + 1)}
                        extra={
                          <Button onClick={() => remove(f.name)}>移除</Button>
                        }
                      >
                        <Space wrap>
                          <Form.Item
                            name={[f.name, "itemId"]}
                            label="本店物品"
                            rules={required}
                          >
                            <Select
                              style={{ width: 170 }}
                              options={options("items")}
                            />
                          </Form.Item>
                          {kind === "TRANSFER" && (
                            <Form.Item
                              name={[f.name, "targetItemId"]}
                              label="调入对应物品（基本单位须相同）"
                              rules={required}
                              preserve={false}
                            >
                              <Select
                                style={{ width: 190 }}
                                options={options("items", true)}
                              />
                            </Form.Item>
                          )}
                          <Form.Item
                            name={[f.name, "quantity"]}
                            label={
                              kind === "COUNT"
                                ? "实盘数量"
                                : kind === "ADJUST"
                                  ? "数量填0（不改数量）"
                                  : "库存基本单位数量"
                            }
                            rules={required}
                          >
                            <Input inputMode="decimal" />
                          </Form.Item>
                          {(kind === "OPENING" || kind === "ADJUST") && (
                            <Form.Item
                              name={[f.name, "amount"]}
                              label={
                                kind === "OPENING"
                                  ? "期初总金额"
                                  : "金额差额（可负数）"
                              }
                              rules={required}
                              preserve={false}
                            >
                              <Input />
                            </Form.Item>
                          )}
                        </Space>
                      </Card>
                    ))}
                    <Button
                      onClick={() =>
                        add({ quantity: kind === "ADJUST" ? "0" : "1" })
                      }
                    >
                      添加物品
                    </Button>
                  </>
                )}
              </Form.List>
            </>
          )}
          {mode === "transit" && (
            <>
              <Form.Item name="kind" label="在途处理" rules={required}>
                <Select
                  options={[
                    { value: "RECEIVE", label: "实际收到，进入调入仓库" },
                    { value: "RETURN", label: "实际退回调出仓库" },
                    {
                      value: "WRITE_OFF",
                      label: "短少／破损差异核销（不伪装收货）",
                    },
                  ]}
                />
              </Form.Item>
              <Form.Item
                name="quantity"
                label={"本次处理数量（剩余 " + text(selected?.remaining) + "）"}
                rules={required}
              >
                <Input inputMode="decimal" />
              </Form.Item>
              {dateField}
              {evidence}
            </>
          )}
        </Form>
      </Modal>
    </>
  );
}
