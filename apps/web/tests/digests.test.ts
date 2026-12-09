import { describe, it, expect } from "vitest";
import { MockTransport, STORAGE_KEY } from "../src/mocks/transport";
import { seed } from "../src/mocks/seed";
import { createDigest } from "../src/domain/digests";
import { cents, invoiceAmount } from "../src/domain/rules";
import { posAmount } from "../src/domain/pos";
import type { Store } from "../src/domain/types";
const date = "2026-12-01",
  range = { from: date, to: date };
function setup(state: Store = seed(), delay = 0) {
  const map = new Map([[STORAGE_KEY, JSON.stringify(state)]]);
  const storage = {
    getItem: (k: string) => map.get(k) || null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
  return { api: new MockTransport(storage, delay), storage };
}
const generate = (api: MockTransport, d = date) =>
  api.generateDigest(d, crypto.randomUUID());
describe("daily digest snapshots", () => {
  it("matches single-day overview and stores traceable immutable source values", async () => {
    const { api } = setup();
    const m = await api.getMetrics(range);
    const d = await generate(api);
    expect(d.metrics).toEqual(m);
    expect(d.sources.invoices.map((i) => i.id)).toContain("INV-DEMO-001");
    expect(d.metrics.purchase).toBe("1100.00");
    expect((await api.getDigest(d.id)).stale).toBe(false);
    expect(d.findings.map((f) => f.code)).toEqual([
      "PENDING_INVOICES",
      "UNCLASSIFIED",
    ]);
    d.sources.invoices[0].total = "1.00";
    d.metrics.purchase = "1.00";
    expect((await api.getDigest(d.id)).digest.metrics.purchase).toBe("1100.00");
  });
  it("approval makes the old digest stale and regeneration adds a version without overwriting", async () => {
    const { api } = setup();
    const old = await generate(api);
    const inv = await api.getInvoice("INV-DEMO-001");
    await api.approveInvoice({
      id: inv.id,
      version: inv.version,
      operationId: "approve",
      draft: inv,
    });
    const before = await api.getDigest(old.id);
    expect(before.stale).toBe(true);
    expect(before.digest.metrics.purchase).toBe("1100.00");
    expect(
      before.digest.sources.invoices.find((i) => i.id === inv.id)!.status,
    ).toBe("NEEDS_REVIEW");
    expect(before.current.invoices.find((i) => i.id === inv.id)!.status).toBe(
      "APPROVED",
    );
    const latest = await generate(api);
    expect(latest.version).toBe(2);
    expect(latest.metrics.purchase).toBe("1600.00");
    expect((await api.getDigest(latest.id)).stale).toBe(false);
    expect((await api.listDigests(date)).map((x) => x.digest.version)).toEqual([
      2, 1,
    ]);
    expect((await api.getDigest(old.id)).digest).toEqual(old);
  });
  it("preserves independent daily versions and ignores unrelated-date changes", async () => {
    const { api } = setup();
    const old = await generate(api);
    await generate(api, "2026-11-30");
    const tx = (await api.getLedger()).transactions.find(
      (t) => t.id === "TX-OUT-58",
    )!;
    await api.saveTransaction({
      id: tx.id,
      version: tx.version,
      operationId: "otherday",
      draft: {
        allocations: [{ categoryId: "food", amount: tx.amount }],
        payments: [],
      },
    });
    expect((await api.getDigest(old.id)).stale).toBe(false);
    expect((await api.listDigests("2026-11-30"))[0].stale).toBe(true);
  });
  it("does not self-invalidate on generation or non-business control changes", async () => {
    const { api } = setup();
    const old = await generate(api);
    await generate(api);
    api.setSyncOutcome("FAILED");
    await api.connectPos();
    expect((await api.getDigest(old.id)).stale).toBe(false);
  });
  it("detects splits and payment changes even when metrics are unchanged", async () => {
    const s = seed();
    s.invoices[0].status = "APPROVED";
    const { api } = setup(s);
    const old = await generate(api);
    const tx = (await api.getLedger()).transactions.find(
      (t) => t.id === "TX-DEMO-001",
    )!;
    await api.saveTransaction({
      id: tx.id,
      version: tx.version,
      operationId: "pay",
      draft: {
        allocations: [
          { categoryId: "food", amount: "300.00" },
          { categoryId: "packaging", amount: "200.00" },
        ],
        payments: [{ invoiceId: "INV-DEMO-001", amount: "300.00" }],
      },
    });
    expect((await api.getDigest(old.id)).stale).toBe(true);
    expect((await generate(api)).metrics).toEqual(old.metrics);
    expect(
      (await api.getDigest(old.id)).digest.sources.transactions.find(
        (t) => t.id === tx.id,
      )!.payments,
    ).toEqual([]);
  });
  it("tracks partial POS sync, recovery and version revisions but ignores identical replay", async () => {
    const { api } = setup();
    const old = await generate(api);
    await api.connectPos();
    api.setSyncOutcome("PARTIAL");
    const run = await api.syncPos("POS-1201", "partial");
    expect((await api.getDigest(old.id)).stale).toBe(true);
    const partial = await generate(api);
    expect(partial.metrics.complete).toBe(false);
    expect(partial.sources.missingPos).toEqual(["POS-1201"]);
    expect(partial.findings.map((f) => f.code)).toContain("INCOMPLETE");
    await api.syncPos("POS-1201", "retry", run.id);
    expect((await api.getDigest(partial.id)).stale).toBe(true);
    const complete = await generate(api);
    await api.syncPos("POS-1201", "replay");
    expect((await api.getDigest(complete.id)).stale).toBe(false);
    await api.syncPos("POS-1201-V2", "revision");
    expect((await api.getDigest(complete.id)).stale).toBe(true);
  });
  it("retains exact source totals for purchases cash and net sales", async () => {
    const { api } = setup();
    await api.connectPos();
    await api.syncPos("POS-1201", "sync");
    const d = await generate(api);
    expect(
      d.sources.invoices
        .filter((i) => i.status === "APPROVED")
        .reduce((n, i) => n + invoiceAmount(i), 0),
    ).toBe(cents(d.metrics.purchase));
    expect(
      d.sources.transactions
        .filter((t) => t.status === "POSTED" && !t.internal)
        .reduce(
          (n, t) => n + cents(t.amount) * (t.direction === "IN" ? 1 : -1),
          0,
        ),
    ).toBe(cents(d.metrics.cash!));
    expect(
      d.sources.days.reduce((n, r) => n + cents(r.sales), 0) +
        d.sources.pos.reduce((n, r) => n + posAmount(r), 0),
    ).toBe(cents(d.metrics.sales!));
  });
  it("makes missing and zero denominators unavailable and uses explicit rule thresholds", () => {
    const missing = createDigest(seed("missingLabor"), date, "m");
    expect(missing.laborRatio).toBeNull();
    expect(missing.findings.map((f) => f.code)).toContain("LABOR_MISSING");
    const empty = createDigest(seed("empty"), date, "e");
    expect(empty.metrics.sales).toBeNull();
    expect(empty.metrics.cash).toBeNull();
    expect(empty.findings.map((f) => f.code)).toContain("INCOMPLETE");
    const zero = seed();
    zero.days.at(-1)!.sales = "0.00";
    const d = createDigest(zero, date, "z");
    expect(d.purchaseRatio).toBeNull();
    expect(d.laborRatio).toBeNull();
    const high = seed();
    high.days.at(-1)!.sales = "1000.00";
    const h = createDigest(high, date, "h");
    expect(h.findings.map((f) => f.code)).toContain("PURCHASE_HIGH");
    expect(h.findings.map((f) => f.code)).toContain("LABOR_HIGH");
  });
  it("deduplicates concurrent identical commands and allocates sequential versions", async () => {
    const { api } = setup();
    const [a, b] = await Promise.all([
      api.generateDigest(date, "same"),
      api.generateDigest(date, "same"),
    ]);
    expect(a.id).toBe(b.id);
    const [c, d] = await Promise.all([generate(api), generate(api)]);
    expect([c.version, d.version].sort()).toEqual([2, 3]);
    expect(await api.listDigests(date)).toHaveLength(3);
  });
  it("failed generation preserves history and allows retry without consuming a version", async () => {
    const { api } = setup();
    await generate(api);
    api.failNextSave();
    await expect(api.generateDigest(date, "retry")).rejects.toMatchObject({
      code: "SAVE_FAILED",
    });
    expect(await api.listDigests(date)).toHaveLength(1);
    expect((await api.generateDigest(date, "retry")).version).toBe(2);
  });
  it("reload preserves versions and old store migration preserves other modules", async () => {
    const legacy = seed();
    delete (legacy as Partial<Store>).digests;
    legacy.invoices[0].status = "APPROVED";
    const { api, storage } = setup(legacy);
    expect((await api.getInvoice("INV-DEMO-001")).status).toBe("APPROVED");
    expect(await api.listDigests(date)).toEqual([]);
    const d = await generate(api);
    const restored = new MockTransport(storage, 0);
    expect(restored.persistence()).toBe("saved");
    expect((await restored.getDigest(d.id)).digest).toEqual(d);
  });
  it("reset clears history and prevents in-flight generation restoring old snapshots", async () => {
    const { api } = setup(seed(), 5);
    const old = await generate(api);
    const pending = generate(api);
    await api.reset();
    await expect(pending).rejects.toMatchObject({ code: "RESET_INTERRUPTED" });
    expect(await api.listDigests(date)).toEqual([]);
    await expect(api.getDigest(old.id)).rejects.toMatchObject({
      code: "DIGEST_NOT_FOUND",
    });
  });
  it("rejects invalid dates rather than silently generating the wrong business day", async () => {
    const { api } = setup();
    await expect(generate(api, "2026-02-30")).rejects.toMatchObject({
      code: "INVALID_DATE",
    });
    await expect(api.listDigests("invalid")).rejects.toMatchObject({
      code: "INVALID_DATE",
    });
  });
});
