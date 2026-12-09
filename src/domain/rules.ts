import { salesDays, pendingPos } from "./pos";
import { cashSummary } from "./transactions";
import {
  categories,
  vendors,
  type Invoice,
  type InvoiceDraft,
  type Money,
  type Range,
  type Store,
  type Metrics,
} from "./types";
export class DomainError extends Error {
  constructor(
    public code: string,
    public fieldErrors: Record<string, string> = {},
  ) {
    super(code);
  }
}
export function cents(value: Money): number {
  if (!/^-?\d{1,12}\.\d{2}$/.test(value))
    throw new DomainError("INVALID_MONEY");
  const negative = value.startsWith("-");
  const [whole, fraction] = value.replace("-", "").split(".");
  const result = Number(whole) * 100 + Number(fraction);
  if (!Number.isSafeInteger(result)) throw new DomainError("INVALID_MONEY");
  return negative ? -result : result;
}
export function money(value: number): Money {
  if (!Number.isSafeInteger(value)) throw new DomainError("INVALID_MONEY");
  return `${value < 0 ? "-" : ""}${Math.floor(Math.abs(value) / 100)}.${String(Math.abs(value) % 100).padStart(2, "0")}`;
}
export function sum(values: Money[]) {
  return money(values.reduce((a, b) => a + cents(b), 0));
}
export function validDate(value: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) &&
    new Date(value + "T00:00:00Z").toISOString().slice(0, 10) === value
  );
}
export function inRange(date: string, range: Range) {
  return date >= range.from && date <= range.to;
}
export function assertRange(range: Range) {
  if (!validDate(range.from) || !validDate(range.to) || range.from > range.to)
    throw new DomainError("INVALID_RANGE");
}
export function validateDraft(draft: InvoiceDraft): void {
  const fields: Record<string, string> = {};
  if (!draft.number.trim() || draft.number.length > 80)
    fields.number = "REQUIRED";
  if (!validDate(draft.date)) fields.date = "INVALID_DATE";
  if (!vendors.some((x) => x.id === draft.vendorId))
    fields.vendorId = "REQUIRED";
  let total = 0;
  try {
    total = cents(draft.total);
    if (total <= 0) fields.total = "POSITIVE_AMOUNT";
  } catch {
    fields.total = "INVALID_MONEY";
  }
  if (!draft.lines.length) fields.lines = "REQUIRED";
  let lineTotal = 0;
  draft.lines.forEach((line, i) => {
    if (!line.description.trim()) fields[`lines.${i}.description`] = "REQUIRED";
    if (!categories.some((x) => x.id === line.categoryId))
      fields[`lines.${i}.categoryId`] = "REQUIRED";
    try {
      const n = cents(line.amount);
      if (n <= 0) fields[`lines.${i}.amount`] = "POSITIVE_AMOUNT";
      lineTotal += n;
    } catch {
      fields[`lines.${i}.amount`] = "INVALID_MONEY";
    }
  });
  if (lineTotal !== total) fields.lines = "AMOUNT_MISMATCH";
  if (Object.keys(fields).length)
    throw new DomainError("VALIDATION_ERROR", fields);
}
export function approvedInvoices(store: Store, range: Range) {
  assertRange(range);
  return store.invoices.filter(
    (x) => x.status === "APPROVED" && inRange(x.date, range),
  );
}
export function invoiceAmount(invoice: Invoice) {
  return cents(invoice.total) * (invoice.type === "CREDIT" ? -1 : 1);
}
export function metrics(store: Store, range: Range): Metrics {
  const approved = approvedInvoices(store, range);
  const days = store.days.filter((x) => inRange(x.date, range));
  const sales = salesDays(store, range);
  const expected =
    Math.round((Date.parse(range.to) - Date.parse(range.from)) / 86400000) + 1;
  return {
    purchase: money(approved.reduce((n, x) => n + invoiceAmount(x), 0)),
    sales: sales.length ? sum(sales.map((x) => x.sales)) : null,
    labor:
      days.length && days.every((x) => x.labor !== null)
        ? sum(days.map((x) => x.labor!))
        : null,
    cash: days.length ? cashSummary(store, range).net : null,
    pending: store.invoices.filter(
      (x) => x.status === "NEEDS_REVIEW" && inRange(x.date, range),
    ).length,
    approved: approved.length,
    complete:
      days.length === expected && pendingPos(store.pos, range).length === 0,
  };
}
export function breakdown(
  store: Store,
  range: Range,
  dimension: "category" | "vendor",
) {
  const result: Record<string, number> = {};
  approvedInvoices(store, range).forEach((x) => {
    if (dimension === "vendor")
      result[x.vendorId] = (result[x.vendorId] || 0) + invoiceAmount(x);
    else
      x.lines.forEach((line) => {
        result[line.categoryId] =
          (result[line.categoryId] || 0) +
          cents(line.amount) * (x.type === "CREDIT" ? -1 : 1);
      });
  });
  return Object.entries(result)
    .map(([id, n]) => ({ id, amount: money(n) }))
    .sort((a, b) => cents(b.amount) - cents(a.amount));
}
