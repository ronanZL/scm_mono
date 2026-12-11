export const CAPABILITIES = [
  "masterdata.view",
  "masterdata.manage",
  "prices.view",
  "budget.view",
  "budget.manage",
  "attachments.upload",
  "attachments.view",
  "audit.view",
  "security.manage",
  "purchase.view",
  "purchase.edit",
  "purchase.approve",
  "purchase.backdate",
  "purchase.configure",
  "payments.record",
  "procurement.manage",
  "inventory.view",
  "inventory.edit",
  "inventory.approve",
  "inventory.backdate",
  "pos.view",
  "pos.configure",
  "pos.sync",
  "pos.process",
  "pos.return",
  "planning.view",
  "planning.configure",
  "planning.calculate",
  "planning.confirm",
  "assistant.use",
] as const;
export type Capability = (typeof CAPABILITIES)[number];
export type Resource =
  | "warehouses"
  | "units"
  | "categories"
  | "items"
  | "conversions"
  | "suppliers"
  | "supply-scopes"
  | "agreements"
  | "budgets";
export interface SessionView {
  user: { id: string; email: string; name: string };
  tenant: { id: string; name: string };
  stores: {
    id: string;
    name: string;
    currency: string;
    timeZone: string;
    capabilities: Capability[];
  }[];
  csrfToken: string;
}
export interface ApiError {
  code: string;
  message: string;
  requestId?: string;
  fieldErrors?: unknown;
}
export interface VersionedRecord {
  id: string;
  version: number;
  [key: string]: unknown;
}
export interface ListResult {
  items: VersionedRecord[];
  nextCursor: string | null;
}

// P2 transport values: quantities and monetary values remain decimal strings.
export type PurchaseRecordView = Record<string, unknown> & { id: string };
export type PurchaseDraftInput = {
  supplierId: string;
  warehouseId: string;
  businessDate: string;
  reason: string;
  attachmentId?: string;
  lines: {
    itemId: string;
    unitId: string;
    quantity: string;
    discount: string;
    tax: string;
    weight?: string;
  }[];
  freight: { categoryId: string; amount: string; tax: string }[];
};
export type PurchaseLineSnapshot = {
  name: string;
  quantity: string;
  baseQuantity: string;
  net: string;
  tax: string;
  freight: string;
  freightTax: string;
  payable: string;
  budget: string;
  cost: string;
};
export type PurchaseDetailView = {
  id: string;
  status: string;
  postedAt: string | null;
  version: number;
  supplierId: string;
  businessDate: string;
  currency: string;
  input: PurchaseDraftInput;
  snapshotHash: string;
  snapshot: {
    lines: PurchaseLineSnapshot[];
    payable: string;
    budget: string;
    cost: string;
  };
  lines: (PurchaseRecordView & {
    quantity: string;
    remainingQuantity: string;
    returnedQuantity: string;
    snapshot: PurchaseLineSnapshot;
  })[];
  payable: string;
  netPaid: string;
  outstanding: string;
  refundDue: string;
  missingInvoice: boolean;
  invoiceDifference: string;
  events: PurchaseRecordView[];
  payments: PurchaseRecordView[];
  links: PurchaseRecordView[];
};
export type PurchasePolicyView = { version: number; taxInCost: boolean; rounding: string };
