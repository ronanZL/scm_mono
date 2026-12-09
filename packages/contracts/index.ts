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
