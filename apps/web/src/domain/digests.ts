import type { Store, Digest, DigestSources, DigestFinding } from "./types";
import { metrics, cents, validDate, DomainError } from "./rules";
import { cashSummary } from "./transactions";
import { pendingPos } from "./pos";
export function digestSources(store: Store, date: string): DigestSources {
  if (!validDate(date)) throw new DomainError("INVALID_DATE");
  return structuredClone({
    invoices: store.invoices
      .filter((i) => i.date === date)
      .sort((a, b) => a.id.localeCompare(b.id)),
    transactions: store.transactions
      .filter((t) => t.date === date)
      .sort((a, b) => a.id.localeCompare(b.id)),
    days: store.days.filter((d) => d.date === date),
    pos: store.pos.records
      .filter((r) => r.date === date)
      .sort((a, b) => a.id.localeCompare(b.id)),
    missingPos: pendingPos(store.pos, { from: date, to: date })
      .map((b) => b.id)
      .sort(),
  });
}
export function digestStale(store: Store, digest: Digest) {
  return (
    JSON.stringify(digest.sources) !==
    JSON.stringify(digestSources(store, digest.date))
  );
}
export function createDigest(
  store: Store,
  date: string,
  operationId: string,
): Digest {
  const sources = digestSources(store, date);
  const range = { from: date, to: date };
  const m = metrics(store, range);
  const cash = cashSummary(store, range);
  const ratio = (amount: string | null) =>
    amount !== null && m.sales !== null && cents(m.sales) > 0
      ? Math.round((cents(amount) / cents(m.sales)) * 10000) / 100
      : null;
  const purchaseRatio = ratio(m.purchase),
    laborRatio = ratio(m.labor);
  const findings: DigestFinding[] = [];
  const add = (
    code: DigestFinding["code"],
    source: DigestFinding["source"],
    value = 0,
  ) => findings.push({ code, source, value, severity: "warning" });
  if (!m.complete) add("INCOMPLETE", "sync", sources.missingPos.length);
  if (m.labor === null) add("LABOR_MISSING", "labor");
  if (m.pending) add("PENDING_INVOICES", "pending", m.pending);
  if (cash.unclassified) add("UNCLASSIFIED", "cash", cash.unclassified);
  // Compare raw cents at the thresholds rather than rounded display percentages.
  if (m.sales !== null && cents(m.sales) > 0) {
    if (cents(m.purchase) / cents(m.sales) > 0.35)
      add("PURCHASE_HIGH", "purchase", purchaseRatio!);
    if (m.labor !== null && cents(m.labor) / cents(m.sales) > 0.3)
      add("LABOR_HIGH", "labor", laborRatio!);
  }
  if (m.cash !== null && cents(m.cash) < 0) add("NEGATIVE_CASH", "cash");
  return {
    id: crypto.randomUUID(),
    date,
    version:
      1 +
      Math.max(
        0,
        ...store.digests.filter((d) => d.date === date).map((d) => d.version),
      ),
    operationId,
    generatedAt: new Date().toISOString(),
    dataRevision: store.dataRevision,
    ruleVersion: 1,
    metrics: m,
    purchaseRatio,
    laborRatio,
    unclassified: cash.unclassified,
    pendingIn: cash.pendingIn,
    pendingOut: cash.pendingOut,
    findings,
    sources,
  };
}
