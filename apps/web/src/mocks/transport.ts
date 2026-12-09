import { createDigest, digestSources, digestStale } from "../domain/digests";
import {
  initialPos,
  posBatches,
  mergePosRecord,
  batchComplete,
  salesDays,
} from "../domain/pos";
import type { SyncOutcome, SyncRun } from "../domain/types";
import { transactionSeed, validateTransaction } from "../domain/transactions";
import type { TransactionCommand } from "../domain/types";
import type { DemoApi } from "../api/contracts";
import {
  breakdown,
  cents,
  validDate,
  DomainError,
  metrics,
  inRange,
  validateDraft,
  assertRange,
} from "../domain/rules";
import { seed, sampleInvoice } from "./seed";
import {
  vendors,
  type Command,
  type Invoice,
  type InvoiceFilter,
  type Range,
  type Store,
} from "../domain/types";
export const STORAGE_KEY = "primebites.demo.v1";
export interface StoragePort {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
export class MockTransport implements DemoApi {
  private store: Store = seed();
  private listeners = new Set<() => void>();
  private fail = false;
  private epoch = 0;
  private saved: "saved" | "session" | "invalid" = "saved";
  constructor(
    private storage?: StoragePort,
    private delay = 220,
  ) {
    try {
      const raw = storage?.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Store;
        if (
          parsed.schemaVersion !== 1 ||
          parsed.seedVersion !== 1 ||
          !Array.isArray(parsed.invoices) ||
          !Array.isArray(parsed.days) ||
          !Array.isArray(parsed.events) ||
          !Array.isArray(parsed.applied)
        )
          throw Error("INVALID");
        parsed.invoices.forEach((x) => {
          if (
            !x.id ||
            !x.status ||
            !Array.isArray(x.lines) ||
            !Number.isInteger(x.version)
          )
            throw Error("INVALID");
          validateDraft(x);
        });
        parsed.days.forEach((x) => {
          if (!validDate(x.date)) throw Error("INVALID");
          cents(x.sales);
          cents(x.cash);
          if (x.labor !== null) cents(x.labor);
        });
        if (
          !Number.isInteger(parsed.dataRevision) ||
          !Array.isArray(parsed.documents) ||
          new Set(parsed.invoices.map((x) => x.id)).size !==
            parsed.invoices.length ||
          new Set(parsed.days.map((x) => x.date)).size !== parsed.days.length
        )
          throw Error("INVALID");
        parsed.invoices.forEach((x) => {
          if (
            ![
              "UPLOADED",
              "PROCESSING",
              "NEEDS_REVIEW",
              "APPROVED",
              "FAILED",
              "INTERRUPTED",
            ].includes(x.status) ||
            !["INVOICE", "CREDIT"].includes(x.type)
          )
            throw Error("INVALID");
        });
        // Additive migration: retain invoices, edits and historical metrics from v1.
        if (parsed.transactions === undefined) {
          parsed.transactions = transactionSeed(parsed.days);
          parsed.transactionEvents = [];
        }
        if (
          !Array.isArray(parsed.transactions) ||
          !Array.isArray(parsed.transactionEvents)
        )
          throw Error("INVALID");
        for (const tx of parsed.transactions) {
          if (
            !validDate(tx.date) ||
            !Number.isInteger(tx.version) ||
            !["POSTED", "PENDING"].includes(tx.status) ||
            !["IN", "OUT"].includes(tx.direction) ||
            typeof tx.internal !== "boolean" ||
            cents(tx.amount) <= 0
          )
            throw Error("INVALID");
          validateTransaction(parsed, tx, tx);
        }
        if (
          new Set(parsed.transactions.map((x) => x.id)).size !==
          parsed.transactions.length
        )
          throw Error("INVALID");
        if (parsed.pos === undefined) parsed.pos = initialPos();
        if (
          !["DISCONNECTED", "CONNECTING", "CONNECTED"].includes(
            parsed.pos.connection,
          ) ||
          !["SUCCESS", "FAILED", "PARTIAL"].includes(parsed.pos.nextOutcome) ||
          !Array.isArray(parsed.pos.records) ||
          !Array.isArray(parsed.pos.runs) ||
          !parsed.pos.completed
        )
          throw Error("INVALID");
        if (
          typeof parsed.pos.completed !== "object" ||
          Array.isArray(parsed.pos.completed)
        )
          throw Error("INVALID");
        for (const [batchId, shards] of Object.entries(parsed.pos.completed)) {
          const batch = posBatches.find((b) => b.id === batchId);
          if (
            !batch ||
            !Array.isArray(shards) ||
            shards.some((id) => !batch.shards.some((s) => s.id === id))
          )
            throw Error("INVALID");
        }
        for (const r of parsed.pos.records) {
          if (
            !r.id ||
            !validDate(r.date) ||
            !Number.isInteger(r.version) ||
            r.version < 1 ||
            !["ORDER", "REFUND"].includes(r.kind) ||
            !["COMPLETED", "CANCELLED"].includes(r.status)
          )
            throw Error("INVALID");
          for (const v of [r.gross, r.discount, r.tax, r.tip])
            if (cents(v) < 0) throw Error("INVALID");
          if (cents(r.discount) > cents(r.gross)) throw Error("INVALID");
        }
        if (
          new Set(parsed.pos.records.map((r) => r.id)).size !==
          parsed.pos.records.length
        )
          throw Error("INVALID");
        if (parsed.pos.connection === "CONNECTING")
          parsed.pos.connection = "DISCONNECTED";
        for (const run of parsed.pos.runs) {
          if (
            !posBatches.some((b) => b.id === run.batchId) ||
            !Array.isArray(run.shards)
          )
            throw Error("INVALID");
          if (run.status === "RUNNING") {
            run.status = "INTERRUPTED";
            run.finishedAt = new Date().toISOString();
            for (const shard of run.shards)
              if (shard.status === "PENDING") {
                shard.status = "FAILED";
                shard.error = "INTERRUPTED";
              }
          }
        }
        if (parsed.digests === undefined) parsed.digests = [];
        if (!Array.isArray(parsed.digests)) throw Error("INVALID");
        const digestKeys = new Set<string>();
        for (const digest of parsed.digests) {
          if (
            !digest.id ||
            !validDate(digest.date) ||
            !Number.isInteger(digest.version) ||
            digest.version < 1 ||
            digest.ruleVersion !== 1 ||
            !Number.isInteger(digest.dataRevision) ||
            !digest.metrics ||
            !Array.isArray(digest.findings) ||
            !digest.sources ||
            !Array.isArray(digest.sources.invoices) ||
            !Array.isArray(digest.sources.transactions) ||
            !Array.isArray(digest.sources.days) ||
            !Array.isArray(digest.sources.pos) ||
            !Array.isArray(digest.sources.missingPos)
          )
            throw Error("INVALID");
          for (const value of [
            digest.metrics.sales,
            digest.metrics.purchase,
            digest.metrics.labor,
            digest.metrics.cash,
            digest.pendingIn,
            digest.pendingOut,
          ])
            if (value !== null) cents(value);
          const key = digest.date + ":" + digest.version;
          if (digestKeys.has(key)) throw Error("INVALID");
          digestKeys.add(key);
        }
        if (
          new Set(parsed.digests.map((d) => d.id)).size !==
          parsed.digests.length
        )
          throw Error("INVALID");
        this.store = parsed;
        this.store.invoices.forEach((x) => {
          if (x.status === "PROCESSING" || x.status === "UPLOADED") {
            const before = structuredClone(x);
            x.status = "INTERRUPTED";
            x.version++;
            this.record(x, "INTERRUPT", before);
          }
        });
        this.persist();
      }
    } catch {
      this.saved = "invalid";
    }
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  revision = () => this.store.dataRevision;
  persistence = () => this.saved;
  private async wait(ms = this.delay) {
    await new Promise((r) => setTimeout(r, ms));
  }
  private writable() {
    if (this.saved === "invalid") throw new DomainError("STORAGE_INVALID");
  }
  private persist() {
    if (!this.storage) {
      this.saved = "session";
      return;
    }
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify(this.store));
      this.saved = "saved";
    } catch {
      this.saved = "session";
    }
  }
  private changed() {
    this.store.dataRevision++;
    this.persist();
    this.listeners.forEach((f) => f());
  }
  private lookup(id: string) {
    const x = this.store.invoices.find((x) => x.id === id);
    if (!x) throw new DomainError("NOT_FOUND");
    return x;
  }
  private record(
    invoice: Invoice,
    action: Store["events"][number]["action"],
    before: Invoice | null,
  ) {
    this.store.events.push({
      id: crypto.randomUUID(),
      invoiceId: invoice.id,
      time: new Date().toISOString(),
      action,
      before,
      after: structuredClone(invoice),
    });
  }
  async listDigests(date: string) {
    await this.wait();
    if (!validDate(date)) throw new DomainError("INVALID_DATE");
    return structuredClone(
      this.store.digests
        .filter((d) => d.date === date)
        .sort((a, b) => b.version - a.version)
        .map((digest) => ({ digest, stale: digestStale(this.store, digest) })),
    );
  }
  async getDigest(id: string) {
    await this.wait();
    const digest = this.store.digests.find((d) => d.id === id);
    if (!digest) throw new DomainError("DIGEST_NOT_FOUND");
    return structuredClone({
      digest,
      stale: digestStale(this.store, digest),
      current: digestSources(this.store, digest.date),
    });
  }
  async generateDigest(date: string, operationId: string) {
    const epoch = this.epoch;
    await this.wait();
    this.writable();
    if (epoch !== this.epoch) throw new DomainError("RESET_INTERRUPTED");
    if (!validDate(date)) throw new DomainError("INVALID_DATE");
    const duplicate = this.store.digests.find(
      (d) => d.date === date && d.operationId === operationId,
    );
    if (duplicate) return structuredClone(duplicate);
    if (this.fail) {
      this.fail = false;
      throw new DomainError("SAVE_FAILED");
    }
    const digest = createDigest(this.store, date, operationId);
    this.store.digests.push(digest);
    this.changed();
    return structuredClone(digest);
  }
  async getPos() {
    await this.wait();
    return structuredClone({ ...this.store.pos, batches: posBatches });
  }
  setSyncOutcome(outcome: SyncOutcome) {
    this.writable();
    if (!["SUCCESS", "FAILED", "PARTIAL"].includes(outcome))
      throw new DomainError("SYNC_OUTCOME");
    this.store.pos.nextOutcome = outcome;
    this.changed();
  }
  async connectPos() {
    this.writable();
    const pos = this.store.pos;
    if (pos.connection === "CONNECTED") return;
    if (pos.connection === "CONNECTING") throw new DomainError("SYNC_BUSY");
    const epoch = this.epoch;
    pos.connection = "CONNECTING";
    this.changed();
    await this.wait(this.delay * 3);
    if (epoch !== this.epoch) throw new DomainError("RESET_INTERRUPTED");
    pos.connection = "CONNECTED";
    this.changed();
  }
  async syncPos(batchId: string, operationId: string, retryRunId?: string) {
    this.writable();
    const pos = this.store.pos;
    const duplicate = pos.runs.find((r) => r.operationId === operationId);
    if (duplicate) return structuredClone(duplicate);
    if (pos.connection !== "CONNECTED")
      throw new DomainError("SYNC_DISCONNECTED");
    if (pos.runs.some((r) => r.status === "RUNNING"))
      throw new DomainError("SYNC_BUSY");
    const batch = posBatches.find((b) => b.id === batchId);
    if (!batch) throw new DomainError("NOT_FOUND");
    if (
      batch.requires &&
      !batchComplete(pos, posBatches.find((b) => b.id === batch.requires)!)
    )
      throw new DomainError("SYNC_DEPENDENCY");
    const parent = retryRunId
      ? pos.runs.find((r) => r.id === retryRunId)
      : undefined;
    if (
      retryRunId &&
      (!parent ||
        parent.batchId !== batchId ||
        !["FAILED", "PARTIAL", "INTERRUPTED"].includes(parent.status))
    )
      throw new DomainError("SYNC_RETRY");
    const shards = retryRunId
      ? batch.shards.filter((s) => !pos.completed[batchId]?.includes(s.id))
      : batch.shards;
    if (!shards.length) throw new DomainError("SYNC_COMPLETE");
    const outcome = pos.nextOutcome;
    pos.nextOutcome = "SUCCESS";
    const run: SyncRun = {
      id: crypto.randomUUID(),
      operationId,
      batchId,
      parentId: parent?.id,
      attempt: pos.runs.filter((r) => r.batchId === batchId).length + 1,
      outcome,
      status: "RUNNING",
      startedAt: new Date().toISOString(),
      shards: shards.map((s) => ({
        id: s.id,
        status: "PENDING",
        inserted: 0,
        updated: 0,
        skipped: 0,
      })),
    };
    pos.runs.unshift(run);
    const epoch = this.epoch;
    this.changed();
    for (let index = 0; index < shards.length; index++) {
      await this.wait(this.delay * 4);
      if (epoch !== this.epoch) throw new DomainError("RESET_INTERRUPTED");
      const result = run.shards[index];
      // One remaining shard cannot partially succeed: failure is shown truthfully.
      if (
        outcome === "FAILED" ||
        (outcome === "PARTIAL" && index === shards.length - 1)
      ) {
        result.status = "FAILED";
        result.error = "SIMULATED_FAILURE";
      } else {
        for (const record of shards[index].records)
          result[mergePosRecord(pos.records, record)]++;
        result.status = "SUCCEEDED";
        pos.completed[batchId] = [
          ...new Set([...(pos.completed[batchId] || []), result.id]),
        ];
      }
      this.changed();
    }
    const succeeded = run.shards.filter((s) => s.status === "SUCCEEDED").length;
    run.status =
      succeeded === run.shards.length
        ? "SUCCEEDED"
        : succeeded
          ? "PARTIAL"
          : "FAILED";
    run.finishedAt = new Date().toISOString();
    if (run.status === "SUCCEEDED") pos.lastSuccessAt = run.finishedAt;
    this.changed();
    return structuredClone(run);
  }
  async getSalesSources(range: Range) {
    await this.wait();
    assertRange(range);
    return structuredClone({
      baseline: this.store.days.filter((d) => inRange(d.date, range)),
      records: this.store.pos.records.filter((r) => inRange(r.date, range)),
    });
  }
  async getLedger() {
    await this.wait();
    return structuredClone({
      transactions: this.store.transactions,
      invoices: this.store.invoices,
      events: this.store.transactionEvents,
    });
  }
  async saveTransaction(command: TransactionCommand) {
    const epoch = this.epoch;
    await this.wait();
    this.writable();
    if (epoch !== this.epoch) throw new DomainError("RESET_INTERRUPTED");
    const tx = this.store.transactions.find((x) => x.id === command.id);
    if (!tx) throw new DomainError("NOT_FOUND");
    const op = "transaction:" + command.id + ":" + command.operationId;
    if (this.store.applied.includes(op)) return structuredClone(tx);
    if (tx.version !== command.version)
      throw new DomainError("VERSION_CONFLICT");
    validateTransaction(this.store, tx, command.draft);
    if (this.fail) {
      this.fail = false;
      throw new DomainError("SAVE_FAILED");
    }
    const before = structuredClone(tx);
    tx.allocations = structuredClone(command.draft.allocations);
    tx.payments = structuredClone(command.draft.payments);
    tx.version++;
    this.store.transactionEvents.push({
      id: crypto.randomUUID(),
      transactionId: tx.id,
      time: new Date().toISOString(),
      before,
      after: structuredClone(tx),
    });
    this.store.applied.push(op);
    this.changed();
    return structuredClone(tx);
  }
  async getMetrics(range: Range) {
    await this.wait();
    return metrics(this.store, range);
  }
  async getCosts(range: Range, dimension: "category" | "vendor") {
    await this.wait();
    return breakdown(this.store, range, dimension);
  }
  async getDays(range: Range) {
    await this.wait();
    assertRange(range);
    return structuredClone(salesDays(this.store, range));
  }
  async getInvoice(id: string) {
    await this.wait();
    return structuredClone(this.lookup(id));
  }
  async getHistory(id: string) {
    await this.wait();
    return structuredClone(
      this.store.events
        .filter((x) => x.invoiceId === id)
        .slice()
        .reverse(),
    );
  }
  async listInvoices(filter: InvoiceFilter) {
    await this.wait();
    assertRange(filter);
    const needle = filter.search?.trim().toLowerCase();
    const all = this.store.invoices
      .filter(
        (x) =>
          inRange(x.date, filter) &&
          (!filter.status || x.status === filter.status) &&
          (!filter.vendorId || x.vendorId === filter.vendorId) &&
          (!filter.categoryId ||
            x.lines.some((l) => l.categoryId === filter.categoryId)) &&
          (!needle ||
            [
              x.number,
              x.id,
              ...Object.values(vendors.find((v) => v.id === x.vendorId) || {}),
            ]
              .join(" ")
              .toLowerCase()
              .includes(needle)),
      )
      .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
    const pageSize = Math.min(50, Math.max(1, filter.pageSize));
    const page = Math.min(
      Math.max(1, filter.page),
      Math.max(1, Math.ceil(all.length / pageSize)),
    );
    return {
      items: structuredClone(all.slice((page - 1) * pageSize, page * pageSize)),
      total: all.length,
      page,
      pageSize,
    };
  }
  private async write(command: Command, approve: boolean) {
    const epoch = this.epoch;
    await this.wait();
    this.writable();
    if (epoch !== this.epoch) throw new DomainError("RESET_INTERRUPTED");
    const invoice = this.lookup(command.id);
    const op =
      (approve ? "approve:" : "save:") + command.id + ":" + command.operationId;
    if (this.store.applied.includes(op)) return structuredClone(invoice);
    if (invoice.status !== "NEEDS_REVIEW") throw new DomainError("READ_ONLY");
    if (invoice.version !== command.version)
      throw new DomainError("VERSION_CONFLICT");
    validateDraft(command.draft);
    if (this.fail) {
      this.fail = false;
      throw new DomainError("SAVE_FAILED");
    }
    const before = structuredClone(invoice);
    Object.assign(invoice, structuredClone(command.draft), {
      version: invoice.version + 1,
      status: approve ? "APPROVED" : "NEEDS_REVIEW",
    });
    this.store.applied.push(op);
    this.record(invoice, approve ? "APPROVE" : "SAVE", before);
    this.changed();
    return structuredClone(invoice);
  }
  saveInvoice = (command: Command) => this.write(command, false);
  approveInvoice = (command: Command) => this.write(command, true);
  async createSample(operationId: string) {
    const epoch = this.epoch;
    await this.wait();
    this.writable();
    if (epoch !== this.epoch) throw new DomainError("RESET_INTERRUPTED");
    const id = "INV-UPLOAD-" + operationId;
    const existing = this.store.invoices.find((x) => x.id === id);
    if (existing) return structuredClone(existing);
    const invoice = sampleInvoice(id);
    invoice.number =
      "DEMO-" + String(this.store.invoices.length + 1).padStart(3, "0");
    invoice.status = "UPLOADED";
    this.store.invoices.unshift(invoice);
    this.store.documents.push({
      id: invoice.documentId,
      asset: "/demo-assets/INV-DEMO-001.svg",
      isSample: true,
    });
    this.record(invoice, "CREATE", null);
    this.changed();
    return structuredClone(invoice);
  }
  async processInvoice(id: string) {
    this.writable();
    const invoice = this.lookup(id);
    if (!["UPLOADED", "FAILED", "INTERRUPTED"].includes(invoice.status))
      return structuredClone(invoice);
    const epoch = this.epoch;
    invoice.status = "PROCESSING";
    invoice.version++;
    this.changed();
    await this.wait(this.delay * 4);
    if (epoch !== this.epoch) throw new DomainError("RESET_INTERRUPTED");
    const before = structuredClone(invoice);
    invoice.status = "NEEDS_REVIEW";
    invoice.version++;
    this.record(invoice, "PROCESS", before);
    this.changed();
    return structuredClone(invoice);
  }
  async reset(scenario: Store["scenario"] = "standard") {
    this.epoch++;
    this.store = {
      ...seed(scenario),
      dataRevision: this.store.dataRevision + 1,
    };
    this.saved = "saved";
    this.fail = false;
    this.changed();
  }
  failNextSave() {
    this.fail = true;
  }
}
