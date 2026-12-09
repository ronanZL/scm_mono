export type Locale = "zh-CN" | "en-US";
export type Status =
  | "UPLOADED"
  | "PROCESSING"
  | "NEEDS_REVIEW"
  | "APPROVED"
  | "FAILED"
  | "INTERRUPTED";
export type Money = string;
export interface Named {
  id: string;
  zh: string;
  en: string;
}
export interface InvoiceLine {
  id: string;
  description: string;
  amount: Money;
  categoryId: string;
}
export interface Invoice {
  id: string;
  locationId: string;
  vendorId: string;
  number: string;
  date: string;
  type: "INVOICE" | "CREDIT";
  total: Money;
  status: Status;
  version: number;
  lines: InvoiceLine[];
  documentId: string;
}
export interface Document {
  id: string;
  asset: string;
  isSample: true;
}
export interface DemoEvent {
  id: string;
  invoiceId: string;
  time: string;
  action: "CREATE" | "PROCESS" | "SAVE" | "APPROVE" | "INTERRUPT";
  before: Invoice | null;
  after: Invoice;
}
export interface Daily {
  date: string;
  sales: Money;
  labor: Money | null;
  cash: Money;
}
export interface Store {
  schemaVersion: 1;
  seedVersion: 1;
  dataRevision: number;
  scenario: "standard" | "empty" | "missingLabor";
  digests: Digest[];
  pos: PosState;
  transactions: Transaction[];
  transactionEvents: TransactionEvent[];
  invoices: Invoice[];
  documents: Document[];
  days: Daily[];
  events: DemoEvent[];
  applied: string[];
}
export interface Range {
  from: string;
  to: string;
}
export interface InvoiceFilter extends Range {
  search?: string;
  status?: Status;
  vendorId?: string;
  categoryId?: string;
  page: number;
  pageSize: number;
}
export type InvoiceDraft = Pick<
  Invoice,
  "vendorId" | "number" | "date" | "total" | "lines"
>;
export interface Command {
  id: string;
  version: number;
  operationId: string;
  draft: InvoiceDraft;
}
export interface Metrics {
  purchase: Money;
  sales: Money | null;
  labor: Money | null;
  cash: Money | null;
  pending: number;
  approved: number;
  complete: boolean;
}
export const DEMO_DATE = "2026-12-01";
export const LOCATION_ID = "loc-demo";
export const categories: Named[] = [
  { id: "food", zh: "食材", en: "Food" },
  { id: "packaging", zh: "包材", en: "Packaging" },
  { id: "beverages", zh: "饮品", en: "Beverages" },
  { id: "supplies", zh: "日常用品", en: "Supplies" },
];
export const vendors: Named[] = [
  { id: "harvest", zh: "丰收农场", en: "Harvest Farm" },
  { id: "ocean", zh: "海岸供应", en: "Ocean Supply" },
  { id: "paper", zh: "绿叶包装", en: "Greenleaf Packaging" },
];
export function nameOf(items: Named[], id: string, locale: Locale) {
  const item = items.find((x) => x.id === id);
  return item ? (locale === "zh-CN" ? item.zh : item.en) : id;
}

export const cashCategories: Named[] = [
  ...categories,
  { id: "sales", zh: "营业到账", en: "Sales deposits" },
  { id: "labor", zh: "人工支出", en: "Payroll" },
  { id: "rent", zh: "租金", en: "Rent" },
  { id: "other", zh: "其他", en: "Other" },
  { id: "unclassified", zh: "未分类", en: "Unclassified" },
];
export interface Allocation {
  categoryId: string;
  amount: Money;
}
export interface PaymentAllocation {
  invoiceId: string;
  amount: Money;
}
export interface Transaction {
  id: string;
  date: string;
  description: string;
  vendorId?: string;
  direction: "IN" | "OUT";
  status: "POSTED" | "PENDING";
  internal: boolean;
  amount: Money;
  version: number;
  allocations: Allocation[];
  payments: PaymentAllocation[];
}
export interface TransactionDraft {
  allocations: Allocation[];
  payments: PaymentAllocation[];
}
export interface TransactionCommand {
  id: string;
  version: number;
  operationId: string;
  draft: TransactionDraft;
}
export interface TransactionEvent {
  id: string;
  transactionId: string;
  time: string;
  before: Transaction;
  after: Transaction;
}
export interface Ledger {
  transactions: Transaction[];
  invoices: Invoice[];
  events: TransactionEvent[];
}

export type SyncOutcome = "SUCCESS" | "FAILED" | "PARTIAL";
export type SyncStatus =
  | "RUNNING"
  | "SUCCEEDED"
  | "FAILED"
  | "PARTIAL"
  | "INTERRUPTED";
export interface PosRecord {
  id: string;
  version: number;
  date: string;
  kind: "ORDER" | "REFUND";
  status: "COMPLETED" | "CANCELLED";
  gross: Money;
  discount: Money;
  tax: Money;
  tip: Money;
}
export interface SyncShard {
  id: string;
  status: "PENDING" | "SUCCEEDED" | "FAILED";
  inserted: number;
  updated: number;
  skipped: number;
  error?: "SIMULATED_FAILURE" | "INTERRUPTED";
}
export interface SyncRun {
  id: string;
  operationId: string;
  batchId: string;
  parentId?: string;
  attempt: number;
  outcome: SyncOutcome;
  status: SyncStatus;
  startedAt: string;
  finishedAt?: string;
  shards: SyncShard[];
}
export interface PosState {
  connection: "DISCONNECTED" | "CONNECTING" | "CONNECTED";
  nextOutcome: SyncOutcome;
  records: PosRecord[];
  runs: SyncRun[];
  completed: Record<string, string[]>;
  lastSuccessAt?: string;
}
export interface PosBatch {
  id: string;
  zh: string;
  en: string;
  from: string;
  to: string;
  requires?: string;
  shards: { id: string; records: PosRecord[] }[];
}
export interface PosSnapshot extends PosState {
  batches: PosBatch[];
}

export type DigestSourceKind =
  | "sales"
  | "purchase"
  | "labor"
  | "cash"
  | "pending"
  | "sync";
export interface DigestSources {
  invoices: Invoice[];
  transactions: Transaction[];
  days: Daily[];
  pos: PosRecord[];
  missingPos: string[];
}
export interface DigestFinding {
  code:
    | "INCOMPLETE"
    | "LABOR_MISSING"
    | "PENDING_INVOICES"
    | "UNCLASSIFIED"
    | "PURCHASE_HIGH"
    | "LABOR_HIGH"
    | "NEGATIVE_CASH";
  severity: "warning" | "info";
  source: DigestSourceKind;
  value: number;
}
export interface Digest {
  id: string;
  date: string;
  version: number;
  operationId: string;
  generatedAt: string;
  dataRevision: number;
  ruleVersion: 1;
  metrics: Metrics;
  purchaseRatio: number | null;
  laborRatio: number | null;
  unclassified: number;
  pendingIn: Money;
  pendingOut: Money;
  findings: DigestFinding[];
  sources: DigestSources;
}
export interface DigestView {
  digest: Digest;
  stale: boolean;
}
export interface DigestInspection extends DigestView {
  current: DigestSources;
}
