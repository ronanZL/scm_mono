import { z } from "zod";
import { decimal } from "./schemas";
import { dec } from "./purchase-money";
export const id = z.string().uuid();
export const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (v) =>
      !isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v,
  );
export const positive = decimal.refine((v) => dec(v).gt(0), "必须大于零");
export const version = z.number().int().positive();
export const policySchema = z
  .object({
    expectedVersion: z.number().int().nonnegative(),
    taxInCost: z.boolean(),
    rounding: z.enum(["HALF_UP", "DOWN", "UP", "HALF_EVEN"]),
  })
  .strict();
export const draftSchema = z
  .object({
    supplierId: id,
    warehouseId: id,
    businessDate: day,
    reason: z.string().trim().min(1).max(500),
    attachmentId: id.optional(),
    lines: z
      .array(
        z
          .object({
            itemId: id,
            unitId: id,
            quantity: positive,
            discount: decimal,
            tax: decimal,
            weight: decimal.optional(),
          })
          .strict(),
      )
      .min(1)
      .max(100),
    // Categories with different bases cannot be combined dimensionally. Operator assigns category freight totals explicitly.
    freight: z
      .array(
        z.object({ categoryId: id, amount: decimal, tax: decimal }).strict(),
      )
      .max(100),
  })
  .strict();
export const approvalSchema = z
  .object({ expectedVersion: version, snapshotHash: z.string().length(64) })
  .strict();
export const returnSchema = z
  .object({
    expectedVersion: version,
    businessDate: day,
    reason: z.string().trim().min(1).max(500),
    attachmentId: id,
    lines: z
      .array(z.object({ lineId: id, quantity: positive }).strict())
      .min(1)
      .max(100),
  })
  .strict();
export const cancelSchema = z
  .object({
    expectedVersion: version,
    businessDate: day,
    reason: z.string().trim().min(1).max(500),
    attachmentId: id,
  })
  .strict();
export const paymentSchema = z
  .object({
    expectedVersion: version,
    kind: z.enum(["PAYMENT", "REFUND", "CORRECTION"]),
    amount: positive,
    originalId: id.optional(),
    businessDate: day,
    reason: z.string().trim().min(1).max(500),
    attachmentId: id,
  })
  .strict();
export const invoiceSchema = z
  .object({
    supplierId: id,
    number: z.string().trim().min(1).max(100),
    amount: positive,
    attachmentId: id,
  })
  .strict();
export const linkSchema = z
  .object({ expectedVersion: version, invoiceId: id, amount: positive })
  .strict();
export type Draft = z.infer<typeof draftSchema>;
