import { AgentAssistant } from "../features/AgentAssistant";
import { DigestNotice } from "../features/DigestNotice";
import { useEffect, useRef, useState } from "react";
import { Outlet, NavLink, useLocation } from "react-router-dom";
import {
  AppstoreOutlined,
  FileTextOutlined,
  WalletOutlined,
  ApiOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  TranslationOutlined,
  ExperimentOutlined,
  ShopOutlined,
  LeftOutlined,
  RightOutlined,
} from "@ant-design/icons";
import zhCN from "antd/locale/zh_CN";
import enUS from "antd/locale/en_US";
import {
  Button,
  Modal,
  Alert,
  ConfigProvider,
  FeedbackProvider,
  Drawer,
  Tag,
  Tooltip,
} from "../ui";
import { theme } from "../ui/theme";
import { useApi, useLocale, useRevision } from "./context";
export function Shell() {
  const { locale, setLocale, t } = useLocale();
  const api = useApi();
  useRevision();
  const location = useLocation();
  const workspaceRef = useRef<HTMLElement>(null);
  useEffect(() => {
    workspaceRef.current?.scrollTo({ top: 0 });
  }, [location.pathname]);
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [controls, setControls] = useState(false);
  const [reset, setReset] = useState(false);
  const [notice, setNotice] = useState("");
  // Returning to the root menu is local to this location. Navigation always restores the destination's submenu.
  const [rootAtLocation, setRootAtLocation] = useState<string | null>(null);
  const purchase =
    location.pathname.startsWith("/invoices") || location.pathname === "/costs";
  const showPurchase = purchase && rootAtLocation !== location.key;
  const openControls = () => {
    setMobile(false);
    setControls(true);
    setNotice("");
  };
  const nav = (
    <div className="nav-inner">
      <div className="store-brand">
        <div className="store-icon">
          <ShopOutlined />
        </div>
        <span className="store-name" title="Maple & Main">
          Maple & Main
        </span>
        <Button
          type="text"
          className="collapse"
          aria-label={t("切换侧栏", "Toggle sidebar")}
          icon={<MenuFoldOutlined />}
          onClick={() => {
            setCollapsed(true);
            setMobile(false);
          }}
        />
      </div>
      <nav
        className={showPurchase ? "secondary-nav" : "primary-nav"}
        aria-label={t("主导航", "Main navigation")}
        onClick={(event) => {
          if ((event.target as HTMLElement).closest("a")) setMobile(false);
        }}
      >
        {showPurchase ? (
          <>
            <Button
              type="text"
              className="nav-back"
              icon={<LeftOutlined />}
              aria-label={t(
                "返回主导航，当前目录：发票与采购",
                "Back to main navigation: Invoices & purchases",
              )}
              onClick={() => setRootAtLocation(location.key)}
            >
              {t("发票与采购", "Invoices & purchases")}
            </Button>
            <NavLink to="/invoices">{t("发票列表", "Invoices")}</NavLink>
            <NavLink to="/costs">{t("成本分析", "Purchase analysis")}</NavLink>
          </>
        ) : (
          <>
            <NavLink
              to="/dashboard"
              end
              onClick={() => setRootAtLocation(null)}
            >
              <AppstoreOutlined />
              {t("经营概览", "Business overview")}
            </NavLink>
            <NavLink
              to="/invoices"
              className={purchase ? "active" : undefined}
              onClick={() => setRootAtLocation(null)}
            >
              <FileTextOutlined />
              {t("发票与采购", "Invoices & purchases")}
              <RightOutlined className="nav-arrow" />
            </NavLink>
            <NavLink to="/transactions">
              <WalletOutlined />
              {t("资金流水", "Transactions")}
            </NavLink>
            <NavLink to="/connections">
              <ApiOutlined />
              {t("数据连接", "Connections")}
            </NavLink>
            <NavLink to="/digests">
              <FileTextOutlined />
              {t("每日摘要", "Daily digest")}
            </NavLink>
          </>
        )}
      </nav>
      <div className="nav-bottom">
        <div className="sidebar-utilities">
          <Tooltip
            title={locale === "zh-CN" ? "Switch to English" : "切换为中文"}
            iconPosition={null}
          >
            <Button
              type="text"
              aria-label={locale === "zh-CN" ? "English" : "简体中文"}
              icon={<TranslationOutlined />}
              onClick={() => setLocale(locale === "zh-CN" ? "en-US" : "zh-CN")}
            />
          </Tooltip>
          <Tooltip title={t("演示控制", "Demo controls")} iconPosition={null}>
            <Button
              type="text"
              aria-label={t("演示控制", "Demo controls")}
              icon={<ExperimentOutlined />}
              onClick={openControls}
            />
          </Tooltip>
        </div>
        <div className="product-brand">
          — PrimeBites · <span>{t("演示数据", "Demo data")}</span> —
        </div>
      </div>
    </div>
  );
  return (
    <ConfigProvider theme={theme} locale={locale === "zh-CN" ? zhCN : enUS}>
      <FeedbackProvider>
        <div className={"app-shell " + (collapsed ? "is-collapsed" : "")}>
          <aside className="sidebar">
            {collapsed ? (
              <div className="collapsed-nav">
                <Button
                  type="text"
                  aria-label={t("展开侧栏", "Expand sidebar")}
                  icon={<MenuUnfoldOutlined />}
                  onClick={() => setCollapsed(false)}
                />
                <Button
                  type="text"
                  aria-label={t("演示控制", "Demo controls")}
                  icon={<ExperimentOutlined />}
                  onClick={openControls}
                />
              </div>
            ) : (
              nav
            )}
          </aside>
          <main className="workspace" ref={workspaceRef}>
            <div className="mobile-top">
              <Button
                type="text"
                aria-label={t("打开导航", "Open navigation")}
                icon={<MenuUnfoldOutlined />}
                onClick={() => setMobile(true)}
              />
              <strong>Maple & Main</strong>
              <span>{t("演示数据", "Demo data")}</span>
            </div>
            {api.persistence() !== "saved" && (
              <Alert
                showIcon
                type="warning"
                message={
                  api.persistence() === "invalid"
                    ? t(
                        "本地数据版本不兼容或损坏，请从演示控制重置后继续。",
                        "Stored data is invalid. Reset using Demo controls to continue.",
                      )
                    : t(
                        "当前为会话模式，刷新可能丢失修改。",
                        "Session mode: edits may be lost on refresh.",
                      )
                }
              />
            )}
            <DigestNotice />
            <Outlet />
          </main>
          <Drawer
            placement="left"
            width={280}
            open={mobile}
            onClose={() => setMobile(false)}
            styles={{ body: { padding: 12, background: "#f0f1f2" } }}
          >
            {nav}
          </Drawer>
        </div>
        <Modal
          open={controls}
          title={t("演示控制", "Demo controls")}
          onClose={() => setControls(false)}
          showConfirm={false}
          width={640}
        >
          <p>
            {t(
              "全部为合成数据，不连接 POS、银行或 OCR 服务。",
              "All data is synthetic. No POS, bank or OCR connection.",
            )}
          </p>
          <p className="muted">
            Alex · Owner · {t("仅本地运行", "Local only")}
            <br />
            2026-12-01 · USD · America/New_York
          </p>
          <Tag color="blue">
            {t("本地 Mock · 业务联动演示", "Local Mock · Connected workflows")}
          </Tag>
          <div className="control-actions">
            <Button
              onClick={() => {
                api.failNextSave();
                setNotice(
                  t(
                    "下一次发票、流水保存或摘要生成将模拟失败，之后可正常重试。",
                    "The next invoice, transaction save or digest generation will fail once, then allow retry.",
                  ),
                );
              }}
            >
              {t("下次保存失败", "Fail next save")}
            </Button>
            <Button
              onClick={() => {
                api.setSyncOutcome("FAILED");
                setNotice(
                  t(
                    "下一次POS同步将失败，之后自动恢复成功。",
                    "The next POS sync will fail, then reset to success.",
                  ),
                );
              }}
            >
              {t("下次同步失败", "Fail next sync")}
            </Button>
            <Button
              onClick={() => {
                api.setSyncOutcome("PARTIAL");
                setNotice(
                  t(
                    "下一次POS同步将模拟部分成功，之后自动恢复成功。",
                    "The next POS sync will partially succeed, then reset to success.",
                  ),
                );
              }}
            >
              {t("下次同步部分成功", "Partial next sync")}
            </Button>
            <Button danger onClick={() => setReset(true)}>
              {t("重置演示数据", "Reset demo data")}
            </Button>
          </div>
          {notice && <Alert type="info" message={notice} />}
          <p className="muted">
            {t(
              "单标签页演示。语言偏好在重置后保留。",
              "Single-tab demo. Reset keeps your language preference.",
            )}
          </p>
        </Modal>
        <Modal
          open={reset}
          title={t("重置演示数据？", "Reset demo data?")}
          onClose={() => setReset(false)}
          confirmText={t("恢复标准样本", "Restore sample data")}
          onConfirm={() => {
            void api.reset().then(() => {
              setReset(false);
              setControls(false);
            });
          }}
          width={520}
        >
          <p>
            {t(
              "这会清除本地演示修改、上传样例和审核历史，恢复初始数据。",
              "This clears local edits, uploaded samples and review history, restoring the initial dataset.",
            )}
          </p>
        </Modal>
        <AgentAssistant />
      </FeedbackProvider>
    </ConfigProvider>
  );
}
