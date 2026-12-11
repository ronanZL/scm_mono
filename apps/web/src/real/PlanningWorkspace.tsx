import { Input, Select, Alert, Button } from "../ui";
import { useEffect, useState } from "react";
import { Card, Checkbox, Collapse, Form, Space, Table, Typography } from "../ui/business";
import type { SessionView } from "../../../../packages/contracts";
import { command, request } from "./http";
// JSON snapshots retain the versioned backend contract for the evidence viewer.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
type Data = {
  forecasts: Row[];
  policies: Row[];
  inbounds: Row[];
  suggestions: Row[];
};
export function PlanningWorkspace({
  store,
}: {
  store: SessionView["stores"][number];
}) {
  const [data, setData] = useState<Data>({
    forecasts: [],
    policies: [],
    inbounds: [],
    suggestions: [],
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<Row>();
  const [answer, setAnswer] = useState<Row>();
  const [reason, setReason] = useState("");
  const [ack, setAck] = useState(false);
  const base = `/stores/${store.id}/planning`;
  const can = (cap: string) => store.capabilities.some((c) => c === cap);
  const refresh = async () => setData(await request<Data>(base));
  useEffect(() => {
    refresh().catch((e) => setError(e.message));
  }, [store.id]);
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const options = (rows: Row[], label: (r: Row) => string) =>
    rows.map((r) => ({ value: r.id, label: label(r) }));
  const field = (name: string, label: string, required = true) => (
    <Form.Item
      key={name}
      name={name}
      label={label}
      rules={required ? [{ required: true }] : []}
    >
      <Input />
    </Form.Item>
  );
  return (
    <Space direction="vertical" style={{ width: "100%" }}>
      <Alert
        type="warning"
        showIcon
        message="P5 本地合成数据验证"
        description="真实 POS 尚未验收。千元用量模型因 R04 未确认而禁用。助手为本地规则模式；采购建议必须人工确认，生成申请草稿后仍需原审批、准入和预算流程。"
      />
      {error && <Alert type="error" showIcon message={error} />}
      <Button onClick={() => act(refresh)} loading={busy}>
        刷新计算记录
      </Button>
      <Card title="预测运行">
        <Table
          rowKey="id"
          dataSource={data.forecasts}
          pagination={{ pageSize: 5 }}
          columns={[
            { title: "来源", dataIndex: "sourceKey" },
            { title: "渠道", dataIndex: "channel" },
            { title: "状态", dataIndex: "status" },
            {
              title: "预测总量",
              render: (_, r) =>
                r.output.summary.forecast_total ?? "未知（不可按零采购）",
            },
          ]}
        />
      </Card>
      <Collapse
        items={[
          {
            key: "forecast",
            label: "本地联调：导入 v3 合成预测输入",
            children: (
              <Form
                layout="vertical"
                onFinish={(v) =>
                  act(async () => {
                    await command(base + "/forecasts", {
                      dataMode: "SYNTHETIC",
                      sourceKey: v.sourceKey,
                      channel: v.channel,
                      input: JSON.parse(v.input),
                    });
                  })
                }
              >
                {field("sourceKey", "来源唯一编号")}
                <Form.Item
                  name="channel"
                  label="渠道"
                  rules={[{ required: true }]}
                >
                  <Select
                    options={[
                      { value: "dine_in", label: "堂食客流" },
                      { value: "delivery", label: "外卖完成单量" },
                    ]}
                  />
                </Form.Item>
                <Form.Item
                  name="input"
                  label="v3 契约 JSON（仅联调）"
                  rules={[{ required: true }]}
                >
                  <Input.TextArea rows={6} />
                </Form.Item>
                <Button
                  htmlType="submit"
                  disabled={!can("planning.calculate")}
                  loading={busy}
                >
                  运行预测并保存依据
                </Button>
              </Form>
            ),
          },
          {
            key: "policy",
            label: "物料采购策略",
            children: (
              <Form
                layout="vertical"
                onFinish={(v) =>
                  act(async () => {
                    await command(base + "/policies", {
                      ...v,
                      expectedVersion: Number(v.expectedVersion),
                      shelfLifeDays: v.shelfLifeDays
                        ? Number(v.shelfLifeDays)
                        : null,
                    });
                  })
                }
              >
                <Typography.Paragraph>
                  策略按仓库与物料唯一保存；更新时填写当前版本。所有数量均按基本单位，模型各自计算，不相加。
                </Typography.Paragraph>
                {field("warehouseId", "仓库 ID")}
                {field("itemId", "物料 ID")}
                {field("supplierId", "供应商 ID")}
                {field("unitId", "采购单位 ID")}
                {field("expectedVersion", "当前版本（新增填 0）")}
                <Form.Item
                  name="model"
                  label="模型"
                  rules={[{ required: true }]}
                >
                  <Select
                    options={[
                      {
                        value: "SALES",
                        label: "销量需求＋安全库存－库存－在途",
                      },
                      { value: "SAFETY", label: "独立安全库存－库存－在途" },
                    ]}
                  />
                </Form.Item>
                {field("safety", "安全库存")}
                {field("pack", "基本单位包装倍数")}
                {field("minimum", "最低采购量")}
                {field("shelfLifeDays", "保质期天数（未知留空）", false)}
                {field("reason", "设置依据")}
                <Button
                  htmlType="submit"
                  disabled={!can("planning.configure")}
                  loading={busy}
                >
                  保存策略
                </Button>
              </Form>
            ),
          },
          {
            key: "inbound",
            label: "预计到货依据",
            children: (
              <Form
                layout="vertical"
                onFinish={(v) =>
                  act(async () => {
                    await command(base + "/inbounds", {
                      ...v,
                      expectedVersion: Number(v.expectedVersion),
                    });
                  })
                }
              >
                <Typography.Paragraph>
                  数量从已审核订单未收部分或调拨在途读取；同一来源只扣减一次。未登记预计到货日期的在途不得视为已核实的零。
                </Typography.Paragraph>
                <Form.Item
                  name="sourceType"
                  label="来源类型"
                  rules={[{ required: true }]}
                >
                  <Select
                    options={[
                      { value: "ORDER_LINE", label: "采购订单行" },
                      { value: "TRANSFER", label: "调拨在途" },
                    ]}
                  />
                </Form.Item>
                {field("sourceId", "来源 ID")}
                {field("expectedDate", "预计到货日期 YYYY-MM-DD")}
                {field("attachmentId", "凭证 ID")}
                {field("expectedVersion", "当前版本（新增填 0）")}
                {field("reason", "依据")}
                <Button
                  htmlType="submit"
                  disabled={!can("planning.configure")}
                  loading={busy}
                >
                  保存到货依据
                </Button>
              </Form>
            ),
          },
          {
            key: "calculate",
            label: "计算采购建议",
            children: (
              <Form
                layout="vertical"
                onFinish={(v) =>
                  act(async () => {
                    const mappings = v.forecastId
                      ? [
                          {
                            forecastId: v.forecastId,
                            bomId: v.bomId,
                            portionsPerCount: v.portionsPerCount,
                            reason: v.reason,
                          },
                        ]
                      : [];
                    const row = await command<Row>(base + "/suggestions", {
                      dataMode: "SYNTHETIC",
                      warehouseId: v.warehouseId,
                      from: v.from,
                      to: v.to,
                      policyIds: v.policyIds,
                      mappings,
                    });
                    setSelected(row);
                    setAck(false);
                  })
                }
              >
                {field("warehouseId", "仓库 ID")}
                {field("from", "规划开始 YYYY-MM-DD")}
                {field("to", "规划结束 YYYY-MM-DD")}
                <Form.Item
                  name="policyIds"
                  label="本次物料策略"
                  rules={[{ required: true }]}
                >
                  <Select
                    mode="multiple"
                    options={options(
                      data.policies,
                      (r) => `${r.itemId} · ${r.input.model} · v${r.version}`,
                    )}
                  />
                </Form.Item>
                <Form.Item
                  name="forecastId"
                  label="预测来源（独立安全库存法可留空）"
                >
                  <Select
                    allowClear
                    options={options(
                      data.forecasts,
                      (r) => `${r.sourceKey} · ${r.channel}`,
                    )}
                  />
                </Form.Item>
                {field("bomId", "BOM ID", false)}
                {field("portionsPerCount", "每客／每单对应菜品份数", false)}
                {field("reason", "销量到菜品的转换依据", false)}
                <Typography.Paragraph>
                  堂食客流或外卖单量不能直接当作菜品销量，转换比例必须有明确依据。复杂的多菜品映射使用本地
                  API 契约。
                </Typography.Paragraph>
                <Button
                  htmlType="submit"
                  disabled={!can("planning.calculate")}
                  loading={busy}
                >
                  计算并保存来源快照
                </Button>
              </Form>
            ),
          },
        ]}
      />
      <Card title="采购建议与人工确认">
        <Table
          rowKey="id"
          dataSource={data.suggestions}
          pagination={{ pageSize: 5 }}
          columns={[
            {
              title: "规划期",
              render: (_, r) => `${r.snapshot.from} — ${r.snapshot.to}`,
            },
            { title: "状态", dataIndex: "status" },
            {
              title: "数据",
              render: (_, r) => (r.snapshot.incomplete ? "未完整" : "合成验证"),
            },
            {
              title: "操作",
              render: (_, r) => (
                <Button
                  onClick={() => {
                    setSelected(r);
                    setAck(false);
                    setReason("");
                  }}
                >
                  查看并核对
                </Button>
              ),
            },
          ]}
        />
        {selected && (
          <>
            <Typography.Paragraph>建议编号：{selected.id}</Typography.Paragraph>
            {selected.snapshot.warnings.map((w: string) => (
              <Alert key={w} type="warning" message={w} />
            ))}
            <Table
              rowKey="itemId"
              pagination={false}
              dataSource={selected.snapshot.lines}
              columns={[
                { title: "物料", dataIndex: "itemName" },
                { title: "模型", dataIndex: "model" },
                ...[
                  ["demand", "需求"],
                  ["safety", "安全库存"],
                  ["available", "可用"],
                  ["inbound", "在途"],
                  ["quantity", "建议采购"],
                ].map(([key, title]) => ({
                  title,
                  dataIndex: key,
                  render: (v: unknown) =>
                    v === null ? "未知／不适用" : String(v),
                })),
              ]}
            />
            <Collapse
              items={[
                {
                  key: "sources",
                  label: "核对计算来源快照",
                  children: (
                    <pre style={{ maxHeight: 300, overflow: "auto" }}>
                      {JSON.stringify(selected.snapshot, null, 2)}
                    </pre>
                  ),
                },
              ]}
            />
            <Input
              aria-label="人工确认理由"
              placeholder="人工确认理由"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <Checkbox checked={ack} onChange={(e) => setAck(e.target.checked)}>
              已核对来源、包装、保质期及警告；草稿税额与折扣初始为零，后续需复核
            </Checkbox>
            <Button
              type="primary"
              loading={busy}
              disabled={
                !can("planning.confirm") ||
                !can("purchase.edit") ||
                !can("procurement.manage") ||
                !ack ||
                !reason.trim() ||
                selected.status !== "DRAFT" ||
                selected.snapshot.incomplete
              }
              onClick={() =>
                act(async () => {
                  const row = await command<Row>(
                    base + `/suggestions/${selected.id}/confirm`,
                    {
                      expectedVersion: selected.version,
                      snapshotHash: selected.snapshotHash,
                      reason,
                      acknowledgeRisks: true,
                      overrides: [],
                    },
                  );
                  setSelected(row);
                })
              }
            >
              人工确认生成采购申请草稿
            </Button>
            {selected.confirmation && (
              <Alert
                type="success"
                message="已生成申请草稿，尚未审核或过账"
                description={JSON.stringify(selected.confirmation.drafts)}
              />
            )}
          </>
        )}
      </Card>
      {can("assistant.use") && (
        <Card title="本地规则助手（AI 接入前的权限验证入口）">
          <Form
            layout="vertical"
            onFinish={(v) =>
              act(async () => {
                const body = Object.fromEntries(
                  Object.entries(v).filter(([, value]) => value),
                );
                setAnswer(await command<Row>(base + "/assistant", body));
              })
            }
          >
            <Form.Item name="message" label="意图" rules={[{ required: true }]}>
              <Select
                options={["查看库存", "查看毛利", "生成采购草稿"].map(
                  (value) => ({ value, label: value }),
                )}
              />
            </Form.Item>
            {field("from", "毛利开始日期", false)}
            {field("to", "毛利结束日期", false)}
            <Form.Item name="suggestionId" label="草稿建议">
              <Select
                allowClear
                options={options(data.suggestions, (r) => r.id)}
              />
            </Form.Item>
            <Button htmlType="submit" loading={busy}>
              查询或准备草稿提示
            </Button>
          </Form>
          {answer && (
            <pre style={{ maxHeight: 300, overflow: "auto" }}>
              {JSON.stringify(answer, null, 2)}
            </pre>
          )}
        </Card>
      )}
    </Space>
  );
}
