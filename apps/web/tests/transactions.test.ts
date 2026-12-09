import { describe, it, expect } from "vitest";
import { MockTransport, STORAGE_KEY } from "../src/mocks/transport";
import { seed, sampleInvoice } from "../src/mocks/seed";
import { cashSummary } from "../src/domain/transactions";
import { metrics } from "../src/domain/rules";
import type { Store, TransactionDraft } from "../src/domain/types";
const range = { from: "2026-12-01", to: "2026-12-01" };
function setup(state: Store = seed()) {
  const records = new Map([[STORAGE_KEY, JSON.stringify(state)]]);
  const storage = {
    getItem: (key: string) => records.get(key) || null,
    setItem: (key: string, value: string) => {
      records.set(key, value);
    },
  };
  return { api: new MockTransport(storage, 0), storage };
}
async function command(
  api: MockTransport,
  draft: TransactionDraft,
  id = "TX-DEMO-001",
  operationId = crypto.randomUUID(),
) {
  const tx = (await api.getLedger()).transactions.find((x) => x.id === id)!;
  return { id, version: tx.version, operationId, draft };
}
const split = {
  allocations: [
    { categoryId: "food", amount: "300.00" },
    { categoryId: "packaging", amount: "200.00" },
  ],
  payments: [],
};
describe("transaction workflow", () => {
  it("derives cash from posted external flows and keeps the old sample baseline", () => {
    const s = seed();
    const c = cashSummary(s, range);
    expect(c.net).toBe(s.days.at(-1)!.cash);
    expect(c.pendingOut).toBe("240.00");
    expect(c.outgoing).toBe("500.00");
    expect(metrics(s, range).cash).toBe(c.net);
    expect(c.unclassified).toBe(1);
  });
  it("splits atomically, updates categories and preserves cash/purchase metrics", async () => {
    const { api } = setup();
    const before = await api.getMetrics(range);
    await api.saveTransaction(await command(api, split));
    const summary = cashSummary(await api.getLedger(), range);
    expect(summary.categories).toEqual([
      { id: "food", amount: "300.00" },
      { id: "packaging", amount: "200.00" },
    ]);
    expect(summary.unclassified).toBe(0);
    expect(await api.getMetrics(range)).toEqual(before);
  });
  it("rejects mismatches, zero, negative, excess precision and unknown categories without writes", async () => {
    const { api } = setup();
    for (const allocations of [
      [{ categoryId: "food", amount: "499.99" }],
      [
        { categoryId: "food", amount: "0.00" },
        { categoryId: "food", amount: "500.00" },
      ],
      [
        { categoryId: "food", amount: "-1.00" },
        { categoryId: "food", amount: "501.00" },
      ],
      [{ categoryId: "food", amount: "500.001" }],
      [{ categoryId: "invalid", amount: "500.00" }],
    ]) {
      await expect(
        api.saveTransaction(await command(api, { allocations, payments: [] })),
      ).rejects.toThrow();
    }
    expect((await api.getLedger()).events).toHaveLength(0);
  });
  it("supports partial payments, unlinking, idempotent retries and reload persistence", async () => {
    const s = seed();
    s.invoices[0].status = "APPROVED";
    const { api, storage } = setup(s);
    const c = await command(api, {
      ...split,
      payments: [{ invoiceId: s.invoices[0].id, amount: "300.00" }],
    });
    const baseline = await api.getMetrics(range);
    await api.saveTransaction(c);
    await api.saveTransaction(c);
    expect((await api.getLedger()).events).toHaveLength(1);
    const restored = new MockTransport(storage, 0);
    expect(
      (await restored.getLedger()).transactions.find((x) => x.id === c.id)!
        .payments[0].amount,
    ).toBe("300.00");
    expect(await api.getMetrics(range)).toEqual(baseline);
    await api.saveTransaction(await command(api, split));
    expect(
      (await api.getLedger()).transactions.find((x) => x.id === c.id)!.payments,
    ).toEqual([]);
  });
  it("rejects unapproved, credit and cross-vendor invoices", async () => {
    const { api } = setup();
    for (const invoiceId of ["INV-DEMO-001", "INV-DEMO-002", "INV-DEMO-003"])
      await expect(
        api.saveTransaction(
          await command(api, {
            ...split,
            payments: [{ invoiceId, amount: "100.00" }],
          }),
        ),
      ).rejects.toMatchObject({ code: "TX_INVOICE" });
  });
  it("rejects payments on pending, internal and incoming rows", async () => {
    const { api } = setup();
    for (const id of ["TX-PENDING-001", "TX-TRANSFER-OUT", "TX-IN-59"]) {
      const tx = (await api.getLedger()).transactions.find((x) => x.id === id)!;
      await expect(
        api.saveTransaction(
          await command(
            api,
            {
              allocations: tx.allocations,
              payments: [{ invoiceId: "INV-DEMO-002", amount: "1.00" }],
            },
            id,
          ),
        ),
      ).rejects.toMatchObject({ code: "TX_INELIGIBLE" });
    }
  });
  it("enforces invoice outstanding limits across multiple transactions and versions", async () => {
    const s = seed();
    s.invoices[0].status = "APPROVED";
    s.transactions.push({
      ...structuredClone(s.transactions.find((x) => x.id === "TX-DEMO-001")!),
      id: "TX-SECOND",
    });
    const { api } = setup(s);
    const make = async (id: string, amount: string) =>
      command(
        api,
        { ...split, payments: [{ invoiceId: "INV-DEMO-001", amount }] },
        id,
      );
    const a = await make("TX-DEMO-001", "300.00"),
      b = await make("TX-SECOND", "300.00");
    const results = await Promise.allSettled([
      api.saveTransaction(a),
      api.saveTransaction(b),
    ]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    await expect(
      api.saveTransaction({ ...a, operationId: "stale" }),
    ).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    await api.saveTransaction(await make("TX-SECOND", "200.00"));
  });
  it("allows multiple invoices but enforces payment-side limit and duplicate IDs", async () => {
    const s = seed();
    s.invoices[0].status = "APPROVED";
    const other = sampleInvoice("INV-SECOND");
    other.status = "APPROVED";
    s.invoices.push(other);
    const { api } = setup(s);
    await expect(
      api.saveTransaction(
        await command(api, {
          ...split,
          payments: [
            { invoiceId: "INV-DEMO-001", amount: "300.00" },
            { invoiceId: "INV-SECOND", amount: "300.00" },
          ],
        }),
      ),
    ).rejects.toMatchObject({ code: "TX_PAYMENT_LIMIT" });
    await expect(
      api.saveTransaction(
        await command(api, {
          ...split,
          payments: [
            { invoiceId: "INV-DEMO-001", amount: "100.00" },
            { invoiceId: "INV-DEMO-001", amount: "100.00" },
          ],
        }),
      ),
    ).rejects.toMatchObject({ code: "TX_DUPLICATE" });
    await api.saveTransaction(
      await command(api, {
        ...split,
        payments: [
          { invoiceId: "INV-DEMO-001", amount: "300.00" },
          { invoiceId: "INV-SECOND", amount: "200.00" },
        ],
      }),
    );
  });
  it("retains saved state on injected failure and supports retry", async () => {
    const { api } = setup();
    const c = await command(api, split);
    api.failNextSave();
    await expect(api.saveTransaction(c)).rejects.toMatchObject({
      code: "SAVE_FAILED",
    });
    expect((await api.getLedger()).events).toHaveLength(0);
    await api.saveTransaction(c);
    expect((await api.getLedger()).events).toHaveLength(1);
  });
  it("migrates existing invoice modifications without resetting data", async () => {
    const original = seed();
    original.invoices[0].status = "APPROVED";
    original.dataRevision = 12;
    const legacy: Partial<Store> = structuredClone(original);
    delete legacy.transactions;
    delete legacy.transactionEvents;
    const { api } = setup(legacy as Store);
    expect(api.persistence()).toBe("saved");
    expect((await api.getInvoice("INV-DEMO-001")).status).toBe("APPROVED");
    expect(api.revision()).toBe(12);
    expect((await api.getLedger()).transactions.length).toBeGreaterThan(100);
  });
  it("reset clears transaction edits and interrupts pending writes", async () => {
    const { api } = setup();
    const c = await command(api, split);
    const saving = api.saveTransaction(c);
    await api.reset();
    await expect(saving).rejects.toMatchObject({ code: "RESET_INTERRUPTED" });
    expect((await api.getLedger()).events).toHaveLength(0);
    await api.reset("empty");
    expect((await api.getLedger()).transactions).toEqual([]);
    expect((await api.getMetrics(range)).cash).toBeNull();
  });
});
