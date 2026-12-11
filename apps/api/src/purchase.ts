import {
  Body,
  Controller,
  Get,
  Injectable,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { Access, AuthGuard, AuthRequest, hash, Principal } from "./auth";
import { InventoryEngine } from "./inventory-engine";
import { Database } from "./database";
import { fail } from "./errors";
import { MasterService } from "./master";
import { allocate, dec, exactAmount, money, Rounding } from "./purchase-money";
import {
  approvalSchema,
  cancelSchema,
  day,
  Draft,
  draftSchema,
  invoiceSchema,
  linkSchema,
  paymentSchema,
  policySchema,
  returnSchema,
} from "./purchase-schemas";
type Tx = Prisma.TransactionClient;
const json = (v: unknown) =>
  JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
function canonical(v: unknown): string {
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  if (v && typeof v === "object")
    return (
      "{" +
      Object.keys(v)
        .sort()
        .map(
          (k) =>
            JSON.stringify(k) +
            ":" +
            canonical((v as Record<string, unknown>)[k]),
        )
        .join(",") +
      "}"
    );
  return JSON.stringify(v);
}
export const snapshotHash = (v: unknown) => hash(canonical(v));
const scope = (p: Principal, storeId: string) => ({
  tenantId: p.tenantId,
  storeId,
});
const localDay = (timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
export type SnapshotLine = {
  itemId: string;
  name: string;
  unitId: string;
  baseUnitId: string;
  categoryId: string;
  categoryName: string;
  categoryVersion: number;
  method: string;
  itemVersion: number;
  agreementId: string;
  agreementVersion: number;
  priceBasisQuantity: string;
  priceBasisAmount: string;
  conversionId: string | null;
  conversionVersion: number;
  factor: string;
  quantity: string;
  baseQuantity: string;
  discount: string;
  tax: string;
  weight: string;
  net: string;
  freight: string;
  freightTax: string;
  payable: string;
  budget: string;
  cost: string;
};
export type Snapshot = {
  currency: string;
  businessDate: string;
  supplierId: string;
  warehouseId: string;
  policyVersion: number;
  taxInCost: boolean;
  rounding: Rounding;
  lines: SnapshotLine[];
  payable: string;
  budget: string;
  cost: string;
};

@Injectable()
export class PurchaseService {
  constructor(
    private readonly db: Database,
    private readonly inventory: InventoryEngine,
    private readonly access: Access,
    private readonly ops: MasterService,
  ) {}
  async permit(p: Principal, store: string, cap = "purchase.view") {
    await this.access.require(p, store, "purchase.view");
    await this.access.require(p, store, "prices.view");
    return this.access.require(p, store, cap);
  }
  async evidence(tx: Tx, p: Principal, store: string, id?: string) {
    if (!id) return;
    await this.access.require(p, store, "attachments.view");
    if (!(await tx.attachment.findFirst({ where: { ...scope(p, store), id } })))
      fail("INVALID_ATTACHMENT", "凭证不存在或不属于本门店");
  }
  async date(p: Principal, store: string, date: string, evidence?: string) {
    day.parse(date);
    const s = await this.permit(p, store);
    const today = localDay(s.timeZone);
    if (date > today) fail("FUTURE_DATE", "业务日期不能晚于门店今天");
    if (date < today) {
      await this.access.require(p, store, "purchase.backdate");
      if (!evidence) fail("BACKDATE_EVIDENCE", "补录历史业务须提供凭证和原因");
    }
  }
  async audit(
    tx: Tx,
    p: Principal,
    store: string,
    action: string,
    entityId: string,
    after: unknown,
    before?: unknown,
  ) {
    await tx.auditEvent.create({
      data: {
        ...scope(p, store),
        actorId: p.userId,
        action,
        entityId,
        after: json(after),
        ...(before ? { before: json(before) } : {}),
      },
    });
  }
  async policy(p: Principal, store: string) {
    await this.permit(p, store);
    return this.db.purchasePolicy.findUnique({ where: { storeId: store } });
  }
  async savePolicy(p: Principal, store: string, raw: unknown, key: unknown) {
    await this.permit(p, store, "purchase.configure");
    const { expectedVersion, ...values } = policySchema.parse(raw);
    return this.ops.operation(
      p,
      store,
      key,
      { store, action: "purchase.policy", raw },
      async (tx) => {
        const old = await tx.purchasePolicy.findUnique({
          where: { storeId: store },
        });
        if ((old?.version ?? 0) !== expectedVersion)
          fail("VERSION_CONFLICT", "配置已改变，请刷新", 409);
        const result = old
          ? await tx.purchasePolicy.update({
              where: { id: old.id },
              data: { ...values, version: old.version + 1 },
            })
          : await tx.purchasePolicy.create({
              data: { ...scope(p, store), ...values },
            });
        await this.audit(
          tx,
          p,
          store,
          "purchase.policy",
          result.id,
          result,
          old,
        );
        return result;
      },
    );
  }
  async calculate(
    tx: Tx,
    p: Principal,
    storeId: string,
    input: Draft,
  ): Promise<Snapshot> {
    const s = await this.permit(p, storeId);
    const where = scope(p, storeId);
    const policy = await tx.purchasePolicy.findUnique({ where: { storeId } });
    if (!policy)
      fail("PURCHASE_POLICY_REQUIRED", "请先明确采购税额成本归属与舍入方式");
    const rounding = policy.rounding as Rounding;
    const m = (v: Prisma.Decimal.Value) => money(v, s.currency, rounding);
    const ref = async (id: string, kind: string) => {
      const row = await tx.masterRecord.findFirst({
        where: { ...where, id, kind, active: true },
      });
      if (!row) fail("INVALID_REFERENCE", "基础资料不存在、停用或不属于本门店");
      return { ...row, data: row.data as Record<string, string> };
    };
    await ref(input.supplierId, "suppliers");
    await ref(input.warehouseId, "warehouses");
    await this.evidence(tx, p, storeId, input.attachmentId);
    const scopes = await tx.masterRecord.findMany({
      where: { ...where, kind: "supply-scopes", active: true },
    });
    const conversions = await tx.masterRecord.findMany({
      where: { ...where, kind: "conversions", active: true },
    });
    const lines: SnapshotLine[] = [];
    for (const line of input.lines) {
      const item = await ref(line.itemId, "items");
      const category = await ref(item.data.categoryId, "categories");
      await ref(line.unitId, "units");
      await ref(item.data.unitId, "units");
      if (
        !scopes.some((r) => {
          const d = r.data as Record<string, string>;
          return d.itemId === line.itemId && d.supplierId === input.supplierId;
        })
      )
        fail("OUT_OF_SUPPLY_SCOPE", "物品不在供应商供货范围");
      const agreements = await tx.agreement.findMany({
        where: {
          ...where,
          itemId: line.itemId,
          supplierId: input.supplierId,
          active: true,
          validFrom: { lte: new Date(input.businessDate) },
          validTo: { gte: new Date(input.businessDate) },
        },
      });
      if (agreements.length !== 1)
        fail("AGREEMENT_REQUIRED", "业务日期必须匹配唯一有效协议");
      const a = agreements[0];
      if (a.unitId !== line.unitId || a.currency !== s.currency)
        fail("AGREEMENT_UNIT", "采购单位和币种必须与协议一致");
      const conversion =
        line.unitId === item.data.unitId
          ? null
          : conversions.find((r) => {
              const d = r.data as Record<string, string>;
              return d.itemId === line.itemId && d.unitId === line.unitId;
            });
      if (line.unitId !== item.data.unitId && !conversion)
        fail("UNIT_NOT_CONFIGURED", "缺少单位换算");
      const factor = conversion
        ? (conversion.data as Record<string, string>).factor
        : "1";
      const baseQuantity = dec(line.quantity).mul(factor);
      if (
        baseQuantity.decimalPlaces() > 6 ||
        baseQuantity.gte("1000000000000000000")
      )
        fail("QUANTITY_PRECISION", "换算后的库存数量超出6位精度或范围");
      const gross = m(
        dec(line.quantity).mul(a.priceBasisAmount).div(a.priceBasisQuantity),
      );
      const discount = exactAmount(line.discount, s.currency),
        tax = exactAmount(line.tax, s.currency);
      if (discount.gt(gross))
        fail("INVALID_DISCOUNT", "商品优惠不能超过未税商品金额");
      lines.push({
        itemId: item.id,
        name: item.data.name,
        unitId: line.unitId,
        baseUnitId: item.data.unitId,
        categoryId: category.id,
        categoryName: category.data.name,
        categoryVersion: category.version,
        method: category.data.freightMethod,
        itemVersion: item.version,
        agreementId: a.id,
        agreementVersion: a.version,
        priceBasisQuantity: a.priceBasisQuantity.toString(),
        priceBasisAmount: a.priceBasisAmount.toString(),
        conversionId: conversion?.id ?? null,
        conversionVersion: conversion?.version ?? 0,
        factor,
        quantity: line.quantity,
        baseQuantity: baseQuantity.toString(),
        discount: discount.toString(),
        tax: tax.toString(),
        weight: line.weight || "0",
        net: gross.minus(discount).toString(),
        freight: "0",
        freightTax: "0",
        payable: "0",
        budget: "0",
        cost: "0",
      });
    }
    if (
      new Set(input.freight.map((f) => f.categoryId)).size !==
      input.freight.length
    )
      fail("DUPLICATE_CATEGORY", "分类运费不可重复");
    for (const freight of input.freight) {
      const selected = lines.filter((l) => l.categoryId === freight.categoryId);
      if (!selected.length)
        fail("INVALID_CATEGORY", "运费分类必须存在于采购明细中");
      const amount = exactAmount(freight.amount, s.currency),
        tax = exactAmount(freight.tax, s.currency);
      const method = selected[0].method;
      if (
        method === "weight" &&
        selected.some((l) => dec(l.weight).lte(0)) &&
        amount.plus(tax).gt(0)
      )
        fail("WEIGHT_REQUIRED", "重量分摊须填写各行总重量");
      if (
        method === "quantity" &&
        new Set(selected.map((l) => l.baseUnitId)).size > 1 &&
        amount.plus(tax).gt(0)
      )
        fail(
          "INCOMPARABLE_UNITS",
          "数量分摊须使用可比的同一库存单位，请调整分类分摊方式",
        );
      const weights = selected.map((l) =>
        dec(
          method === "amount"
            ? l.net
            : method === "quantity"
              ? l.baseQuantity
              : l.weight,
        ),
      );
      const parts = allocate(amount, weights, s.currency, rounding),
        taxes = allocate(tax, weights, s.currency, rounding);
      selected.forEach((l, i) => {
        l.freight = parts[i].toString();
        l.freightTax = taxes[i].toString();
      });
    }
    for (const l of lines) {
      l.budget = dec(l.net).plus(l.freight).toString();
      l.payable = dec(l.budget).plus(l.tax).plus(l.freightTax).toString();
      l.cost = policy.taxInCost ? l.payable : l.budget;
    }
    const sum = (key: "payable" | "budget" | "cost") =>
      m(lines.reduce((a, l) => a.plus(l[key]), dec(0))).toString();
    return {
      currency: s.currency,
      businessDate: input.businessDate,
      supplierId: input.supplierId,
      warehouseId: input.warehouseId,
      policyVersion: policy.version,
      taxInCost: policy.taxInCost,
      rounding,
      lines,
      payable: sum("payable"),
      budget: sum("budget"),
      cost: sum("cost"),
    };
  }
  async save(
    p: Principal,
    store: string,
    raw: unknown,
    key: unknown,
    id?: string,
  ) {
    await this.permit(p, store, "purchase.edit");
    const edit = id
      ? z
          .object({
            expectedVersion: z.number().int().positive(),
            data: draftSchema,
          })
          .strict()
          .parse(raw)
      : null;
    const data = edit ? edit.data : draftSchema.parse(raw);
    await this.date(p, store, data.businessDate, data.attachmentId);
    return this.ops.operation(
      p,
      store,
      key,
      { store, id, action: "purchase.save", raw },
      async (tx) => {
        const old = id ? await this.get(tx, p, store, id) : null;
        if (
          old &&
          (old.status !== "DRAFT" || old.version !== edit!.expectedVersion)
        )
          fail("VERSION_CONFLICT", "只能修改当前版本的草稿", 409);
        if (
          old &&
          old.supplierId !== data.supplierId &&
          (old.postedAt ||
            (await tx.purchaseInvoiceLink.count({
              where: { purchaseId: old.id },
            })))
        )
          fail(
            "SOURCE_SUPPLIER_IMMUTABLE",
            "已发生业务或关联发票的来源不能更换供应商，请新建采购单",
          );
        const snapshot = await this.calculate(tx, p, store, data);
        const values = {
          supplierId: data.supplierId,
          warehouseId: data.warehouseId,
          businessDate: new Date(data.businessDate),
          currency: snapshot.currency,
          input: json(data),
          snapshot: json(snapshot),
          payable: snapshot.payable,
          budget: snapshot.budget,
          cost: snapshot.cost,
        };
        const result = old
          ? await tx.purchase.update({
              where: { id: old.id },
              data: { ...values, version: old.version + 1 },
            })
          : await tx.purchase.create({
              data: { ...scope(p, store), ...values },
            });
        await this.audit(
          tx,
          p,
          store,
          "purchase.draft",
          result.id,
          result,
          old,
        );
        return { ...result, snapshotHash: snapshotHash(snapshot) };
      },
    );
  }
  async get(tx: Tx, p: Principal, store: string, id: string) {
    const row = await tx.purchase.findFirst({
      where: { ...scope(p, store), id },
    });
    if (!row) fail("NOT_FOUND", "采购单不存在或无权访问", 404);
    return row;
  }
  async approve(
    p: Principal,
    store: string,
    id: string,
    raw: unknown,
    key: unknown,
  ) {
    await this.permit(p, store, "purchase.approve");
    const data = approvalSchema.parse(raw);
    return this.ops.operation(
      p,
      store,
      key,
      { store, id, action: "purchase.approve", raw },
      async (tx) => {
        const old = await this.get(tx, p, store, id);
        if (old.status !== "DRAFT" || old.version !== data.expectedVersion)
          fail("VERSION_CONFLICT", "单据已处理或修改", 409);
        const input = draftSchema.parse(old.input);
        if (old.orderId)
          fail("ORDER_SOURCE_REQUIRED", "订单收货必须通过订单来源办理");
        const flow = await tx.procurementConfig.findUnique({
          where: { storeId: store },
        });
        if (flow?.requireOrder)
          fail("ORDER_REQUIRED", "本门店配置为申请/订单收货路径");
        await this.date(p, store, input.businessDate, input.attachmentId);
        const snapshot = await this.calculate(tx, p, store, input);
        if (
          snapshotHash(snapshot) !== data.snapshotHash ||
          snapshotHash(old.snapshot) !== data.snapshotHash
        )
          fail(
            "PRICE_CHANGED",
            "价格、单位或成本配置已变化，请重新保存草稿并核对金额后审核",
            409,
          );
        return this.postReceipt(
          tx,
          p,
          store,
          id,
          snapshot,
          old.budgetMonth || input.businessDate.slice(0, 7),
        );
      },
    );
  }

  async checkBudget(
    tx: Tx,
    p: Principal,
    store: string,
    month: string,
    additional: string,
  ) {
    const budget = await tx.budget.findUnique({
      where: { tenantId_storeId_month: { ...scope(p, store), month } },
    });
    if (!budget?.enabled) return;
    const used = await tx.purchaseEvent.aggregate({
      where: { ...scope(p, store), budgetMonth: month },
      _sum: { budgetDelta: true },
    });
    const reserved = await tx.procurementOrder.aggregate({
      where: { ...scope(p, store), budgetMonth: month },
      _sum: { reserved: true },
    });
    if (
      dec(used._sum.budgetDelta || 0)
        .plus(reserved._sum.reserved || 0)
        .plus(additional)
        .gt(budget.amount)
    )
      fail("BUDGET_EXCEEDED", "原归属月采购预算不足，不能生效");
  }
  async postReceipt(
    tx: Tx,
    p: Principal,
    store: string,
    id: string,
    snapshot: Snapshot,
    budgetMonth: string,
  ) {
    const old = await this.get(tx, p, store, id);
    const input = draftSchema.parse(old.input);
    if (old.status !== "DRAFT") fail("VERSION_CONFLICT", "来源已入库", 409);
    await this.checkBudget(tx, p, store, budgetMonth, snapshot.budget);
    const event = await tx.purchaseEvent.create({
      data: {
        ...scope(p, store),
        purchaseId: id,
        kind: "RECEIPT",
        businessDate: old.businessDate,
        budgetMonth: budgetMonth,
        reason: input.reason,
        attachmentId: input.attachmentId,
        details: json(snapshot),
        payableDelta: snapshot.payable,
        budgetDelta: snapshot.budget,
        costDelta: snapshot.cost,
      },
    });
    for (const l of snapshot.lines) {
      const line = await tx.purchaseLine.create({
        data: {
          ...scope(p, store),
          purchaseId: id,
          itemId: l.itemId,
          warehouseId: old.warehouseId,
          quantity: l.baseQuantity,
          remainingQuantity: l.baseQuantity,
          payable: l.payable,
          budget: l.budget,
          cost: l.cost,
          snapshot: json(l),
        },
      });
      await this.inventory.add(
        tx,
        {
          ...scope(p, store),
          businessDate: old.businessDate,
          action: "PURCHASE_RECEIPT",
          sourceEventId: event.id,
        },
        {
          warehouseId: line.warehouseId,
          itemId: line.itemId,
          quantity: line.quantity.toString(),
          cost: line.cost.toString(),
          purchaseLineId: line.id,
        },
      );
      await tx.stockMovement.create({
        data: {
          ...scope(p, store),
          eventId: event.id,
          lineId: line.id,
          itemId: line.itemId,
          warehouseId: line.warehouseId,
          quantity: line.quantity,
          cost: line.cost,
        },
      });
    }
    const result = await tx.purchase.update({
      where: { id },
      data: {
        status: "POSTED",
        postedAt: new Date(),
        version: { increment: 1 },
      },
    });
    await this.audit(
      tx,
      p,
      store,
      "purchase.approve",
      id,
      { result, event },
      old,
    );
    return result;
  }

  async reverse(
    p: Principal,
    store: string,
    id: string,
    raw: unknown,
    key: unknown,
    cancel = false,
  ) {
    await this.permit(p, store, "purchase.approve");
    const data = cancel ? cancelSchema.parse(raw) : returnSchema.parse(raw);
    await this.date(p, store, data.businessDate, data.attachmentId);
    return this.ops.operation(
      p,
      store,
      key,
      {
        store,
        id,
        action: cancel ? "purchase.cancel" : "purchase.return",
        raw,
      },
      async (tx) => {
        const old = await this.get(tx, p, store, id);
        if (old.status !== "POSTED" || old.version !== data.expectedVersion)
          fail("VERSION_CONFLICT", "单据已修改或未生效", 409);
        if (new Date(data.businessDate) < old.businessDate)
          fail("INVALID_DATE", "退撤日期不能早于原采购日期");
        await this.evidence(tx, p, store, data.attachmentId);
        if (cancel && old.orderId)
          fail(
            "ORDER_SOURCE_DEPENDENCY",
            "订单收货已转换订单预算，请使用原单退货保留履约历史",
          );
        const lines = await this.currentLines(tx, p, store, id);
        if (
          cancel &&
          lines.some(
            (l) =>
              !l.returnedQuantity.isZero() ||
              !l.remainingQuantity.eq(l.quantity),
          )
        )
          fail(
            "DEPENDENCY_EXISTS",
            "已有退货或库存耗用，不能撤销来源；请走原单退货或后续库存调整",
          );
        const requested = cancel
          ? lines.map((l) => ({
              lineId: l.id,
              quantity: l.quantity.toString(),
            }))
          : (data as z.infer<typeof returnSchema>).lines;
        if (new Set(requested.map((l) => l.lineId)).size !== requested.length)
          fail("DUPLICATE_LINE", "退货行不可重复");
        const snapshot = old.snapshot as unknown as Snapshot;
        const changes = [];
        let payable = dec(0),
          budget = dec(0),
          cost = dec(0);
        for (const r of requested) {
          const line = lines.find((l) => l.id === r.lineId);
          if (!line) fail("INVALID_REFERENCE", "退货必须关联原单明细");
          if (cancel) {
            const layer = await tx.inventoryLayer.findUnique({
              where: { purchaseLineId: line.id },
            });
            if (!layer || !layer.remainingCost.eq(line.cost))
              fail(
                "DEPENDENCY_EXISTS",
                "来源库存金额已有后续调整，不能直接撤销",
              );
          }
          const quantity = dec(r.quantity),
            cumulative = quantity.plus(line.returnedQuantity);
          if (
            cumulative.gt(line.quantity) ||
            quantity.gt(line.remainingQuantity)
          )
            fail("INSUFFICIENT_STOCK", "原单可退数量或来源库存不足");
          // Cumulative rounding makes split returns exactly exhaust the original totals.
          const portion = (total: Prisma.Decimal, returned: Prisma.Decimal) =>
            money(
              dec(total).mul(cumulative).div(line.quantity),
              old.currency,
              snapshot.rounding,
            ).minus(returned);
          const pd = portion(line.payable, line.returnedPayable),
            bd = portion(line.budget, line.returnedBudget);
          const layer = await tx.inventoryLayer.findUnique({
            where: { purchaseLineId: line.id },
          });
          if (!layer) fail("STOCK_LAYER_MISSING", "库存来源层缺失");
          const removed = await this.inventory.takeLayer(
            tx,
            {
              ...scope(p, store),
              businessDate: new Date(data.businessDate),
              action: cancel ? "PURCHASE_CANCEL" : "PURCHASE_RETURN",
            },
            layer,
            quantity,
            portion(line.cost, line.returnedCost),
          );
          const cd = removed.cost;
          if (pd.lt(0) || bd.lt(0) || cd.lt(0))
            fail("INVALID_RETURN", "退货金额不能为负");
          await tx.purchaseLine.update({
            where: { id: line.id },
            data: {
              returnedQuantity: cumulative,

              returnedPayable: { increment: pd },
              returnedBudget: { increment: bd },
              returnedCost: { increment: cd },
            },
          });
          changes.push({
            entryId: removed.entryId,
            lineId: line.id,
            itemId: line.itemId,
            warehouseId: line.warehouseId,
            quantity: quantity.neg().toString(),
            payable: pd.neg().toString(),
            budget: bd.neg().toString(),
            cost: cd.neg().toString(),
          });
          payable = payable.minus(pd);
          budget = budget.minus(bd);
          cost = cost.minus(cd);
        }
        const event = await tx.purchaseEvent.create({
          data: {
            ...scope(p, store),
            purchaseId: id,
            kind: cancel ? "CANCEL" : "RETURN",
            businessDate: new Date(data.businessDate),
            budgetMonth:
              old.budgetMonth || old.businessDate.toISOString().slice(0, 7),
            reason: data.reason,
            attachmentId: data.attachmentId,
            details: json(changes),
            payableDelta: payable,
            budgetDelta: budget,
            costDelta: cost,
          },
        });
        await tx.inventoryEntry.updateMany({
          where: { id: { in: changes.map((c) => c.entryId) } },
          data: { sourceEventId: event.id },
        });
        for (const c of changes)
          await tx.stockMovement.create({
            data: {
              ...scope(p, store),
              eventId: event.id,
              lineId: c.lineId,
              itemId: c.itemId,
              warehouseId: c.warehouseId,
              quantity: c.quantity,
              cost: c.cost,
            },
          });
        const result = await tx.purchase.update({
          where: { id },
          data: {
            status: cancel ? "DRAFT" : "POSTED",
            version: { increment: 1 },
          },
        });
        await this.audit(
          tx,
          p,
          store,
          cancel ? "purchase.cancel" : "purchase.return",
          id,
          { result, event },
          old,
        );
        return result;
      },
    );
  }
  async balances(tx: Tx, p: Principal, store: string, id: string) {
    const events = await tx.purchaseEvent.findMany({
      where: { ...scope(p, store), purchaseId: id },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    const payments = await tx.paymentRecord.findMany({
      where: { ...scope(p, store), purchaseId: id },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    const payable = events.reduce((v, e) => v.plus(e.payableDelta), dec(0));
    const netPaid = payments.reduce((v, e) => v.plus(e.amount), dec(0));
    return {
      events,
      payments,
      payable: payable.toString(),
      netPaid: netPaid.toString(),
      outstanding: Prisma.Decimal.max(payable.minus(netPaid), 0).toString(),
      refundDue: Prisma.Decimal.max(netPaid.minus(payable), 0).toString(),
    };
  }
  async payment(
    p: Principal,
    store: string,
    id: string,
    raw: unknown,
    key: unknown,
  ) {
    await this.permit(p, store, "payments.record");
    const data = paymentSchema.parse(raw);
    await this.date(p, store, data.businessDate, data.attachmentId);
    return this.ops.operation(
      p,
      store,
      key,
      { store, id, action: "purchase.payment", raw },
      async (tx) => {
        const old = await this.get(tx, p, store, id);
        if (!old.postedAt || old.version !== data.expectedVersion)
          fail("VERSION_CONFLICT", "单据未生效或已修改", 409);
        if (new Date(data.businessDate) < old.businessDate)
          fail("INVALID_DATE", "资金日期不能早于采购日期");
        await this.evidence(tx, p, store, data.attachmentId);
        const balances = await this.balances(tx, p, store, id);
        const amount = exactAmount(data.amount, old.currency);
        let signed = amount;
        if (data.kind === "CORRECTION") {
          const original = balances.payments.find(
            (r) => r.id === data.originalId && r.kind !== "CORRECTION",
          );
          if (!original)
            fail("INVALID_CORRECTION", "冲销必须关联原付款或退款记录");
          if (new Date(data.businessDate) < original.businessDate)
            fail("INVALID_DATE", "冲销日期不能早于原记录");
          const corrected = balances.payments
            .filter((r) => r.originalId === original.id)
            .reduce((v, r) => v.plus(r.amount.abs()), dec(0));
          if (amount.plus(corrected).gt(original.amount.abs()))
            fail("EXCESS_CORRECTION", "累计冲销不能超过原记录金额");
          signed = original.amount.gt(0) ? amount.neg() : amount;
        } else {
          if (data.originalId)
            fail("INVALID_REFERENCE", "只有误记冲销需要原资金记录");
          if (
            data.kind === "PAYMENT" &&
            (old.status !== "POSTED" || amount.gt(balances.outstanding))
          )
            fail("EXCESS_PAYMENT", "不能预付或超出来源未付金额");
          if (data.kind === "REFUND") {
            if (amount.gt(balances.refundDue))
              fail("EXCESS_REFUND", "退款不能超过该来源待退款金额");
            signed = amount.neg();
          }
        }
        if (dec(balances.netPaid).plus(signed).lt(0))
          fail(
            "INVALID_CORRECTION",
            "冲销后净付款不能为负，请先更正相关退款记录",
          );
        const result = await tx.paymentRecord.create({
          data: {
            ...scope(p, store),
            purchaseId: id,
            kind: data.kind,
            amount: signed,
            originalId: data.originalId,
            attachmentId: data.attachmentId,
            businessDate: new Date(data.businessDate),
            reason: data.reason,
          },
        });
        await tx.purchase.update({
          where: { id },
          data: { version: { increment: 1 } },
        });
        await this.audit(
          tx,
          p,
          store,
          "purchase." + data.kind.toLowerCase(),
          id,
          result,
        );
        return result;
      },
    );
  }
  async invoice(p: Principal, store: string, raw: unknown, key: unknown) {
    await this.permit(p, store, "purchase.edit");
    const data = invoiceSchema.parse(raw);
    return this.ops.operation(
      p,
      store,
      key,
      { store, action: "purchase.invoice", raw },
      async (tx) => {
        const s = await this.permit(p, store);
        await this.evidence(tx, p, store, data.attachmentId);
        if (
          !(await tx.masterRecord.findFirst({
            where: {
              ...scope(p, store),
              id: data.supplierId,
              kind: "suppliers",
              active: true,
            },
          }))
        )
          fail("INVALID_REFERENCE", "供应商无效");
        const result = await tx.purchaseInvoice.create({
          data: {
            ...scope(p, store),
            ...data,
            amount: exactAmount(data.amount, s.currency),
          },
        });
        await this.audit(tx, p, store, "purchase.invoice", result.id, result);
        return result;
      },
    );
  }
  async link(
    p: Principal,
    store: string,
    id: string,
    raw: unknown,
    key: unknown,
  ) {
    await this.permit(p, store, "purchase.edit");
    const data = linkSchema.parse(raw);
    return this.ops.operation(
      p,
      store,
      key,
      { store, id, action: "purchase.invoice.link", raw },
      async (tx) => {
        const purchase = await this.get(tx, p, store, id);
        if (purchase.version !== data.expectedVersion)
          fail("VERSION_CONFLICT", "单据已修改", 409);
        const invoice = await tx.purchaseInvoice.findFirst({
          where: {
            ...scope(p, store),
            id: data.invoiceId,
            supplierId: purchase.supplierId,
          },
        });
        if (!invoice) fail("INVALID_REFERENCE", "发票必须属于本门店同供应商");
        await this.evidence(tx, p, store, invoice.attachmentId);
        const amount = exactAmount(data.amount, purchase.currency);
        const allocated = await tx.purchaseInvoiceLink.aggregate({
          where: { invoiceId: invoice.id, purchaseId: { not: id } },
          _sum: { amount: true },
        });
        if (amount.plus(allocated._sum.amount || 0).gt(invoice.amount))
          fail("INVOICE_OVERALLOCATED", "关联总金额超过发票金额");
        const before = await tx.purchaseInvoiceLink.findUnique({
          where: {
            purchaseId_invoiceId: { purchaseId: id, invoiceId: invoice.id },
          },
        });
        const result = await tx.purchaseInvoiceLink.upsert({
          where: {
            purchaseId_invoiceId: { purchaseId: id, invoiceId: invoice.id },
          },
          create: {
            ...scope(p, store),
            purchaseId: id,
            invoiceId: invoice.id,
            amount,
          },
          update: { amount },
        });
        await tx.purchase.update({
          where: { id },
          data: { version: { increment: 1 } },
        });
        await this.audit(
          tx,
          p,
          store,
          "purchase.invoice.link",
          id,
          result,
          before,
        );
        return result;
      },
    );
  }
  async detail(p: Principal, store: string, id: string) {
    await this.permit(p, store);
    return this.db.$transaction(
      async (tx) => {
        const purchase = await this.get(tx, p, store, id);
        const lines = await this.currentLines(tx, p, store, id);
        const links = await tx.purchaseInvoiceLink.findMany({
          where: { ...scope(p, store), purchaseId: id },
        });
        const balances = await this.balances(tx, p, store, id);
        const invoiced = links.reduce((v, l) => v.plus(l.amount), dec(0));
        return {
          ...purchase,
          snapshotHash: snapshotHash(purchase.snapshot),
          lines,
          links,
          ...balances,
          invoiced: invoiced.toString(),
          invoiceDifference: dec(balances.payable).minus(invoiced).toString(),
          missingInvoice: links.length === 0,
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }
  async list(p: Principal, store: string, query: unknown) {
    await this.permit(p, store);
    const { cursor } = z
      .object({ cursor: z.string().uuid().optional() })
      .strict()
      .parse(query);
    const rows = await this.db.purchase.findMany({
      where: { ...scope(p, store), ...(cursor ? { id: { gt: cursor } } : {}) },
      orderBy: { id: "asc" },
      take: 51,
    });
    return {
      items: rows.slice(0, 50),
      nextCursor: rows.length > 50 ? rows[49].id : null,
    };
  }
  async invoices(p: Principal, store: string) {
    await this.permit(p, store);
    return {
      items: await this.db.purchaseInvoice.findMany({
        where: scope(p, store),
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
    };
  }
  async currentLines(tx: Tx, p: Principal, store: string, id: string) {
    const receipt = await tx.purchaseEvent.findFirst({
      where: { ...scope(p, store), purchaseId: id, kind: "RECEIPT" },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    if (!receipt) return [];
    const movements = await tx.stockMovement.findMany({
      where: { ...scope(p, store), eventId: receipt.id },
      select: { lineId: true },
    });
    return tx.purchaseLine.findMany({
      where: {
        ...scope(p, store),
        purchaseId: id,
        id: { in: movements.map((m) => m.lineId) },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
  }
  async stock(p: Principal, store: string) {
    await this.permit(p, store);
    const rows = await this.db.inventoryLayer.groupBy({
      by: ["warehouseId", "itemId"],
      where: scope(p, store),
      _sum: { remaining: true, remainingCost: true },
    });
    return {
      items: rows.map((r) => ({
        warehouseId: r.warehouseId,
        itemId: r.itemId,
        _sum: { quantity: r._sum.remaining, cost: r._sum.remainingCost },
      })),
    };
  }
}

@Controller("stores/:storeId/purchases")
@UseGuards(AuthGuard)
export class PurchaseController {
  constructor(private readonly service: PurchaseService) {}
  @Get("policy") policy(@Req() r: AuthRequest, @Param("storeId") s: string) {
    return this.service.policy(r.principal, s);
  }
  @Post("policy") savePolicy(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Body() b: unknown,
  ) {
    return this.service.savePolicy(
      r.principal,
      s,
      b,
      r.headers["idempotency-key"],
    );
  }
  @Get("invoices") invoices(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
  ) {
    return this.service.invoices(r.principal, s);
  }
  @Post("invoices") invoice(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Body() b: unknown,
  ) {
    return this.service.invoice(
      r.principal,
      s,
      b,
      r.headers["idempotency-key"],
    );
  }
  @Get("stock") stock(@Req() r: AuthRequest, @Param("storeId") s: string) {
    return this.service.stock(r.principal, s);
  }
  @Get() list(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Query() q: unknown,
  ) {
    return this.service.list(r.principal, s, q);
  }
  @Post() create(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Body() b: unknown,
  ) {
    return this.service.save(r.principal, s, b, r.headers["idempotency-key"]);
  }
  @Get(":id") detail(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Param("id") id: string,
  ) {
    return this.service.detail(r.principal, s, id);
  }
  @Post(":id/draft") edit(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Param("id") id: string,
    @Body() b: unknown,
  ) {
    return this.service.save(
      r.principal,
      s,
      b,
      r.headers["idempotency-key"],
      id,
    );
  }
  @Post(":id/approve") approve(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Param("id") id: string,
    @Body() b: unknown,
  ) {
    return this.service.approve(
      r.principal,
      s,
      id,
      b,
      r.headers["idempotency-key"],
    );
  }
  @Post(":id/returns") returns(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Param("id") id: string,
    @Body() b: unknown,
  ) {
    return this.service.reverse(
      r.principal,
      s,
      id,
      b,
      r.headers["idempotency-key"],
    );
  }
  @Post(":id/cancel") cancel(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Param("id") id: string,
    @Body() b: unknown,
  ) {
    return this.service.reverse(
      r.principal,
      s,
      id,
      b,
      r.headers["idempotency-key"],
      true,
    );
  }
  @Post(":id/payments") payment(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Param("id") id: string,
    @Body() b: unknown,
  ) {
    return this.service.payment(
      r.principal,
      s,
      id,
      b,
      r.headers["idempotency-key"],
    );
  }
  @Post(":id/invoices") link(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Param("id") id: string,
    @Body() b: unknown,
  ) {
    return this.service.link(
      r.principal,
      s,
      id,
      b,
      r.headers["idempotency-key"],
    );
  }
}
