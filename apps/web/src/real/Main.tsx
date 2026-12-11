import { Input, Select, Tag, Alert, Button } from "../ui";
import React, { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import {
  App,
  Card,
  ConfigProvider,
  Form,
  Modal,
  Space,
  Spin,
  Table,
  Typography,
  Upload,
  Switch,
} from "../ui/business";
import zhCN from "antd/locale/zh_CN";
import type {
  SessionView,
  Resource,
  VersionedRecord,
  Capability,
} from "../../../../packages/contracts";
import { command, list, login, logout, request, session } from "./http";
import { theme } from "../ui/theme";
import "../styles.css";
import "./real.css";
import { BusinessShell } from "./BusinessShell";
import { Purchases } from "./Purchases";
import { P3Workspace } from "./P3Workspace";
import { PosWorkspace } from "./PosWorkspace";
import { PlanningWorkspace } from "./PlanningWorkspace";
type Field = {
  name: string;
  label: string;
  required?: boolean;
  resource?: Resource;
  options?: string[];
  boolean?: boolean;
  placeholder?: string;
};
const definitions: Record<Resource, { label: string; fields: Field[] }> = {
  warehouses: {
    label: "仓库档案",
    fields: [
      { name: "code", label: "编码", required: true },
      { name: "name", label: "仓库名称", required: true },
      { name: "description", label: "说明" },
    ],
  },
  units: {
    label: "计量单位",
    fields: [
      { name: "code", label: "编码", required: true },
      { name: "name", label: "单位名称", required: true },
      { name: "symbol", label: "单位符号", required: true },
    ],
  },
  categories: {
    label: "物料分类",
    fields: [
      { name: "code", label: "编码", required: true },
      { name: "name", label: "分类名称", required: true },
      {
        name: "freightMethod",
        label: "运费分摊方式",
        options: ["amount", "quantity", "weight"],
        required: true,
      },
    ],
  },
  items: {
    label: "物品档案",
    fields: [
      { name: "code", label: "编码", required: true },
      { name: "name", label: "物品名称", required: true },
      {
        name: "categoryId",
        label: "分类",
        resource: "categories",
        required: true,
      },
      {
        name: "unitId",
        label: "库存基本单位",
        resource: "units",
        required: true,
      },
      { name: "description", label: "说明" },
    ],
  },
  conversions: {
    label: "物品单位换算",
    fields: [
      { name: "code", label: "编码", required: true },
      { name: "itemId", label: "物品", resource: "items", required: true },
      { name: "unitId", label: "采购单位", resource: "units", required: true },
      {
        name: "factor",
        label: "1采购单位对应的基本单位数量",
        required: true,
        placeholder: "例如一箱6瓶，填写6",
      },
    ],
  },
  suppliers: {
    label: "供应商档案",
    fields: [
      { name: "code", label: "编码", required: true },
      { name: "name", label: "供应商名称", required: true },
      { name: "contact", label: "联系人" },
      { name: "phone", label: "电话" },
      { name: "email", label: "邮箱" },
    ],
  },
  "supply-scopes": {
    label: "供应商供货范围",
    fields: [
      { name: "code", label: "编码", required: true },
      {
        name: "supplierId",
        label: "供应商",
        resource: "suppliers",
        required: true,
      },
      { name: "itemId", label: "供货物品", resource: "items", required: true },
    ],
  },
  agreements: {
    label: "采购协议价",
    fields: [
      {
        name: "supplierId",
        label: "供应商",
        resource: "suppliers",
        required: true,
      },
      { name: "itemId", label: "物品", resource: "items", required: true },
      { name: "unitId", label: "计价单位", resource: "units", required: true },
      {
        name: "validFrom",
        label: "生效日期",
        required: true,
        placeholder: "YYYY-MM-DD",
      },
      {
        name: "validTo",
        label: "结束日期（含当天）",
        required: true,
        placeholder: "YYYY-MM-DD",
      },
      {
        name: "priceBasisQuantity",
        label: "计价数量",
        required: true,
        placeholder: "3斤10元：填3",
      },
      {
        name: "priceBasisAmount",
        label: "未税计价金额",
        required: true,
        placeholder: "3斤10元：填10",
      },
      { name: "currency", label: "币种", required: true },
    ],
  },
  budgets: {
    label: "门店采购预算",
    fields: [
      {
        name: "month",
        label: "预算月份",
        required: true,
        placeholder: "YYYY-MM",
      },
      { name: "currency", label: "币种", required: true },
      { name: "amount", label: "预算金额", required: true },
      { name: "enabled", label: "启用预算控制", boolean: true },
    ],
  },
};
const labels: Record<string, string> = {
  amount: "按未税金额",
  quantity: "按数量",
  weight: "按重量",
};
function Login({ done }: { done: (s: SessionView) => void }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <div className="p1-login">
      <Card title="门店供应链 · 登录">
        <Typography.Paragraph type="secondary">
          使用已授权账号登录门店工作台
        </Typography.Paragraph>
        {error && <Alert type="error" message={error} />}
        <Form
          layout="vertical"
          onFinish={async (values: { email: string; password: string }) => {
            setBusy(true);
            setError("");
            try {
              done(await login(values.email, values.password));
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Form.Item
            name="email"
            label="账号邮箱"
            rules={[{ required: true, type: "email" }]}
          >
            <Input autoComplete="username" />
          </Form.Item>
          <Form.Item name="password" label="密码" rules={[{ required: true }]}>
            <Input.Password autoComplete="current-password" />
          </Form.Item>
          <Button type="primary" block htmlType="submit" loading={busy}>
            登录
          </Button>
        </Form>
      </Card>
    </div>
  );
}
function Records({
  store,
  kind,
  caps,
  currency,
}: {
  store: string;
  kind: Resource;
  caps: Capability[];
  currency: string;
}) {
  const [rows, setRows] = useState<VersionedRecord[]>([]),
    [refs, setRefs] = useState<Record<string, VersionedRecord[]>>({}),
    [busy, setBusy] = useState(false),
    [editing, setEditing] = useState<VersionedRecord | null | undefined>(),
    [error, setError] = useState(""),
    [revision, setRevision] = useState(0),
    [saving, setSaving] = useState(false);
  const [form] = Form.useForm();
  const def = definitions[kind];
  const manage = caps.includes(
    kind === "budgets" ? "budget.manage" : "masterdata.manage",
  );
  useEffect(() => {
    let active = true;
    setRows([]);
    setError("");
    setBusy(true);
    setEditing(undefined);
    (async () => {
      const dependencies = [
        ...new Set(def.fields.flatMap((f) => (f.resource ? [f.resource] : []))),
      ];
      const values = await Promise.all([
        list(store, kind),
        ...dependencies.map((r) => list(store, r)),
      ]);
      if (active) {
        setRows(values[0]);
        setRefs(
          Object.fromEntries(dependencies.map((r, i) => [r, values[i + 1]])),
        );
      }
    })()
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [store, kind, revision, def]);
  const open = (row: VersionedRecord | null) => {
    setError("");
    form.resetFields();
    form.setFieldsValue({
      active: true,
      enabled: true,
      currency,
      freightMethod: "amount",
      ...row,
      validFrom:
        typeof row?.validFrom === "string"
          ? row.validFrom.slice(0, 10)
          : undefined,
      validTo:
        typeof row?.validTo === "string" ? row.validTo.slice(0, 10) : undefined,
    });
    setEditing(row);
  };
  const display = (f: Field, v: unknown) => {
    if (f.boolean) return v ? "启用" : "停用";
    if (f.resource)
      return (
        (refs[f.resource]?.find((x) => x.id === v)?.name as string) ||
        String(v ?? "")
      );
    if (f.options) return labels[String(v)] || String(v);
    if (f.name.startsWith("valid") && typeof v === "string")
      return v.slice(0, 10);
    return String(v ?? "—");
  };
  const columns = def.fields
    .filter(
      (f) => !["description", "contact", "phone", "email"].includes(f.name),
    )
    .map((f) => ({
      title: f.label,
      dataIndex: f.name,
      key: f.name,
      render: (v: unknown) => display(f, v),
    }));
  return (
    <>
      <div className="p1-title">
        <Typography.Title level={3}>{def.label}</Typography.Title>
        <Space>
          <Button onClick={() => setRevision((x) => x + 1)}>刷新</Button>
          {manage && (
            <Button type="primary" onClick={() => open(null)}>
              新增
            </Button>
          )}
        </Space>
      </div>
      {error && <Alert type="error" showIcon message={error} />}
      {(kind === "agreements" || kind === "budgets") && (
        <Alert
          type="info"
          showIcon
          message={
            kind === "budgets"
              ? "目前仅维护门店月度预算；采购占用与使用将随采购流程开放。"
              : "请先维护供货范围与采购单位换算；协议有效期不得重叠。"
          }
        />
      )}
      <Card>
        <Table
          rowKey="id"
          dataSource={rows}
          loading={busy}
          scroll={{ x: "max-content" }}
          columns={[
            ...columns,
            { title: "版本", dataIndex: "version" },
            ...(kind === "budgets"
              ? []
              : [
                  {
                    title: "状态",
                    dataIndex: "active",
                    render: (v: boolean) => (
                      <Tag color={v ? "green" : undefined}>
                        {v ? "启用" : "停用"}
                      </Tag>
                    ),
                  },
                ]),
            ...(manage
              ? [
                  {
                    title: "操作",
                    key: "action",
                    render: (_: unknown, row: VersionedRecord) => (
                      <Button type="link" onClick={() => open(row)}>
                        编辑
                      </Button>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </Card>
      <Modal
        title={(editing ? "编辑" : "新增") + def.label}
        open={editing !== undefined}
        onCancel={() => setEditing(undefined)}
        onOk={() => form.submit()}
        confirmLoading={saving}
        destroyOnClose
      >
        {error && <Alert type="error" message={error} />}
        <Form
          form={form}
          layout="vertical"
          onFinish={async (values) => {
            setSaving(true);
            setError("");
            const data: Record<string, unknown> = {};
            for (const field of def.fields) {
              if (values[field.name] !== undefined)
                data[field.name] = values[field.name];
            }
            if (kind !== "budgets") data.active = values.active;
            try {
              await command(
                "/stores/" +
                  store +
                  "/master/" +
                  kind +
                  (editing ? "/" + editing.id : ""),
                editing ? { expectedVersion: editing.version, data } : data,
                editing ? "PATCH" : "POST",
              );
              setEditing(undefined);
              setRevision((x) => x + 1);
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setSaving(false);
            }
          }}
        >
          {def.fields.map((f) => (
            <Form.Item
              key={f.name}
              name={f.name}
              label={f.label}
              valuePropName={f.boolean ? "checked" : "value"}
              rules={
                f.required
                  ? [{ required: true, message: "请填写" + f.label }]
                  : []
              }
            >
              {f.boolean ? (
                <Switch />
              ) : f.resource ? (
                <Select
                  showSearch
                  optionFilterProp="label"
                  options={(refs[f.resource] || [])
                    .filter((x) => x.active !== false)
                    .map((x) => ({
                      value: x.id,
                      label: String(x.name || x.code),
                    }))}
                />
              ) : f.options ? (
                <Select
                  options={f.options.map((x) => ({
                    value: x,
                    label: labels[x] || x,
                  }))}
                />
              ) : (
                <Input
                  placeholder={f.placeholder}
                  disabled={
                    f.name === "currency" ||
                    (!!editing && kind === "budgets" && f.name === "month")
                  }
                />
              )}
            </Form.Item>
          ))}
          {kind !== "budgets" && (
            <Form.Item name="active" label="启用" valuePropName="checked">
              <Switch />
            </Form.Item>
          )}
        </Form>
      </Modal>
    </>
  );
}
function Audit({ store }: { store: string }) {
  const [data, setData] = useState<VersionedRecord[]>([]),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    request<{ items: VersionedRecord[] }>("/stores/" + store + "/audit")
      .then((r) => {
        if (active) setData(r.items);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [store]);
  return (
    <Card title="变更记录">
      {error && <Alert type="error" message={error} />}
      <Table
        rowKey="id"
        dataSource={data}
        columns={[
          { title: "时间", dataIndex: "createdAt" },
          { title: "操作", dataIndex: "action" },
          { title: "操作人", dataIndex: "actorId" },
          { title: "记录", dataIndex: "entityId" },
        ]}
        expandable={{
          expandedRowRender: (r) => (
            <pre>
              {JSON.stringify({ before: r.before, after: r.after }, null, 2)}
            </pre>
          ),
        }}
      />
    </Card>
  );
}
function Files({ store, caps }: { store: string; caps: Capability[] }) {
  const [rows, setRows] = useState<VersionedRecord[]>([]),
    [error, setError] = useState(""),
    [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setRows([]);
    if (caps.includes("attachments.view"))
      request<{ items: VersionedRecord[] }>("/stores/" + store + "/attachments")
        .then((r) => {
          if (active) setRows(r.items);
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    return () => {
      active = false;
    };
  }, [store, caps, revision]);
  return (
    <Card title="门店凭证">
      {error && <Alert type="error" message={error} />}
      <Typography.Paragraph type="secondary">
        支持 PDF、PNG、JPEG；当前单文件上限5MB。
      </Typography.Paragraph>
      {caps.includes("attachments.upload") && (
        <Upload
          accept=".pdf,.png,.jpg,.jpeg"
          showUploadList={false}
          beforeUpload={async (file) => {
            const body = new FormData();
            body.append("file", file);
            try {
              await request("/stores/" + store + "/attachments", {
                method: "POST",
                body,
              });
              setRevision((x) => x + 1);
              setError("");
            } catch (e) {
              setError((e as Error).message);
            }
            return false;
          }}
        >
          <Button type="primary">上传凭证</Button>
        </Upload>
      )}
      <Table
        rowKey="id"
        dataSource={rows}
        columns={[
          { title: "文件名", dataIndex: "originalName" },
          { title: "大小", dataIndex: "size" },
          { title: "上传时间", dataIndex: "createdAt" },
          {
            title: "操作",
            render: (_: unknown, r: VersionedRecord) => (
              <a href={"/api/v1/stores/" + store + "/attachments/" + r.id}>
                下载
              </a>
            ),
          },
        ]}
      />
    </Card>
  );
}
const capLabels: Record<Capability, string> = {
  "masterdata.view": "查看基础资料",
  "masterdata.manage": "维护基础资料",
  "prices.view": "查看协议价格",
  "budget.view": "查看预算",
  "budget.manage": "维护预算",
  "attachments.upload": "上传凭证",
  "attachments.view": "查看凭证",
  "audit.view": "查看审计",
  "security.manage": "管理权限",
  "purchase.view": "查看采购与来源结算",
  "purchase.edit": "录入采购与关联发票",
  "purchase.approve": "审核采购、退货及撤销",
  "purchase.backdate": "补录历史业务日期",
  "purchase.configure": "配置采购金额口径",
  "payments.record": "登记付款、退款及冲销",
  "procurement.manage": "采购申请、订单与分批收货",
  "inventory.view": "查看库存与调拨",
  "inventory.edit": "录入库存业务",
  "inventory.approve": "审核库存、调拨与差异",
  "inventory.backdate": "补录历史库存业务",
  "pos.view": "POS销售与成本查看",
  "pos.configure": "POS连接与成本卡配置",
  "pos.sync": "POS事实接收与异常处理",
  "pos.process": "POS扣料与失败补扣",
  "pos.return": "POS实际物料退库",
  "planning.view": "预测与采购建议查看",
  "planning.configure": "规划策略与到货依据维护",
  "planning.calculate": "运行本地预测及建议",
  "planning.confirm": "人工确认建议为申请草稿",
  "assistant.use": "受控助手草稿与查数",
};
function Security({ store }: { store: string }) {
  const [data, setData] = useState<{
      roles: VersionedRecord[];
      users: VersionedRecord[];
      grants: VersionedRecord[];
    }>({ roles: [], users: [], grants: [] }),
    [revision, setRevision] = useState(0),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    request<typeof data>("/stores/" + store + "/security")
      .then((r) => {
        if (active) setData(r);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [store, revision]);
  const save = async (kind: string, values: unknown) => {
    setBusy(true);
    try {
      await command("/stores/" + store + "/security/" + kind, values);
      setRevision((x) => x + 1);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Typography.Title level={3}>角色与门店授权</Typography.Title>
      {error && <Alert type="error" message={error} />}
      <div className="p1-grid">
        <Card title="新增门店">
          <Form
            layout="vertical"
            initialValues={{ currency: "USD", timeZone: "America/New_York" }}
            onFinish={async (v) => {
              await save("stores", v);
            }}
          >
            <Form.Item
              name="name"
              label="门店名称"
              rules={[{ required: true }]}
            >
              <Input />
            </Form.Item>
            <Form.Item
              name="currency"
              label="币种"
              rules={[{ required: true }]}
            >
              <Input />
            </Form.Item>
            <Form.Item
              name="timeZone"
              label="IANA时区"
              rules={[{ required: true }]}
            >
              <Input />
            </Form.Item>
            <Button htmlType="submit" loading={busy}>
              创建门店
            </Button>
            <Typography.Paragraph type="secondary">
              创建后刷新页面切换门店；创建人继承当前门店角色，其他人员另行授权。
            </Typography.Paragraph>
          </Form>
        </Card>
        <Card title="新建自定义角色">
          <Form layout="vertical" onFinish={(v) => save("roles", v)}>
            <Form.Item
              name="name"
              label="角色名称"
              rules={[{ required: true }]}
            >
              <Input />
            </Form.Item>
            <Form.Item
              name="capabilities"
              label="操作权限"
              rules={[{ required: true }]}
            >
              <Select
                mode="multiple"
                options={Object.entries(capLabels).map(([value, label]) => ({
                  value,
                  label,
                }))}
              />
            </Form.Item>
            <Button htmlType="submit" loading={busy}>
              保存角色
            </Button>
          </Form>
        </Card>
        <Card title="新建账号">
          <Form layout="vertical" onFinish={(v) => save("users", v)}>
            <Form.Item name="name" label="姓名" rules={[{ required: true }]}>
              <Input />
            </Form.Item>
            <Form.Item
              name="email"
              label="邮箱"
              rules={[{ required: true, type: "email" }]}
            >
              <Input />
            </Form.Item>
            <Form.Item
              name="password"
              label="初始密码（至少12位）"
              rules={[{ required: true, min: 12 }]}
            >
              <Input.Password autoComplete="new-password" />
            </Form.Item>
            <Button htmlType="submit" loading={busy}>
              创建账号
            </Button>
          </Form>
        </Card>
        <Card title="授权当前门店">
          <Form layout="vertical" onFinish={(v) => save("grants", v)}>
            <Form.Item name="userId" label="账号" rules={[{ required: true }]}>
              <Select
                options={data.users.map((x) => ({
                  value: x.id,
                  label: String(x.name) + " · " + x.email,
                }))}
              />
            </Form.Item>
            <Form.Item name="roleId" label="角色" rules={[{ required: true }]}>
              <Select
                options={data.roles.map((x) => ({
                  value: x.id,
                  label: String(x.name),
                }))}
              />
            </Form.Item>
            <Form.Item
              name="remove"
              label="移除此项授权"
              valuePropName="checked"
            >
              <Switch />
            </Form.Item>
            <Button htmlType="submit" loading={busy}>
              保存授权
            </Button>
          </Form>
        </Card>
      </div>
      <Card title="当前门店授权">
        <Table
          rowKey="id"
          dataSource={data.grants}
          columns={[
            {
              title: "账号",
              dataIndex: "userId",
              render: (v) =>
                String(data.users.find((x) => x.id === v)?.email || v),
            },
            {
              title: "角色",
              dataIndex: "roleId",
              render: (v) =>
                String(data.roles.find((x) => x.id === v)?.name || v),
            },
          ]}
        />
      </Card>
    </>
  );
}
function PasswordChange({ done }: { done: () => void }) {
  const [open, setOpen] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [form] = Form.useForm();
  return (
    <>
      <Button
        onClick={() => {
          setError("");
          form.resetFields();
          setOpen(true);
        }}
      >
        修改密码
      </Button>
      <Modal
        title="修改密码后需重新登录"
        open={open}
        onCancel={() => setOpen(false)}
        onOk={() => form.submit()}
        confirmLoading={busy}
      >
        {error && <Alert type="error" message={error} />}
        <Form
          form={form}
          layout="vertical"
          onFinish={async (v) => {
            setBusy(true);
            try {
              await command("/session/password", v);
              setOpen(false);
              done();
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Form.Item
            name="currentPassword"
            label="当前密码"
            rules={[{ required: true }]}
          >
            <Input.Password autoComplete="current-password" />
          </Form.Item>
          <Form.Item
            name="newPassword"
            label="新密码（至少12位）"
            rules={[{ required: true, min: 12 }]}
          >
            <Input.Password autoComplete="new-password" />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}
function Workspace() {
  const [current, setCurrent] = useState<SessionView | null>(),
    [storeId, setStoreId] = useState(""),
    [section, setSection] = useState("warehouses"),
    [fatal, setFatal] = useState("");
  useEffect(() => {
    session()
      .then(setCurrent)
      .catch((e) => {
        setCurrent(null);
        if (e.code !== "UNAUTHORIZED") setFatal(e.message);
      });
    const expired = () => setCurrent(null);
    window.addEventListener("scm-session-expired", expired);
    return () => window.removeEventListener("scm-session-expired", expired);
  }, []);
  useEffect(() => {
    if (current && !current.stores.some((s) => s.id === storeId))
      setStoreId(current.stores[0]?.id || "");
  }, [current, storeId]);
  if (current === undefined)
    return (
      <div className="p1-login">
        <Spin />
      </div>
    );
  if (!current)
    return (
      <>
        {fatal && <Alert type="error" message={fatal} />}
        <Login
          done={(s) => {
            setFatal("");
            setCurrent(s);
          }}
        />
      </>
    );
  const store = current.stores.find((s) => s.id === storeId);
  const caps = store?.capabilities || [];
  const resources = (Object.keys(definitions) as Resource[]).filter((k) =>
    k === "budgets"
      ? caps.includes("budget.view")
      : caps.includes("masterdata.view") &&
        (k !== "agreements" || caps.includes("prices.view")),
  );
  const items = [
    ...(caps.includes("planning.view") && caps.includes("prices.view")
      ? [{ key: "planning", label: "预测与采购建议（本地）" }]
      : []),
    ...(caps.includes("pos.view") && caps.includes("prices.view")
      ? [{ key: "pos", label: "POS销售与成本毛利" }]
      : []),
    ...(caps.includes("procurement.manage") &&
    caps.includes("purchase.view") &&
    caps.includes("prices.view")
      ? [{ key: "procurement", label: "采购申请与订单" }]
      : []),
    ...(caps.includes("inventory.view") && caps.includes("prices.view")
      ? [{ key: "inventory", label: "库存与调拨" }]
      : []),
    ...(caps.includes("purchase.view") && caps.includes("prices.view")
      ? [{ key: "purchases", label: "采购入库与结算" }]
      : []),
    ...resources.map((key) => ({ key, label: definitions[key].label })),
    ...(caps.includes("attachments.view") || caps.includes("attachments.upload")
      ? [{ key: "files", label: "门店凭证" }]
      : []),
    ...(caps.includes("audit.view") &&
    caps.includes("prices.view") &&
    caps.includes("budget.view")
      ? [{ key: "audit", label: "变更记录" }]
      : []),
    ...(caps.includes("security.manage")
      ? [{ key: "security", label: "角色与授权" }]
      : []),
  ];
  const active = items.some((x) => x.key === section) ? section : items[0]?.key;
  return (
    <BusinessShell
      items={items}
      active={active}
      onSelect={setSection}
      storeName={store?.name || "门店供应链"}
      storePicker={
        <Select
          aria-label="当前门店"
          value={storeId || undefined}
          style={{ width: "100%" }}
          options={current.stores.map((s) => ({
            value: s.id,
            label: s.name,
          }))}
          onChange={(v) => {
            setStoreId(v);
            setSection("warehouses");
          }}
        />
      }
      account={
        <>
          <span className="business-tenant" title={current.tenant.name}>
            {current.tenant.name}
          </span>{" "}
          <span>{current.user.name}</span>
          <PasswordChange done={() => setCurrent(null)} />
          <Button
            onClick={async () => {
              try {
                await logout();
                setCurrent(null);
              } catch (e) {
                setFatal((e as Error).message);
              }
            }}
          >
            退出登录
          </Button>
        </>
      }
    >
      {fatal && <Alert type="error" message={fatal} />}
      {!store ? (
        <Card>当前账号尚未获门店授权，请联系管理员。</Card>
      ) : !active ? (
        <Card>暂无可访问功能。</Card>
      ) : active === "planning" ? (
        <PlanningWorkspace key={store.id} store={store} />
      ) : active === "pos" ? (
        <PosWorkspace key={store.id} store={store} />
      ) : active === "procurement" || active === "inventory" ? (
        <P3Workspace
          key={store.id + active}
          store={store}
          caps={caps}
          stores={current.stores}
          section={active}
        />
      ) : active === "purchases" ? (
        <Purchases
          key={store.id}
          store={store.id}
          caps={caps}
          timeZone={store.timeZone}
        />
      ) : active === "security" ? (
        <Security key={store.id} store={store.id} />
      ) : active === "files" ? (
        <Files key={store.id} store={store.id} caps={caps} />
      ) : active === "audit" ? (
        <Audit key={store.id} store={store.id} />
      ) : (
        <Records
          key={store.id + active}
          store={store.id}
          kind={active as Resource}
          caps={caps}
          currency={store.currency}
        />
      )}
    </BusinessShell>
  );
}
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ConfigProvider locale={zhCN} theme={theme}>
      <App>
        <Workspace />
      </App>
    </ConfigProvider>
  </React.StrictMode>,
);
