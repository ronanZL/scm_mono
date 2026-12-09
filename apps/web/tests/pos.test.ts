import { describe, it, expect } from "vitest";
import { MockTransport, STORAGE_KEY } from "../src/mocks/transport";
import { seed } from "../src/mocks/seed";
import { cents, money } from "../src/domain/rules";
import {
  batchComplete,
  posBatches,
  posAmount,
  mergePosRecord,
} from "../src/domain/pos";
import type { Store } from "../src/domain/types";
const range = { from: "2026-12-01", to: "2026-12-01" };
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
const sync = (api: MockTransport, batch = "POS-1201", retry?: string) =>
  api.syncPos(batch, crypto.randomUUID(), retry);
describe("MenuSifu mock sync", () => {
  it("requires a mock connection and exposes connecting state", async () => {
    const { api } = setup(seed(), 5);
    await expect(sync(api)).rejects.toMatchObject({
      code: "SYNC_DISCONNECTED",
    });
    const connect = api.connectPos();
    expect((await api.getPos()).connection).toBe("CONNECTING");
    await connect;
    expect((await api.getPos()).connection).toBe("CONNECTED");
  });
  it("syncs gross less discounts and refunds without changing purchases cash or labor", async () => {
    const { api } = setup();
    await api.connectPos();
    const before = await api.getMetrics(range);
    const run = await sync(api);
    const after = await api.getMetrics(range);
    expect(run.status).toBe("SUCCEEDED");
    expect(cents(after.sales!) - cents(before.sales!)).toBe(25000);
    expect(after.purchase).toBe(before.purchase);
    expect(after.cash).toBe(before.cash);
    expect(after.labor).toBe(before.labor);
    expect(after.complete).toBe(true);
    const sources = await api.getSalesSources(range);
    expect(
      money(
        sources.baseline.reduce((n, d) => n + cents(d.sales), 0) +
          sources.records.reduce((n, r) => n + posAmount(r), 0),
      ),
    ).toBe(after.sales);
    expect((await api.getDays(range))[0].sales).toBe(after.sales);
  });
  it("total failure writes no sales and retry fills the missing shards", async () => {
    const { api } = setup();
    await api.connectPos();
    const before = await api.getMetrics(range);
    api.setSyncOutcome("FAILED");
    const failed = await sync(api);
    expect(failed.status).toBe("FAILED");
    expect((await api.getMetrics(range)).sales).toBe(before.sales);
    expect((await api.getMetrics(range)).complete).toBe(false);
    expect((await api.getPos()).records).toHaveLength(0);
    expect((await api.getPos()).nextOutcome).toBe("SUCCESS");
    expect((await sync(api, "POS-1201", failed.id)).shards).toHaveLength(2);
    expect((await api.getMetrics(range)).complete).toBe(true);
  });
  it("partial success commits orders only, then retries refunds only", async () => {
    const { api } = setup();
    await api.connectPos();
    const before = (await api.getMetrics(range)).sales!;
    api.setSyncOutcome("PARTIAL");
    const partial = await sync(api);
    expect(partial.status).toBe("PARTIAL");
    expect(cents((await api.getMetrics(range)).sales!) - cents(before)).toBe(
      28000,
    );
    expect((await api.getMetrics(range)).complete).toBe(false);
    const retried = await sync(api, "POS-1201", partial.id);
    expect(retried.parentId).toBe(partial.id);
    expect(retried.shards.map((s) => s.id)).toEqual(["refunds"]);
    expect(cents((await api.getMetrics(range)).sales!) - cents(before)).toBe(
      25000,
    );
    expect(
      (await api.getPos()).runs.find((r) => r.id === partial.id)!.status,
    ).toBe("PARTIAL");
    await expect(sync(api, "POS-1201", partial.id)).rejects.toMatchObject({
      code: "SYNC_COMPLETE",
    });
  });
  it("single missing shard plus partial injection is failure, never fake partial success", async () => {
    const { api } = setup();
    await api.connectPos();
    api.setSyncOutcome("PARTIAL");
    const r = await sync(api);
    api.setSyncOutcome("PARTIAL");
    const retry = await sync(api, "POS-1201", r.id);
    expect(retry.status).toBe("FAILED");
    expect(retry.shards).toHaveLength(1);
    await sync(api, "POS-1201", retry.id);
    expect(batchComplete(await api.getPos(), posBatches[0])).toBe(true);
  });
  it("replays are idempotent and corrected versions replace rather than add", async () => {
    const { api } = setup();
    await api.connectPos();
    await expect(sync(api, "POS-1201-V2")).rejects.toMatchObject({
      code: "SYNC_DEPENDENCY",
    });
    await sync(api);
    const baseline = await api.getMetrics(range);
    const replay = await sync(api);
    expect(replay.shards.reduce((n, s) => n + s.skipped, 0)).toBe(3);
    expect(await api.getMetrics(range)).toEqual(baseline);
    const correction = await sync(api, "POS-1201-V2");
    expect(correction.shards[0].updated).toBe(1);
    expect(
      cents((await api.getMetrics(range)).sales!) - cents(baseline.sales!),
    ).toBe(5000);
    await sync(api);
    expect(
      cents((await api.getMetrics(range)).sales!) - cents(baseline.sales!),
    ).toBe(5000);
    expect((await api.getPos()).records).toHaveLength(3);
  });
  it("blocks overlapping requests and deduplicates the same operation", async () => {
    const { api } = setup(seed(), 5);
    await api.connectPos();
    const first = api.syncPos("POS-1201", "same");
    const duplicate = await api.syncPos("POS-1201", "same");
    expect(duplicate.status).toBe("RUNNING");
    await expect(sync(api)).rejects.toMatchObject({ code: "SYNC_BUSY" });
    await first;
    expect((await api.getPos()).runs).toHaveLength(1);
  });
  it("handles cancelled orders and refunds on their own dates", async () => {
    const { api } = setup();
    await api.connectPos();
    const yesterday = { from: "2026-11-30", to: "2026-11-30" };
    const today = await api.getMetrics(range);
    const before = (await api.getMetrics(yesterday)).sales!;
    await sync(api, "POS-1130");
    expect(
      cents((await api.getMetrics(yesterday)).sales!) - cents(before),
    ).toBe(14000);
    expect(await api.getMetrics(range)).toEqual(today);
  });
  it("keeps committed shards after interruption and retries only unfinished shards", async () => {
    const { api, storage } = setup();
    await api.connectPos();
    api.setSyncOutcome("PARTIAL");
    await sync(api);
    const saved = JSON.parse(storage.getItem(STORAGE_KEY)!) as Store;
    saved.pos.runs[0].status = "RUNNING";
    saved.pos.runs[0].shards[1].status = "PENDING";
    const recovered = setup(saved).api;
    const pos = await recovered.getPos();
    expect(pos.runs[0].status).toBe("INTERRUPTED");
    expect(pos.records).toHaveLength(2);
    expect(
      (await sync(recovered, "POS-1201", pos.runs[0].id)).shards.map(
        (s) => s.id,
      ),
    ).toEqual(["refunds"]);
  });
  it("reset invalidates an in-flight sync and clears sync state", async () => {
    const { api } = setup(seed(), 5);
    await api.connectPos();
    const pending = sync(api);
    await api.reset();
    await expect(pending).rejects.toMatchObject({ code: "RESET_INTERRUPTED" });
    expect((await api.getPos()).runs).toEqual([]);
    expect((await api.getPos()).connection).toBe("DISCONNECTED");
  });
  it("migrates existing data and preserves sync records through reload", async () => {
    const legacy = seed();
    legacy.invoices[0].status = "APPROVED";
    delete (legacy as Partial<Store>).pos;
    const { api, storage } = setup(legacy);
    expect((await api.getInvoice("INV-DEMO-001")).status).toBe("APPROVED");
    await api.connectPos();
    await sync(api);
    const restored = new MockTransport(storage, 0);
    expect(restored.persistence()).toBe("saved");
    expect((await restored.getPos()).records).toHaveLength(3);
    expect(await restored.getMetrics(range)).toEqual(
      await api.getMetrics(range),
    );
  });
  it("does not downgrade record versions or mark covered data missing after a replay failure", async () => {
    const records = structuredClone(posBatches[2].shards[0].records);
    expect(mergePosRecord(records, posBatches[0].shards[0].records[0])).toBe(
      "skipped",
    );
    const { api } = setup();
    await api.connectPos();
    await sync(api);
    api.setSyncOutcome("FAILED");
    await sync(api);
    expect((await api.getMetrics(range)).complete).toBe(true);
  });
});
