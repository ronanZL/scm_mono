import type { PosState, PosRecord, PosBatch, Store, Range } from "./types";
import { cents, money, inRange } from "./rules";
const order = (
  id: string,
  date: string,
  gross: string,
  discount = "0.00",
  version = 1,
): PosRecord => ({
  id,
  date,
  gross,
  discount,
  version,
  kind: "ORDER",
  status: "COMPLETED",
  tax: "8.00",
  tip: "10.00",
});
const refund = (id: string, date: string, gross: string): PosRecord => ({
  ...order(id, date, gross),
  kind: "REFUND",
  tax: "0.00",
  tip: "0.00",
});
export const posBatches: PosBatch[] = [
  {
    id: "POS-1201",
    zh: "12月1日 · 订单与退款",
    en: "Dec 1 · Orders & refunds",
    from: "2026-12-01",
    to: "2026-12-01",
    shards: [
      {
        id: "orders",
        records: [
          order("MS-ORDER-101", "2026-12-01", "200.00", "20.00"),
          order("MS-ORDER-102", "2026-12-01", "100.00"),
        ],
      },
      {
        id: "refunds",
        records: [refund("MS-REFUND-101", "2026-12-01", "30.00")],
      },
    ],
  },
  {
    id: "POS-1130",
    zh: "11月30日 · 补录批次",
    en: "Nov 30 · Backfill",
    from: "2026-11-30",
    to: "2026-11-30",
    shards: [
      {
        id: "orders",
        records: [
          order("MS-ORDER-201", "2026-11-30", "150.00"),
          {
            ...order("MS-ORDER-CANCEL", "2026-11-30", "99.00"),
            status: "CANCELLED",
          },
        ],
      },
      {
        id: "refunds",
        records: [refund("MS-REFUND-201", "2026-11-30", "10.00")],
      },
    ],
  },
  {
    id: "POS-1201-V2",
    zh: "12月1日 · 订单修订 v2",
    en: "Dec 1 · Order revision v2",
    from: "2026-12-01",
    to: "2026-12-01",
    requires: "POS-1201",
    shards: [
      {
        id: "correction",
        records: [order("MS-ORDER-101", "2026-12-01", "250.00", "20.00", 2)],
      },
    ],
  },
];
export function initialPos(): PosState {
  return {
    connection: "DISCONNECTED",
    nextOutcome: "SUCCESS",
    records: [],
    runs: [],
    completed: {},
  };
}
export function posAmount(r: PosRecord) {
  return r.status === "CANCELLED"
    ? 0
    : (cents(r.gross) - cents(r.discount)) * (r.kind === "REFUND" ? -1 : 1);
}
export function mergePosRecord(
  records: PosRecord[],
  record: PosRecord,
): "inserted" | "updated" | "skipped" {
  const index = records.findIndex((r) => r.id === record.id);
  if (index < 0) {
    records.push(structuredClone(record));
    return "inserted";
  }
  if (records[index].version >= record.version) return "skipped";
  records[index] = structuredClone(record);
  return "updated";
}
export function batchComplete(pos: PosState, batch: PosBatch) {
  return batch.shards.every((s) => pos.completed[batch.id]?.includes(s.id));
}
export function pendingPos(pos: PosState, range: Range) {
  return posBatches.filter(
    (b) =>
      b.from <= range.to &&
      b.to >= range.from &&
      pos.runs.some((r) => r.batchId === b.id) &&
      !batchComplete(pos, b),
  );
}
export function salesDays(store: Store, range: Range) {
  const dates = new Set([
    ...store.days.map((d) => d.date),
    ...store.pos.records.map((r) => r.date),
  ]);
  return [...dates]
    .sort()
    .filter((d) => inRange(d, range))
    .map((date) => {
      const day = store.days.find((d) => d.date === date);
      return {
        date,
        labor: day?.labor ?? null,
        cash: day?.cash ?? "0.00",
        sales: money(
          cents(day?.sales ?? "0.00") +
            store.pos.records
              .filter((r) => r.date === date)
              .reduce((n, r) => n + posAmount(r), 0),
        ),
      };
    });
}
