import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  RobotOutlined,
  CloseOutlined,
  DeleteOutlined,
  ArrowRightOutlined,
} from "@ant-design/icons";
import { Bubble, Sender } from "@ant-design/x";
import type { SenderRef } from "@ant-design/x/es/sender";
import { Button } from "../ui";
import { errorText, useApi, useLocale } from "../app/context";
import { DemoAgentTransport, type AgentReply } from "../api/agent";
import "./AgentAssistant.css";

type Message = AgentReply & {
  id: string;
  role: "user" | "assistant";
  state?: "pending" | "done" | "cancelled" | "failed";
};

export function AgentAssistant() {
  const api = useApi();
  const { t, locale, setLocale } = useLocale();
  const location = useLocation();
  const agent = useMemo(() => new DemoAgentTransport(api), [api]);
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const lock = useRef(false);
  const end = useRef<HTMLDivElement>(null);
  const sender = useRef<SenderRef>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const pending = messages.some((m) => m.state === "pending");
  const disabled = busy || pending;
  const add = (reply: AgentReply, role: Message["role"] = "assistant") => {
    setMessages((current) => [
      ...current,
      {
        ...reply,
        role,
        id: crypto.randomUUID(),
        state: reply.proposal ? "pending" : undefined,
      },
    ]);
  };
  const close = () => {
    setOpen(false);
    launcher.current?.focus();
  };

  useEffect(() => {
    if (open) sender.current?.focus();
  }, [open]);
  useEffect(() => {
    if (open) end.current?.scrollIntoView({ block: "nearest" });
  }, [messages, busy, open]);

  async function send(value: string) {
    if (!value.trim() || lock.current || pending) return;
    lock.current = true;
    setBusy(true);
    setInput("");
    add({ text: value.trim() }, "user");
    try {
      add(
        await agent.send(value, {
          pathname: location.pathname,
          search: location.search,
          locale,
        }),
      );
    } catch (error) {
      add({ text: errorText(error, locale) });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function confirm(message: Message) {
    if (!message.proposal || message.state !== "pending" || lock.current)
      return;
    lock.current = true;
    setBusy(true);
    try {
      const result = await message.proposal.execute();
      if (result.locale) setLocale(result.locale);
      setMessages((current) =>
        current.map((m) => (m.id === message.id ? { ...m, state: "done" } : m)),
      );
      add(result);
    } catch (error) {
      setMessages((current) =>
        current.map((m) =>
          m.id === message.id ? { ...m, state: "failed" } : m,
        ),
      );
      add({
        text:
          errorText(error, locale) +
          t(
            " 请检查当前数据后重新发送指令。",
            " Check current data and send the command again.",
          ),
      });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const suggestions = [
    t("查看经营概览", "Business overview"),
    t("查看待审核发票", "Pending invoices"),
    t("创建示例发票", "Create sample invoice"),
    t("生成每日摘要", "Generate daily digest"),
    t("切换英文", "Switch to Chinese"),
  ];

  return (
    <div className="agent-widget">
      {open && (
        <section
          id="agent-panel"
          className="agent-panel"
          role="region"
          aria-label={t("业务助手", "Business assistant")}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              close();
            }
          }}
        >
          <header className="agent-header">
            <div className="agent-heading">
              <span className="agent-avatar">
                <RobotOutlined />
              </span>
              <div>
                <strong>{t("业务助手", "Business assistant")}</strong>
                <small>
                  {t(
                    "本地规则演示 · 未接入大模型",
                    "Local rules demo · No LLM",
                  )}
                </small>
              </div>
            </div>
            <div className="agent-header-actions">
              <button
                type="button"
                disabled={disabled || !messages.length}
                onClick={() => {
                  setMessages([]);
                  setInput("");
                }}
                aria-label={t("清空对话", "Clear conversation")}
                title={t("清空对话", "Clear conversation")}
              >
                <DeleteOutlined />
              </button>
              <button
                type="button"
                onClick={close}
                aria-label={t("关闭助手", "Close assistant")}
              >
                <CloseOutlined />
              </button>
            </div>
          </header>
          <div className="agent-context">
            {t("当前页面", "Current page")} · {location.pathname}
          </div>
          <div
            className="agent-messages"
            role="log"
            aria-live="polite"
            aria-relevant="additions text"
            aria-busy={busy}
          >
            {!messages.length && (
              <div className="agent-welcome">
                <span className="agent-welcome-icon">
                  <RobotOutlined />
                </span>
                <h2>{t("有什么可以帮你？", "How can I help?")}</h2>
                <p>
                  {t(
                    "查询经营数据，或通过对话操作演示业务。写入前会请你确认。",
                    "Explore business data and make demo changes through chat. Confirm before applying changes.",
                  )}
                </p>
                <p className="agent-hint">
                  {t(
                    "试试下方快捷指令。在待审核发票详情页，还可以输入「把当前发票号改为 DEMO-2026」。",
                    "Try a shortcut below. On a pending invoice page, try “Rename current invoice to DEMO-2026”.",
                  )}
                </p>
              </div>
            )}
            {messages.map((message) => (
              <Bubble
                key={message.id}
                placement={message.role === "user" ? "end" : "start"}
                content={
                  <div className="agent-message-text">{message.text}</div>
                }
                avatar={
                  message.role === "assistant"
                    ? { icon: <RobotOutlined /> }
                    : undefined
                }
                footer={
                  message.role === "assistant" ? (
                    <>
                      {message.link && (
                        <Link
                          className="agent-result-link"
                          to={message.link.to}
                        >
                          {message.link.label} <ArrowRightOutlined />
                        </Link>
                      )}
                      {message.proposal && (
                        <div className="agent-confirm">
                          <p>{message.proposal.title}</p>
                          {message.state === "pending" ? (
                            <div className="agent-confirm-actions">
                              <Button
                                type="primary"
                                disabled={busy}
                                onClick={() => void confirm(message)}
                              >
                                {t("确认执行", "Confirm")}
                              </Button>
                              <Button
                                disabled={busy}
                                onClick={() =>
                                  setMessages((current) =>
                                    current.map((m) =>
                                      m.id === message.id
                                        ? { ...m, state: "cancelled" }
                                        : m,
                                    ),
                                  )
                                }
                              >
                                {t("取消", "Cancel")}
                              </Button>
                            </div>
                          ) : (
                            <small>
                              {message.state === "done"
                                ? t("已完成", "Completed")
                                : message.state === "cancelled"
                                  ? t("已取消，未执行", "Cancelled; no changes")
                                  : t(
                                      "操作未完成，请查看下方提示",
                                      "Not completed; see message below",
                                    )}
                            </small>
                          )}
                        </div>
                      )}
                    </>
                  ) : undefined
                }
              />
            ))}
            {busy && (
              <Bubble loading content="" avatar={{ icon: <RobotOutlined /> }} />
            )}
            <div ref={end} />
          </div>
          <div className="agent-compose">
            <div className="agent-suggestions">
              {suggestions.map((value) => (
                <button
                  type="button"
                  key={value}
                  disabled={disabled}
                  onClick={() => void send(value)}
                >
                  {value}
                </button>
              ))}
            </div>
            <Sender
              ref={sender}
              value={input}
              onChange={setInput}
              onSubmit={(value) => void send(value)}
              disabled={disabled}
              placeholder={
                pending
                  ? t(
                      "请先确认或取消上方操作",
                      "Confirm or cancel the pending action",
                    )
                  : t(
                      "输入指令，或点击快捷操作…",
                      "Type a command or choose a shortcut…",
                    )
              }
              autoSize={{ minRows: 2, maxRows: 4 }}
            />
            <small className="agent-footnote">
              {t(
                "仅修改本地演示数据 · 对话刷新后清空",
                "Local demo data only · Chat clears on reload",
              )}
            </small>
          </div>
        </section>
      )}
      <button
        ref={launcher}
        type="button"
        className="agent-launcher"
        aria-expanded={open}
        aria-controls="agent-panel"
        onClick={() => (open ? close() : setOpen(true))}
      >
        <RobotOutlined />
        <span>
          {open ? t("收起助手", "Hide assistant") : t("业务助手", "Assistant")}
        </span>
      </button>
    </div>
  );
}
