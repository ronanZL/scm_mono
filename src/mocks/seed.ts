import { initialPos } from "../domain/pos";
import { transactionSeed } from "../domain/transactions";
import {
  DEMO_DATE,
  LOCATION_ID,
  type Store,
  type Invoice,
} from "../domain/types";
import { money } from "../domain/rules";
export function sampleInvoice(id = "INV-DEMO-001"): Invoice {
  return {
    id,
    locationId: LOCATION_ID,
    vendorId: "harvest",
    number: id,
    date: DEMO_DATE,
    type: "INVOICE",
    total: "500.00",
    status: "NEEDS_REVIEW",
    version: 1,
    documentId: "doc-" + id,
    lines: [
      {
        id: id + "-1",
        description: "Fresh produce / 新鲜蔬菜",
        amount: "300.00",
        categoryId: "food",
      },
      {
        id: id + "-2",
        description: "Takeaway containers / 外带餐盒",
        amount: "200.00",
        categoryId: "packaging",
      },
    ],
  };
}
export function seed(scenario: Store["scenario"] = "standard"): Store {
  const first = sampleInvoice();
  const invoices: Invoice[] = [
    first,
    ...Array.from({ length: 17 }, (_, i) => {
      const item = sampleInvoice(`INV-DEMO-${String(i + 2).padStart(3, "0")}`);
      const amount =
        i === 0 ? "1200.00" : i === 1 ? "100.00" : money(18000 + i * 1700);
      return {
        ...item,
        date:
          i < 3
            ? DEMO_DATE
            : `2026-11-${String(30 - Math.floor((i - 3) / 2)).padStart(2, "0")}`,
        vendorId: i % 2 ? "ocean" : "paper",
        status: i === 2 ? "FAILED" : i === 3 ? "NEEDS_REVIEW" : "APPROVED",
        type: i === 1 ? "CREDIT" : "INVOICE",
        total: amount,
        lines: [
          {
            id: item.id + "-1",
            description:
              i === 1
                ? "Returned produce / 退货抵扣"
                : "Restaurant supplies / 门店采购",
            amount,
            categoryId: i % 2 ? "food" : "packaging",
          },
        ],
      } as Invoice;
    }),
  ];
  const days = Array.from({ length: 60 }, (_, i) => {
    const date = new Date(Date.UTC(2026, 9, 3 + i)).toISOString().slice(0, 10);
    return {
      date,
      sales: money(350000 + (i % 7) * 38000),
      labor: scenario === "missingLabor" ? null : money(90000 + (i % 7) * 6000),
      cash: money(210000 + (i % 5) * 13000),
    };
  });
  return {
    digests: [],
    pos: initialPos(),
    schemaVersion: 1,
    seedVersion: 1,
    dataRevision: 0,
    scenario,
    invoices: scenario === "empty" ? [] : invoices,
    documents: invoices.map((x) => ({
      id: x.documentId,
      asset: "/demo-assets/" + x.id + ".svg",
      isSample: true,
    })),
    days: scenario === "empty" ? [] : days,
    transactions: transactionSeed(scenario === "empty" ? [] : days),
    transactionEvents: [],
    events: [],
    applied: [],
  };
}
