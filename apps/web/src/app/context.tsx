import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { MockTransport } from "../mocks/transport";
import type { DemoApi } from "../api/contracts";
import type { Locale, Money } from "../domain/types";
import { cents, DomainError } from "../domain/rules";
const ApiContext = createContext<DemoApi | null>(null);
const LocaleContext = createContext<{
  locale: Locale;
  setLocale: (v: Locale) => void;
}>({ locale: "zh-CN", setLocale: () => {} });
export function Providers({ children }: { children: ReactNode }) {
  const [api] = useState(() => {
    try {
      return new MockTransport(window.localStorage);
    } catch {
      return new MockTransport();
    }
  });
  const [locale, setLanguage] = useState<Locale>(() => {
    try {
      return localStorage.getItem("primebites.locale") === "en-US"
        ? "en-US"
        : "zh-CN";
    } catch {
      return "zh-CN";
    }
  });
  const setLocale = (v: Locale) => {
    setLanguage(v);
    try {
      localStorage.setItem("primebites.locale", v);
    } catch {
      /* session preference */
    }
  };
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  return (
    <ApiContext.Provider value={api}>
      <LocaleContext.Provider value={{ locale, setLocale }}>
        {children}
      </LocaleContext.Provider>
    </ApiContext.Provider>
  );
}
export function useApi() {
  return useContext(ApiContext)!;
}
export function useLocale() {
  const ctx = useContext(LocaleContext);
  return {
    ...ctx,
    t: (zh: string, en: string) => (ctx.locale === "zh-CN" ? zh : en),
    format: (value: Money | null) =>
      value === null
        ? "—"
        : new Intl.NumberFormat(ctx.locale, {
            style: "currency",
            currency: "USD",
          }).format(cents(value) / 100),
  };
}
export function useRevision() {
  const api = useApi();
  return useSyncExternalStore(api.subscribe, api.revision);
}
export function useQuery<T>(
  key: string,
  load: () => Promise<T>,
  keepPrevious = false,
) {
  const revision = useRevision();
  const [result, setResult] = useState<{
    data?: T;
    error?: unknown;
    loading: boolean;
  }>({ loading: true });
  useEffect(() => {
    let current = true;
    setResult((previous) => ({
      loading: true,
      data: keepPrevious ? previous.data : undefined,
    }));
    load()
      .then((data) => {
        if (current) setResult({ data, loading: false });
      })
      .catch((error) => {
        if (current) setResult({ error, loading: false });
      });
    return () => {
      current = false;
    };
  }, [key, revision, keepPrevious]);
  return result;
}
const errors: Record<string, [string, string]> = {
  DIGEST_NOT_FOUND: [
    "摘要不存在或已随演示数据重置清除。",
    "Digest not found or cleared by demo reset.",
  ],
  SYNC_BUSY: [
    "连接或同步正在进行，请稍后再试。",
    "A connection or sync is already running.",
  ],
  SYNC_DISCONNECTED: ["请先建立模拟连接。", "Connect the mock POS first."],
  SYNC_DEPENDENCY: [
    "请先完成12月1日订单与退款批次。",
    "Complete the Dec 1 orders and refunds batch first.",
  ],
  SYNC_RETRY: [
    "该记录不可重试，请刷新同步记录。",
    "This run cannot be retried. Refresh the history.",
  ],
  SYNC_COMPLETE: [
    "缺失分片已补齐，无需重试。",
    "All missing shards have been recovered.",
  ],

  TX_CATEGORY: ["请选择有效分类。", "Choose a valid category."],
  TX_SPLIT: [
    "拆分金额合计必须等于流水金额。",
    "Split amounts must equal the transaction amount.",
  ],
  TX_DUPLICATE: [
    "同一发票只能关联一次，请合并金额。",
    "Each invoice can appear only once.",
  ],
  TX_INELIGIBLE: [
    "仅非内部转账的已入账支出可关联付款。",
    "Only posted external outflows can link invoice payments.",
  ],
  TX_INVOICE: [
    "请选择同一供应商的已审核普通发票。",
    "Choose an approved invoice from the same vendor.",
  ],
  TX_INVOICE_LIMIT: [
    "关联金额超过发票剩余未付金额。",
    "Payment exceeds the invoice outstanding amount.",
  ],
  TX_PAYMENT_LIMIT: [
    "关联金额超过流水可分配金额。",
    "Payments exceed the transaction amount.",
  ],
  VALIDATION_ERROR: [
    "请检查标记的字段，行项目合计须等于总额。",
    "Check the marked fields. Line amounts must equal the total.",
  ],
  AMOUNT_MISMATCH: [
    "行项目合计与总额不一致",
    "Line amounts do not equal the total",
  ],
  REQUIRED: ["请填写此项", "This field is required"],
  INVALID_DATE: ["请输入有效日期", "Enter a valid date"],
  INVALID_MONEY: [
    "金额须为最多两位小数",
    "Enter a valid amount with two decimal places",
  ],
  POSITIVE_AMOUNT: ["金额必须大于零", "Amount must be positive"],
  SAVE_FAILED: [
    "模拟保存失败，输入已保留，请重试。",
    "Simulated save failed. Your edits are retained. Retry.",
  ],
  VERSION_CONFLICT: [
    "此记录已更新，请关闭并重新打开后编辑。",
    "This record changed. Close and reopen it before editing.",
  ],
  READ_ONLY: [
    "此状态不可编辑，已审核发票不会重复计入。",
    "This invoice is read-only and will not be counted twice.",
  ],
  NOT_FOUND: ["未找到此发票", "Invoice not found"],
  RESET_INTERRUPTED: [
    "演示数据已重置，请重新操作。",
    "Demo data was reset. Please try again.",
  ],
  INVALID_RANGE: ["日期范围无效", "Invalid date range"],
  STORAGE_INVALID: [
    "本地数据不兼容或损坏，请先重置演示数据。",
    "Stored data is incompatible or damaged. Reset demo data first.",
  ],
};
export function errorText(error: unknown, locale: Locale) {
  const code =
    error instanceof DomainError
      ? error.code
      : typeof error === "string"
        ? error
        : "";
  return (
    errors[code]?.[locale === "zh-CN" ? 0 : 1] ||
    (locale === "zh-CN" ? "操作失败，请重试。" : "Something went wrong. Retry.")
  );
}
