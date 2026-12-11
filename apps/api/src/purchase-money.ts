import { Prisma } from "@prisma/client";
import { fail } from "./errors";

// Decimal arithmetic throughout; never convert money or quantity to JS Number.
export const D = Prisma.Decimal.clone({ precision: 60 });
export const dec = (v: Prisma.Decimal.Value) => new D(v);
export const modes = {
  HALF_UP: D.ROUND_HALF_UP,
  DOWN: D.ROUND_DOWN,
  UP: D.ROUND_UP,
  HALF_EVEN: D.ROUND_HALF_EVEN,
} as const;
export type Rounding = keyof typeof modes;
export function precision(currency: string) {
  return (
    new Intl.NumberFormat("en", {
      style: "currency",
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 2
  );
}
export function money(
  v: Prisma.Decimal.Value,
  currency: string,
  rounding: Rounding,
) {
  const n = dec(v).toDecimalPlaces(precision(currency), modes[rounding]);
  if (n.abs().gte("1000000000000000000"))
    fail("AMOUNT_OVERFLOW", "金额超出允许范围");
  return n;
}
export function exactAmount(v: string, currency: string) {
  if (dec(v).decimalPlaces() > precision(currency))
    fail("AMOUNT_PRECISION", "金额超出币种精度");
  return dec(v);
}
export function allocate(
  total: Prisma.Decimal,
  weights: Prisma.Decimal[],
  currency: string,
  rounding: Rounding,
) {
  const sum = weights.reduce((a, b) => a.plus(b), dec(0));
  if (total.isZero()) return weights.map(() => dec(0));
  if (sum.lte(0)) fail("INVALID_ALLOCATION", "运费分摊基数必须大于零");
  const values = weights.map((w) =>
    money(total.mul(w).div(sum), currency, rounding),
  );
  // Stable draft line order resolves ties; snapshot preserves the order.
  const largest = weights.reduce(
    (best, w, i) => (w.gt(weights[best]) ? i : best),
    0,
  );
  values[largest] = values[largest].plus(
    total.minus(values.reduce((a, b) => a.plus(b), dec(0))),
  );
  if (values.some((v) => v.lt(0)))
    fail("INVALID_ALLOCATION", "小额运费舍入产生负数，请合并行或调整舍入方式");
  return values;
}
