import { Input, Select, Tag, Alert, Button } from "../ui";
import { useEffect, useRef, useState } from "react";
import {
  Card,
  Collapse,
  Descriptions,
  Form,
  Modal,
  Space,
  Table,
  Typography,
} from "../ui/business";
import type {
  Capability,
  SessionView,
  VersionedRecord,
} from "../../../../packages/contracts";
import { list, request } from "./http";

type Row = {
  id: string;
  code: string;
  externalId: string;
  externalStoreId: string;
  connectionId: string;
  sourceVersion: number;
  version: number;
  revision: number;
  status: string;
  error: string | null;
  menuKey: string;
  name: string;
  cursor: string | null;
  businessDate: string;
  quantity: string;
  cost: string;
  returnedQuantity: string;
  consumedQuantity: string;
  preparedQuantity: string | null;
  gross: string;
  discount: string;
  refund: string;
  disposition: string;
  components: { warehouseId: string; itemId: string; quantity: string }[];
  raw: unknown;
};
type Detail = Row & {
  lines: Row[];
  consumptions: Row[];
  refunds: {
    id: string;
    externalId: string;
    externalLineId: string;
    amount: string;
    sourceVersion: number;
  }[];
};
type Data = {
  connections: Row[];
  boms: Row[];
  orders: Row[];
  events: Row[];
  returns: Row[];
};
type Summary = {
  netRevenue: string;
  recordedCost: string;
  grossProfit: string | null;
  grossMargin: string | null;
  incomplete: boolean;
  incompleteLines: number;
  unresolvedEvents: number;
  periodBasis: string;
  differences: { action: string; _sum: { cost: string; quantity: string } }[];
};
const labels: Record<string, string> = {
  OPEN: "未完成",
  COMPLETED: "已完成",
  CANCELLED: "已取消",
  RECEIVED: "待规范化",
  ACCEPTED: "已接收",
  STALE: "旧版本已忽略",
  DUPLICATE: "重复已忽略",
  CONFLICT: "版本冲突",
  REJECTED: "字段待核对",
  RESOLVED: "已关联替代来源",
  DRAFT: "待审核",
  APPROVED: "已审核",
  USABLE: "可继续使用",
  UNUSABLE: "无法再使用",
  COUNT_GAIN: "盘盈",
  COUNT_LOSS: "盘亏",
  LOSS: "报损",
  ADJUST: "当前金额调整",
  REVERSE: "差异反审",
};
const required = [{ required: true, message: "请填写此项" }];

export function PosWorkspace({
  store,
}: {
  store: SessionView["stores"][number];
}) {
  const root = "/stores/" + store.id,
    base = root + "/pos";
  const can = (cap: Capability) => store.capabilities.includes(cap);
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: store.timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const [range, setRange] = useState({ from: today, to: today });
  const [data, setData] = useState<Data>({
    connections: [],
    boms: [],
    orders: [],
    events: [],
    returns: [],
  });
  const [totals, setTotals] = useState<Summary | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [refs, setRefs] = useState<{
    items: VersionedRecord[];
    warehouses: VersionedRecord[];
    files: VersionedRecord[];
  }>({ items: [], warehouses: [], files: [] });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState("");
  const [target, setTarget] = useState<Row | null>(null);
  const [form] = Form.useForm();
  const pending = useRef<{ signature: string; key: string } | null>(null);
  async function refresh() {
    const [rows, summary] = await Promise.all([
      request<Data>(base),
      request<Summary>(base + "/summary?" + new URLSearchParams(range)),
    ]);
    setData(rows);
    setTotals(summary);
    if (detail) setDetail(await request<Detail>(base + "/orders/" + detail.id));
  }
  useEffect(() => {
    let live = true;
    Promise.all([
      request<Data>(base),
      request<Summary>(base + "/summary?" + new URLSearchParams(range)),
    ])
      .then(([rows, s]) => {
        if (live) {
          setData(rows);
          setTotals(s);
        }
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [base, range]);
  useEffect(() => {
    let live = true;
    Promise.all([
      can("masterdata.view") ? list(store.id, "items") : [],
      can("masterdata.view") ? list(store.id, "warehouses") : [],
      can("attachments.view")
        ? request<{ items: VersionedRecord[] }>(root + "/attachments")
        : { items: [] },
    ])
      .then(([items, warehouses, files]) => {
        if (live) setRefs({ items, warehouses, files: files.items });
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [root]);
  async function act(path: string, body: unknown) {
    const signature = JSON.stringify([path, body]);
    if (pending.current?.signature !== signature)
      pending.current = { signature, key: crypto.randomUUID() };
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request(path, {
        method: "POST",
        headers: { "Idempotency-Key": pending.current.key },
        body: JSON.stringify(body),
      });
      pending.current = null;
      setMode("");
      setNotice("已保存，请核对单据状态和异常记录。");
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const options = (kind: "items" | "warehouses" | "files") =>
    refs[kind].map((r) => ({
      value: r.id,
      label: String(r.name || r.originalName || r.id),
    }));
  const open = (m: string, r?: Row) => {
    setMode(m);
    setTarget(r || null);
    form.resetFields();
    form.setFieldsValue(
      m === "bom"
        ? {
            connectionId: r?.connectionId,
            menuKey: r?.menuKey,
            name: r?.name,
            expectedRevision: r?.revision || 0,
            components: r?.components || [{ quantity: "1" }],
          }
        : m === "import"
          ? { connectionId: r?.id, events: "" }
          : m === "return"
            ? { quantity: "1", disposition: "USABLE", businessDate: today }
            : {},
    );
  };
  const selectDetail = async (r: Row) => {
    try {
      setDetail(await request<Detail>(base + "/orders/" + r.id));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const evidence = (
    <>
      <Form.Item name="reason" label="原因与核对说明" rules={required}>
        <Input.TextArea />
      </Form.Item>
      <Form.Item
        name="attachmentId"
        label="凭证（先在门店凭证上传）"
        rules={required}
      >
        <Select options={options("files")} />
      </Form.Item>
    </>
  );
  async function submit(values: Record<string, unknown>) {
    if (mode === "connection") return act(base + "/connections", values);
    if (mode === "bom") return act(base + "/boms", values);
    if (mode === "return")
      return act(base + "/returns", { ...values, consumptionId: target!.id });
    if (mode === "resolve")
      return act(base + "/events/" + target!.id + "/resolve", values);
    if (mode === "import") {
      try {
        const connection = data.connections.find(
          (c) => c.id === values.connectionId,
        );
        if (!connection) throw new Error("请选择连接");
        const events = JSON.parse(String(values.events));
        if (!Array.isArray(events)) throw new Error("样例须为事件数组");
        await act(base + "/connections/" + connection.id + "/batches", {
          sourceBatchId: values.sourceBatchId,
          expectedCursor: connection.cursor,
          nextCursor: String(values.nextCursor || "") || null,
          events,
        });
      } catch (e) {
        setError((e as Error).message);
      }
    }
  }
  const latestBoms = data.boms.filter(
    (b, i, rows) =>
      rows.findIndex(
        (x) => x.connectionId === b.connectionId && x.menuKey === b.menuKey,
      ) === i,
  );
  return (
    <Space direction="vertical" size="middle" style={{ display: "flex" }}>
      <Alert
        type="warning"
        showIcon
        message="POS 本地接入验证：真实联调尚未验收"
        description="当前支持内部规范事件导入、BOM扣料、失败补扣与成本核对。尚未配置上游真实认证、分页或通知接口；这里的数据不能证明真实POS字段已验证。"
      />
      {error && (
        <Alert
          type="error"
          showIcon
          message={error}
          closable
          onClose={() => setError("")}
        />
      )}
      {notice && <Alert type="success" message={notice} />}
      <Card
        title="销售与成本概览"
        extra={
          <Button
            loading={busy}
            onClick={() => void refresh().catch((e) => setError(e.message))}
          >
            刷新
          </Button>
        }
      >
        <Space wrap>
          <label>
            销售归属日从{" "}
            <Input
              type="date"
              value={range.from}
              onChange={(e) => setRange({ ...range, from: e.target.value })}
            />
          </label>
          <label>
            至{" "}
            <Input
              type="date"
              value={range.to}
              onChange={(e) => setRange({ ...range, to: e.target.value })}
            />
          </label>
          <Tag>{store.currency}</Tag>
        </Space>
        {totals && (
          <>
            <Descriptions
              items={[
                {
                  key: "revenue",
                  label: "净商品收入",
                  children: totals.netRevenue,
                },
                {
                  key: "cost",
                  label: "已记录净耗料成本",
                  children: totals.recordedCost,
                },
                {
                  key: "profit",
                  label: "成本毛利",
                  children: totals.grossProfit ?? "—（数据未完整）",
                },
                {
                  key: "margin",
                  label: "毛利率",
                  children:
                    totals.grossMargin === null
                      ? "—"
                      : (Number(totals.grossMargin) * 100).toFixed(2) + "%",
                },
              ]}
            />
            {totals.incomplete && (
              <Alert
                type="warning"
                message={`数据未完整：${totals.incompleteLines} 行扣料待处理，${totals.unresolvedEvents} 条来源待核对；未完成订单也会阻止完整毛利展示。`}
              />
            )}
            <Typography.Paragraph type="secondary">
              {totals.periodBasis}。税、小费不计净商品收入；仅退款保留耗料成本。
            </Typography.Paragraph>
            <Table
              rowKey="action"
              size="small"
              pagination={false}
              dataSource={totals.differences}
              columns={[
                {
                  title: "库存差异（单列，不计入销售成本）",
                  dataIndex: "action",
                  render: (v) => labels[String(v)] || v,
                },
                { title: "数量变化", render: (_, r) => r._sum.quantity },
                { title: "金额变化", render: (_, r) => r._sum.cost },
              ]}
            />
          </>
        )}
      </Card>
      <Card title="POS 销售来源">
        <Table
          rowKey="id"
          dataSource={data.orders}
          columns={[
            {
              title: "上游订单",
              dataIndex: "externalId",
              render: (_, r) => (
                <Button type="link" onClick={() => void selectDetail(r)}>
                  {r.externalId}
                </Button>
              ),
            },
            { title: "版本", dataIndex: "sourceVersion" },
            {
              title: "销售归属日",
              dataIndex: "businessDate",
              render: (v) => String(v).slice(0, 10),
            },
            {
              title: "状态",
              dataIndex: "status",
              render: (v) => labels[String(v)],
            },
            {
              title: "操作",
              render: (_, r) =>
                can("pos.process") && (
                  <Button
                    disabled={busy}
                    onClick={() =>
                      void act(base + "/orders/" + r.id + "/process", {
                        expectedVersion: r.sourceVersion,
                      })
                    }
                  >
                    扣料／补扣失败行
                  </Button>
                ),
            },
          ]}
        />
      </Card>
      {detail && (
        <Card
          title={"销售明细 · " + detail.externalId}
          extra={<Button onClick={() => setDetail(null)}>关闭</Button>}
        >
          <Typography.Paragraph>
            扣料以明确制作数量为准；套餐、规格和加料须映射完整成本卡。每行物料一起成功或失败，已成功行不会重复扣。
          </Typography.Paragraph>
          <Table
            rowKey="id"
            dataSource={detail.lines}
            pagination={false}
            columns={[
              { title: "来源行", dataIndex: "externalId" },
              { title: "菜品组合", dataIndex: "menuKey" },
              { title: "销量", dataIndex: "quantity" },
              {
                title: "已制作",
                dataIndex: "preparedQuantity",
                render: (v) => v ?? "未知",
              },
              { title: "已扣份数", dataIndex: "consumedQuantity" },
              { title: "累计商品退款", dataIndex: "refund" },
              { title: "异常", dataIndex: "error" },
            ]}
          />
          <Typography.Title level={5}>商品退款来源</Typography.Title>
          <Table
            rowKey="id"
            dataSource={detail.refunds}
            pagination={false}
            columns={[
              { title: "稳定退款编号", dataIndex: "externalId" },
              { title: "销售行", dataIndex: "externalLineId" },
              { title: "当前商品退款金额", dataIndex: "amount" },
              { title: "来源版本", dataIndex: "sourceVersion" },
            ]}
          />
          <Typography.Title level={5}>原耗料与实际物料退库</Typography.Title>
          <Table
            rowKey="id"
            dataSource={detail.consumptions}
            columns={[
              {
                title: "耗料来源",
                dataIndex: "id",
                render: (v) => <Typography.Text copyable>{v}</Typography.Text>,
              },
              { title: "物料数量", dataIndex: "quantity" },
              { title: "原FIFO成本", dataIndex: "cost" },
              { title: "已可用退回数量", dataIndex: "returnedQuantity" },
              {
                title: "操作",
                render: (_, r) =>
                  can("pos.return") && (
                    <Button onClick={() => open("return", r)}>
                      登记实际退回物料
                    </Button>
                  ),
              },
            ]}
          />
        </Card>
      )}
      <Card title="实际物料退回与不可用登记">
        <Table
          rowKey="id"
          dataSource={data.returns}
          columns={[
            { title: "数量", dataIndex: "quantity" },
            {
              title: "去向",
              dataIndex: "disposition",
              render: (v) => labels[String(v)],
            },
            {
              title: "状态",
              dataIndex: "status",
              render: (v) => labels[String(v)],
            },
            { title: "冲回销售成本", dataIndex: "cost" },
            {
              title: "操作",
              render: (_, r) =>
                r.status === "DRAFT" &&
                can("pos.return") &&
                can("inventory.approve") && (
                  <Button
                    disabled={busy}
                    onClick={() =>
                      Modal.confirm({
                        title: "确认实物数量、可用性及凭据后审核？",
                        content:
                          "可用物料按原耗料成本入库；不可用仅留痕，不再次扣库存或重复计损失。",
                        onOk: () =>
                          act(base + "/returns/" + r.id + "/approve", {
                            expectedVersion: r.version,
                          }),
                      })
                    }
                  >
                    审核
                  </Button>
                ),
            },
          ]}
        />
      </Card>
      <Card title="来源异常与同步记录">
        <Table
          rowKey="id"
          dataSource={data.events}
          columns={[
            { title: "事件编号", dataIndex: "externalId" },
            {
              title: "状态",
              dataIndex: "status",
              render: (v) => labels[String(v)],
            },
            { title: "原因", dataIndex: "error" },
            {
              title: "操作",
              render: (_, r) => (
                <Space>
                  <Button
                    onClick={() =>
                      Modal.info({
                        title: "原始事件（只读）",
                        width: 780,
                        content: (
                          <pre
                            style={{
                              whiteSpace: "pre-wrap",
                              maxHeight: 450,
                              overflow: "auto",
                            }}
                          >
                            {JSON.stringify(r.raw, null, 2)}
                          </pre>
                        ),
                      })
                    }
                  >
                    查看来源
                  </Button>
                  {can("pos.sync") &&
                    ["REJECTED", "CONFLICT"].includes(r.status) && (
                      <Button onClick={() => open("resolve", r)}>
                        关联更正来源
                      </Button>
                    )}
                </Space>
              ),
            },
          ]}
        />
      </Card>
      <Card
        title="成本卡与扣料仓库"
        extra={
          can("pos.configure") && (
            <Button onClick={() => open("bom")}>新建成本卡</Button>
          )
        }
      >
        <Table
          rowKey="id"
          dataSource={latestBoms}
          columns={[
            { title: "菜品组合编号", dataIndex: "menuKey" },
            { title: "名称", dataIndex: "name" },
            { title: "版本", dataIndex: "revision" },
            {
              title: "物料及仓库",
              render: (_, r) =>
                r.components
                  .map(
                    (c) =>
                      `${refs.items.find((i) => i.id === c.itemId)?.name || c.itemId} × ${c.quantity} @ ${refs.warehouses.find((w) => w.id === c.warehouseId)?.name || c.warehouseId}`,
                  )
                  .join("；"),
            },
            {
              title: "操作",
              render: (_, r) =>
                can("pos.configure") && (
                  <Button onClick={() => open("bom", r)}>发布新版本</Button>
                ),
            },
          ]}
        />
      </Card>
      <Collapse
        items={[
          {
            key: "tools",
            label: "连接与本地联调工具",
            children: (
              <>
                <Alert
                  type="info"
                  message="此入口接收内部规范样例，不是上游连接测试；勿输入密码、令牌或顾客个人信息。"
                />
                {can("pos.configure") && (
                  <Button onClick={() => open("connection")}>
                    创建本地契约连接
                  </Button>
                )}
                <Table
                  rowKey="id"
                  dataSource={data.connections}
                  columns={[
                    { title: "连接", dataIndex: "code" },
                    { title: "上游门店标识", dataIndex: "externalStoreId" },
                    {
                      title: "已落库游标",
                      dataIndex: "cursor",
                      render: (v) => v ?? "尚无",
                    },
                    { title: "状态", render: () => "本地契约 / 未真实联调" },
                    {
                      title: "操作",
                      render: (_, r) =>
                        can("pos.sync") && (
                          <Button onClick={() => open("import", r)}>
                            导入规范样例
                          </Button>
                        ),
                    },
                  ]}
                />
              </>
            ),
          },
        ]}
      />
      <Modal
        open={!!mode}
        width={800}
        title={
          {
            connection: "创建本地契约连接",
            bom: "发布成本卡版本",
            import: "本地规范事件导入",
            return: "登记实际退回物料",
            resolve: "核对并关联更正来源",
          }[mode]
        }
        onCancel={() => setMode("")}
        onOk={() => form.submit()}
        confirmLoading={busy}
        destroyOnClose
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={(v) => void submit(v)}
          preserve={false}
        >
          {mode === "connection" && (
            <>
              <Form.Item name="code" label="连接名称/编号" rules={required}>
                <Input />
              </Form.Item>
              <Form.Item
                name="externalStoreId"
                label="上游门店标识"
                rules={required}
              >
                <Input />
              </Form.Item>
            </>
          )}
          {(mode === "bom" || mode === "import") && (
            <Form.Item name="connectionId" label="连接" rules={required}>
              <Select
                disabled={!!target}
                options={data.connections.map((c) => ({
                  value: c.id,
                  label: c.code,
                }))}
              />
            </Form.Item>
          )}
          {mode === "bom" && (
            <>
              <Form.Item
                name="menuKey"
                label="菜品、规格及加料组合的稳定编号"
                rules={required}
              >
                <Input disabled={!!target} />
              </Form.Item>
              <Form.Item name="name" label="名称" rules={required}>
                <Input />
              </Form.Item>
              <Form.Item name="expectedRevision" hidden>
                <Input />
              </Form.Item>
              <Alert
                type="info"
                message="填写每一制作份数对应的基本单位净耗用量，已含损耗/出成率不再另加。已冻结销售保持原版本；新版本只用于尚未冻结的销售行。"
              />
              <Form.List name="components">
                {(fields, { add, remove }) => (
                  <>
                    {fields.map((f) => (
                      <Card
                        key={f.key}
                        size="small"
                        title={"物料 " + (f.name + 1)}
                        extra={
                          <Button onClick={() => remove(f.name)}>移除</Button>
                        }
                      >
                        <Form.Item
                          name={[f.name, "itemId"]}
                          label="物料"
                          rules={required}
                        >
                          <Select options={options("items")} />
                        </Form.Item>
                        <Form.Item
                          name={[f.name, "warehouseId"]}
                          label="扣料仓库"
                          rules={required}
                        >
                          <Select options={options("warehouses")} />
                        </Form.Item>
                        <Form.Item
                          name={[f.name, "quantity"]}
                          label="每份耗用基本单位数量"
                          rules={required}
                        >
                          <Input />
                        </Form.Item>
                      </Card>
                    ))}
                    <Button onClick={() => add({ quantity: "1" })}>
                      添加物料
                    </Button>
                  </>
                )}
              </Form.List>
            </>
          )}
          {mode === "import" && (
            <>
              <Form.Item
                name="sourceBatchId"
                label="稳定批次编号（原批重试请保持）"
                rules={required}
              >
                <Input />
              </Form.Item>
              <Form.Item name="nextCursor" label="下一页游标（末页可空）">
                <Input />
              </Form.Item>
              <Form.Item
                name="events"
                label="事件数组：eventId 与 payload；契约见 P4 文档"
                rules={required}
              >
                <Input.TextArea rows={12} />
              </Form.Item>
            </>
          )}
          {mode === "return" && (
            <>
              <Alert
                type="warning"
                message="退回一份已制作菜品不代表恢复整份BOM；这里只登记实际退回的对应物料。"
              />
              <Form.Item
                name="quantity"
                label="实际物料基本单位数量"
                rules={required}
              >
                <Input />
              </Form.Item>
              <Form.Item
                name="disposition"
                label="实物是否可继续使用"
                rules={required}
              >
                <Select
                  options={[
                    { value: "USABLE", label: "可继续使用，审核入库" },
                    { value: "UNUSABLE", label: "不可用，仅记录原损失" },
                  ]}
                />
              </Form.Item>
              <Form.Item
                name="businessDate"
                label="实际退回日期"
                rules={required}
              >
                <Input type="date" />
              </Form.Item>
              {evidence}
            </>
          )}
          {mode === "resolve" && (
            <>
              <Form.Item
                name="replacementEventId"
                label="同一订单已接收的正确事件"
                rules={required}
              >
                <Select
                  options={data.events
                    .filter((e) => e.status === "ACCEPTED")
                    .map((e) => ({ value: e.id, label: e.externalId }))}
                />
              </Form.Item>
              {evidence}
            </>
          )}
        </Form>
      </Modal>
    </Space>
  );
}
