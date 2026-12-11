import { useState, type ReactNode } from "react";
import {
  AppstoreOutlined,
  FileTextOutlined,
  ShopOutlined,
  DatabaseOutlined,
  SettingOutlined,
  LeftOutlined,
  RightOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
} from "@ant-design/icons";
import { Button, Drawer } from "../ui";

type Item = { key: string; label: string };
const groups = [
  {
    label: "经营与预测",
    icon: <AppstoreOutlined />,
    keys: ["planning", "pos"],
  },
  {
    label: "采购管理",
    icon: <FileTextOutlined />,
    keys: ["procurement", "purchases"],
  },
  { label: "库存管理", icon: <ShopOutlined />, keys: ["inventory"] },
  { label: "基础资料", icon: <DatabaseOutlined />, keys: [] as string[] },
  {
    label: "设置与记录",
    icon: <SettingOutlined />,
    keys: ["files", "audit", "security"],
  },
];
const groupedKeys = groups.flatMap((g) => g.keys);

export function BusinessShell({
  items,
  active,
  onSelect,
  storeName,
  storePicker,
  account,
  children,
}: {
  items: Item[];
  active?: string;
  onSelect: (key: string) => void;
  storeName: string;
  storePicker: ReactNode;
  account: ReactNode;
  children: ReactNode;
}) {
  const [group, setGroup] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  const available = groups
    .map((g) => ({
      ...g,
      items: items.filter((i) =>
        g.keys.length ? g.keys.includes(i.key) : !groupedKeys.includes(i.key),
      ),
    }))
    .filter((g) => g.items.length);
  const current = available.find((g) => g.label === group);
  const choose = (key: string) => {
    onSelect(key);
    setMobile(false);
    window.scrollTo({ top: 0 });
  };
  const nav = (
    <div className="nav-inner">
      <div className="store-brand">
        <div className="store-icon">
          <ShopOutlined />
        </div>
        <span className="store-name" title={storeName}>
          {storeName}
        </span>
        <Button
          type="text"
          className="collapse"
          aria-label="收起导航"
          icon={<MenuFoldOutlined />}
          onClick={() => {
            setCollapsed(true);
            setMobile(false);
          }}
        />
      </div>
      <div className="business-store-picker">{storePicker}</div>
      <nav
        aria-label="主导航"
        className={current ? "secondary-nav" : "primary-nav"}
      >
        {current ? (
          <>
            <Button
              type="text"
              className="nav-back"
              icon={<LeftOutlined />}
              onClick={() => setGroup(null)}
            >
              {current.label}
            </Button>
            {current.items.map((i) => (
              <Button
                key={i.key}
                type="text"
                className={
                  "business-nav-item " + (active === i.key ? "active" : "")
                }
                aria-current={active === i.key ? "page" : undefined}
                onClick={() => choose(i.key)}
              >
                {i.label}
              </Button>
            ))}
          </>
        ) : (
          available.map((g) => (
            <Button
              key={g.label}
              type="text"
              className={
                "business-nav-item " +
                (g.items.some((i) => i.key === active) ? "active" : "")
              }
              icon={g.icon}
              onClick={() => {
                setGroup(g.label);
                if (g.items.length === 1) choose(g.items[0].key);
              }}
            >
              {g.label}
              <RightOutlined className="nav-arrow" />
            </Button>
          ))
        )}
      </nav>
      <div className="nav-bottom business-account">
        {account}
        <div className="product-brand">— PrimeBites · 本地工作台 —</div>
      </div>
    </div>
  );
  return (
    <div
      className={
        "app-shell business-shell " + (collapsed ? "is-collapsed" : "")
      }
    >
      <aside className="sidebar">
        {collapsed ? (
          <Button
            type="text"
            aria-label="展开导航"
            icon={<MenuUnfoldOutlined />}
            onClick={() => setCollapsed(false)}
          />
        ) : (
          nav
        )}
      </aside>
      <main className="workspace">
        <div className="mobile-top">
          <Button
            type="text"
            aria-label="打开导航"
            icon={<MenuUnfoldOutlined />}
            onClick={() => setMobile(true)}
          />
          <strong>{storeName}</strong>
        </div>
        <div className="p1-content">{children}</div>
      </main>
      <Drawer
        title="门店导航"
        placement="left"
        width={280}
        open={mobile}
        onClose={() => setMobile(false)}
        styles={{ body: { padding: 12, background: "#f0f1f2" } }}
      >
        {nav}
      </Drawer>
    </div>
  );
}
