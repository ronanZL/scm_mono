import {
  cashCategories,
  type Transaction,
  type TransactionDraft,
  type Store,
  type Range,
  type Daily,
} from "./types";
import { cents, money, sum, DomainError, inRange, assertRange } from "./rules";
export function transactionSeed(days: Daily[]): Transaction[] {
  const rows: Transaction[] = days.flatMap((day, i) => [
    {
      id: day.date === "2026-12-01" ? "TX-DEMO-001" : `TX-OUT-${i}`,
      date: day.date,
      description: "Supplier payment / 供应商付款",
      vendorId: day.date === "2026-12-01" ? "harvest" : "paper",
      direction: "OUT",
      status: "POSTED",
      internal: false,
      amount: "500.00",
      version: 1,
      allocations: [{ categoryId: "unclassified", amount: "500.00" }],
      payments: [],
    },
    {
      id: `TX-IN-${i}`,
      date: day.date,
      description: "Card settlement / 刷卡结算",
      direction: "IN",
      status: "POSTED",
      internal: false,
      amount: money(cents(day.cash) + 50000),
      version: 1,
      allocations: [
        { categoryId: "sales", amount: money(cents(day.cash) + 50000) },
      ],
      payments: [],
    },
  ]);
  if (days.length)
    rows.push(
      {
        id: "TX-PENDING-001",
        date: "2026-12-01",
        description: "Pending supplier payment / 待入账采购付款",
        vendorId: "paper",
        direction: "OUT",
        status: "PENDING",
        internal: false,
        amount: "240.00",
        version: 1,
        allocations: [{ categoryId: "unclassified", amount: "240.00" }],
        payments: [],
      },
      ...(["IN", "OUT"] as const).map((direction) => ({
        id: `TX-TRANSFER-${direction}`,
        date: "2026-12-01",
        description: "Internal transfer / 内部转账",
        direction,
        status: "POSTED" as const,
        internal: true,
        amount: "1000.00",
        version: 1,
        allocations: [{ categoryId: "other", amount: "1000.00" }],
        payments: [],
      })),
    );
  return rows;
}
export function invoicePaid(
  store: Pick<Store, "transactions">,
  invoiceId: string,
  except?: string,
) {
  return store.transactions
    .filter((x) => x.id !== except)
    .reduce(
      (n, x) =>
        n +
        x.payments
          .filter((p) => p.invoiceId === invoiceId)
          .reduce((a, p) => a + cents(p.amount), 0),
      0,
    );
}
export function validateTransaction(
  store: Pick<Store, "transactions" | "invoices">,
  tx: Transaction,
  draft: TransactionDraft,
) {
  if (
    !draft.allocations.length ||
    draft.allocations.some(
      (a) => !cashCategories.some((c) => c.id === a.categoryId),
    )
  )
    throw new DomainError("TX_CATEGORY");
  if (draft.allocations.some((a) => cents(a.amount) <= 0))
    throw new DomainError("POSITIVE_AMOUNT");
  if (sum(draft.allocations.map((a) => a.amount)) !== money(cents(tx.amount)))
    throw new DomainError("TX_SPLIT");
  if (
    new Set(draft.payments.map((p) => p.invoiceId)).size !==
    draft.payments.length
  )
    throw new DomainError("TX_DUPLICATE");
  if (
    draft.payments.length &&
    (tx.status !== "POSTED" || tx.direction !== "OUT" || tx.internal)
  )
    throw new DomainError("TX_INELIGIBLE");
  let paid = 0;
  for (const p of draft.payments) {
    const invoice = store.invoices.find((i) => i.id === p.invoiceId);
    if (
      !invoice ||
      invoice.status !== "APPROVED" ||
      invoice.type !== "INVOICE" ||
      invoice.vendorId !== tx.vendorId
    )
      throw new DomainError("TX_INVOICE");
    const amount = cents(p.amount);
    if (amount <= 0) throw new DomainError("POSITIVE_AMOUNT");
    if (amount + invoicePaid(store, p.invoiceId, tx.id) > cents(invoice.total))
      throw new DomainError("TX_INVOICE_LIMIT");
    paid += amount;
  }
  if (paid > cents(tx.amount)) throw new DomainError("TX_PAYMENT_LIMIT");
}
export function cashSummary(store: Pick<Store, "transactions">, range: Range) {
  assertRange(range);
  const rows = store.transactions.filter((x) => inRange(x.date, range));
  const posted = rows.filter((x) => x.status === "POSTED" && !x.internal);
  const amounts = (direction: "IN" | "OUT", status: "POSTED" | "PENDING") =>
    sum(
      rows
        .filter(
          (x) =>
            !x.internal && x.direction === direction && x.status === status,
        )
        .map((x) => x.amount),
    );
  const incoming = amounts("IN", "POSTED"),
    outgoing = amounts("OUT", "POSTED");
  const byCategory: Record<string, number> = {};
  for (const tx of posted.filter((x) => x.direction === "OUT"))
    for (const a of tx.allocations)
      byCategory[a.categoryId] =
        (byCategory[a.categoryId] || 0) + cents(a.amount);
  return {
    incoming,
    outgoing,
    net: money(cents(incoming) - cents(outgoing)),
    pendingIn: amounts("IN", "PENDING"),
    pendingOut: amounts("OUT", "PENDING"),
    unclassified: posted.filter((x) =>
      x.allocations.some((a) => a.categoryId === "unclassified"),
    ).length,
    categories: Object.entries(byCategory).map(([id, amount]) => ({
      id,
      amount: money(amount),
    })),
  };
}
