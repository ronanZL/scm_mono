import { z } from "zod";
const name = z.string().trim().min(1).max(100);
const code = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{1,40}$/);
const id = z.string().uuid();
export const decimal = z.string().regex(/^(0|[1-9]\d{0,11})(\.\d{1,6})?$/);
const positive = decimal.refine((v) => Number(v) > 0, "必须大于0");
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (v) =>
      !isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v,
    "日期无效",
  );
const base = { code, name, active: z.boolean().default(true) };
export const schemas = {
  warehouses: z
    .object({ ...base, description: z.string().max(500).default("") })
    .strict(),
  units: z.object({ ...base, symbol: z.string().max(20) }).strict(),
  categories: z
    .object({
      ...base,
      freightMethod: z.enum(["amount", "quantity", "weight"]).default("amount"),
    })
    .strict(),
  items: z
    .object({
      ...base,
      unitId: id,
      categoryId: id,
      description: z.string().max(500).default(""),
    })
    .strict(),
  conversions: z
    .object({
      code,
      itemId: id,
      unitId: id,
      factor: positive,
      active: z.boolean().default(true),
    })
    .strict(),
  suppliers: z
    .object({
      ...base,
      contact: z.string().max(100).default(""),
      phone: z.string().max(50).default(""),
      email: z.union([z.literal(""), z.string().email()]).default(""),
    })
    .strict(),
  "supply-scopes": z
    .object({
      code,
      supplierId: id,
      itemId: id,
      active: z.boolean().default(true),
    })
    .strict(),
  agreements: z
    .object({
      supplierId: id,
      itemId: id,
      unitId: id,
      validFrom: day,
      validTo: day,
      priceBasisQuantity: positive,
      priceBasisAmount: positive,
      currency: z.string().regex(/^[A-Z]{3}$/),
      active: z.boolean().default(true),
    })
    .strict()
    .refine((v) => v.validTo >= v.validFrom, "结束日期不能早于开始日期"),
  budgets: z
    .object({
      month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
      currency: z.string().regex(/^[A-Z]{3}$/),
      amount: decimal,
      enabled: z.boolean(),
    })
    .strict(),
};
export type Kind = keyof typeof schemas;
export function parseKind(s: string): Kind {
  return z
    .enum([
      "warehouses",
      "units",
      "categories",
      "items",
      "conversions",
      "suppliers",
      "supply-scopes",
      "agreements",
      "budgets",
    ])
    .parse(s);
}
export const editSchema = z
  .object({ expectedVersion: z.number().int().positive(), data: z.unknown() })
  .strict();
