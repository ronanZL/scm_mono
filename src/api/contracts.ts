import type { Digest, DigestView, DigestInspection } from "../domain/types";
import type { PosSnapshot, SyncRun, SyncOutcome } from "../domain/types";
import type { Ledger, Transaction, TransactionCommand } from "../domain/types";
import type {
  Command,
  Invoice,
  InvoiceFilter,
  Metrics,
  Range,
  Store,
} from "../domain/types";
import type { breakdown } from "../domain/rules";
export interface DemoApi {
  listDigests(date: string): Promise<DigestView[]>;
  getDigest(id: string): Promise<DigestInspection>;
  generateDigest(date: string, operationId: string): Promise<Digest>;

  getPos(): Promise<PosSnapshot>;
  connectPos(): Promise<void>;
  setSyncOutcome(outcome: SyncOutcome): void;
  syncPos(
    batchId: string,
    operationId: string,
    retryRunId?: string,
  ): Promise<SyncRun>;
  getSalesSources(
    range: Range,
  ): Promise<{ baseline: Store["days"]; records: PosSnapshot["records"] }>;

  getLedger(): Promise<Ledger>;
  saveTransaction(command: TransactionCommand): Promise<Transaction>;
  subscribe(listener: () => void): () => void;
  revision(): number;
  persistence(): "saved" | "session" | "invalid";
  getMetrics(range: Range): Promise<Metrics>;
  listInvoices(filter: InvoiceFilter): Promise<{
    items: Invoice[];
    total: number;
    page: number;
    pageSize: number;
  }>;
  getInvoice(id: string): Promise<Invoice>;
  getCosts(
    range: Range,
    dimension: "category" | "vendor",
  ): Promise<ReturnType<typeof breakdown>>;
  getHistory(id: string): Promise<Store["events"]>;
  getDays(range: Range): Promise<Store["days"]>;
  saveInvoice(command: Command): Promise<Invoice>;
  approveInvoice(command: Command): Promise<Invoice>;
  createSample(operationId: string): Promise<Invoice>;
  processInvoice(id: string): Promise<Invoice>;
  reset(scenario?: Store["scenario"]): Promise<void>;
  failNextSave(): void;
}
