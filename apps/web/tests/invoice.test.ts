import { describe, it, expect } from "vitest";
import {
  MockTransport,
  STORAGE_KEY,
  type StoragePort,
} from "../src/mocks/transport";
import {
  cents,
  money,
  metrics,
  breakdown,
  validateDraft,
  DomainError,
} from "../src/domain/rules";
import { seed, sampleInvoice } from "../src/mocks/seed";
import type { Command, Invoice } from "../src/domain/types";
const range = { from: "2026-12-01", to: "2026-12-01" };
const command = (x: Invoice, id = "op-1"): Command => ({
  id: x.id,
  version: x.version,
  operationId: id,
  draft: {
    vendorId: x.vendorId,
    number: x.number,
    date: x.date,
    total: x.total,
    lines: structuredClone(x.lines),
  },
});
class MemoryStorage implements StoragePort {
  value: string | null = null;
  getItem() {
    return this.value;
  }
  setItem(_key: string, value: string) {
    this.value = value;
  }
}
describe("money and indicators", () => {
  it("uses integer cents and rejects invalid precision", () => {
    expect(cents("0.10") + cents("0.20")).toBe(30);
    expect(money(-105)).toBe("-1.05");
    expect(() => cents("1.001")).toThrow();
    expect(() => money(Number.MAX_SAFE_INTEGER + 1)).toThrow();
  });
  it("only approved invoices less credits contribute to baseline", () => {
    expect(metrics(seed(), range).purchase).toBe("1100.00");
    expect(metrics(seed(), range).pending).toBe(1);
  });
  it("validates amounts and calendar dates", () => {
    const x = sampleInvoice();
    x.lines[0].amount = "299.00";
    expect(() => validateDraft(x)).toThrow(DomainError);
    x.lines[0].amount = "300.00";
    x.date = "2026-02-30";
    expect(() => validateDraft(x)).toThrow();
  });
  it("distinguishes missing labor, no coverage, and zero", () => {
    expect(metrics(seed("missingLabor"), range).labor).toBeNull();
    expect(metrics(seed("empty"), range).sales).toBeNull();
    const s = seed();
    s.days.find((x) => x.date === range.from)!.sales = "0.00";
    expect(metrics(s, range).sales).toBe("0.00");
    expect(metrics(s, { from: "2026-01-01", to: "2026-01-02" }).complete).toBe(
      false,
    );
  });
  it("category breakdown conserves approved purchase total", () => {
    const s = seed();
    const rows = breakdown(s, range, "category");
    expect(money(rows.reduce((n, x) => n + cents(x.amount), 0))).toBe(
      metrics(s, range).purchase,
    );
  });
});
describe("invoice workflow through the transport boundary", () => {
  it("approval links metrics, pending, category sources and persisted state", async () => {
    const storage = new MemoryStorage();
    const api = new MockTransport(storage, 0);
    const before = await api.getMetrics(range);
    const x = await api.getInvoice("INV-DEMO-001");
    await api.approveInvoice(command(x));
    const after = await api.getMetrics(range);
    expect(cents(after.purchase) - cents(before.purchase)).toBe(50000);
    expect(after.pending).toBe(before.pending - 1);
    expect(
      (await api.getCosts(range, "category")).find((x) => x.id === "food")
        ?.amount,
    ).toBe("200.00");
    expect(
      (
        await api.listInvoices({
          ...range,
          status: "APPROVED",
          categoryId: "food",
          page: 1,
          pageSize: 50,
        })
      ).items.map((x) => x.id),
    ).toContain(x.id);
    const reload = new MockTransport(storage, 0);
    expect((await reload.getMetrics(range)).purchase).toBe(after.purchase);
    expect((await reload.getHistory(x.id))[0].action).toBe("APPROVE");
  });
  it("repeated approval with same operation is idempotent; another operation is read only", async () => {
    const api = new MockTransport(undefined, 0);
    const x = await api.getInvoice("INV-DEMO-001");
    await Promise.all([
      api.approveInvoice(command(x)),
      api.approveInvoice(command(x)),
    ]);
    expect((await api.getMetrics(range)).purchase).toBe("1600.00");
    expect(await api.getHistory(x.id)).toHaveLength(1);
    await expect(api.approveInvoice(command(x, "op-2"))).rejects.toMatchObject({
      code: "READ_ONLY",
    });
  });
  it("draft does not count until approval, and edits are persisted", async () => {
    const storage = new MemoryStorage();
    const api = new MockTransport(storage, 0);
    const x = await api.getInvoice("INV-DEMO-001");
    const cmd = command(x);
    cmd.draft.lines[0].categoryId = "beverages";
    await api.saveInvoice(cmd);
    expect((await api.getMetrics(range)).purchase).toBe("1100.00");
    const reload = new MockTransport(storage, 0);
    expect((await reload.getInvoice(x.id)).lines[0].categoryId).toBe(
      "beverages",
    );
    await api.approveInvoice(command(await api.getInvoice(x.id), "approve"));
    expect(
      (await api.getCosts(range, "category")).find((x) => x.id === "beverages")
        ?.amount,
    ).toBe("300.00");
  });
  it("rejects stale versions without overwriting", async () => {
    const api = new MockTransport(undefined, 0);
    const x = await api.getInvoice("INV-DEMO-001");
    await api.saveInvoice(command(x));
    await expect(api.saveInvoice(command(x, "other"))).rejects.toMatchObject({
      code: "VERSION_CONFLICT",
    });
  });
  it("failed or invalid writes are atomic and can be retried", async () => {
    const api = new MockTransport(undefined, 0);
    const x = await api.getInvoice("INV-DEMO-001");
    api.failNextSave();
    await expect(api.approveInvoice(command(x))).rejects.toMatchObject({
      code: "SAVE_FAILED",
    });
    expect(await api.getInvoice(x.id)).toEqual(x);
    expect(await api.getHistory(x.id)).toHaveLength(0);
    await api.approveInvoice(command(x));
    expect((await api.getMetrics(range)).purchase).toBe("1600.00");
  });
  it("amount mismatch cannot approve", async () => {
    const api = new MockTransport(undefined, 0);
    const x = await api.getInvoice("INV-DEMO-001");
    const cmd = command(x);
    cmd.draft.total = "501.00";
    await expect(api.approveInvoice(cmd)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect((await api.getMetrics(range)).purchase).toBe("1100.00");
  });
  it("upload processing adds a pending invoice, not a purchase", async () => {
    const api = new MockTransport(undefined, 0);
    const invoice = await api.createSample("upload-1");
    expect(invoice.status).toBe("UPLOADED");
    expect((await api.createSample("upload-1")).id).toBe(invoice.id);
    await api.processInvoice(invoice.id);
    expect((await api.getInvoice(invoice.id)).status).toBe("NEEDS_REVIEW");
    expect((await api.getMetrics(range)).purchase).toBe("1100.00");
    expect((await api.getMetrics(range)).pending).toBe(2);
  });
  it("interrupted work becomes retryable on reload", async () => {
    const storage = new MemoryStorage();
    const api = new MockTransport(storage, 0);
    const invoice = await api.createSample("upload-2");
    const reload = new MockTransport(storage, 0);
    expect((await reload.getInvoice(invoice.id)).status).toBe("INTERRUPTED");
    await reload.processInvoice(invoice.id);
    expect((await reload.getInvoice(invoice.id)).status).toBe("NEEDS_REVIEW");
  });
  it("reset invalidates in-flight writes", async () => {
    const api = new MockTransport(undefined, 5);
    const x = await api.getInvoice("INV-DEMO-001");
    const promise = api.approveInvoice(command(x));
    await api.reset();
    await expect(promise).rejects.toMatchObject({ code: "RESET_INTERRUPTED" });
    expect((await api.getMetrics(range)).purchase).toBe("1100.00");
  });
  it("search, filter and pagination return consistent counts", async () => {
    const api = new MockTransport(undefined, 0);
    const result = await api.listInvoices({
      from: "2026-10-03",
      to: range.to,
      page: 2,
      pageSize: 8,
    });
    expect(result.total).toBe(18);
    expect(result.items).toHaveLength(8);
    const search = await api.listInvoices({
      ...range,
      page: 1,
      pageSize: 8,
      search: "INV-DEMO-001",
    });
    expect(search.total).toBe(1);
  });
  it("invalid storage requires explicit reset and is not overwritten silently", async () => {
    const storage = new MemoryStorage();
    storage.value = "broken";
    const api = new MockTransport(storage, 0);
    expect(api.persistence()).toBe("invalid");
    await expect(
      api.saveInvoice(command(sampleInvoice())),
    ).rejects.toMatchObject({ code: "STORAGE_INVALID" });
    expect(storage.value).toBe("broken");
    await api.reset();
    expect(api.persistence()).toBe("saved");
    expect(JSON.parse(storage.getItem()!).schemaVersion).toBe(1);
    expect(STORAGE_KEY).toBe("primebites.demo.v1");
  });
  it("quota failure preserves a usable session and reports the limitation", async () => {
    const api = new MockTransport(
      {
        getItem: () => null,
        setItem: () => {
          throw Error("quota");
        },
      },
      0,
    );
    await api.approveInvoice(command(sampleInvoice()));
    expect(api.persistence()).toBe("session");
    expect((await api.getMetrics(range)).purchase).toBe("1600.00");
  });
});
