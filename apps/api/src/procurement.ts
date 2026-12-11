import {
  Body,
  Controller,
  Get,
  Injectable,
  Param,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { Access, AuthGuard, AuthRequest, hash, Principal } from "./auth";
import { Database } from "./database";
import { MasterService } from "./master";
import {
  PurchaseService,
  Snapshot,
  SnapshotLine,
  snapshotHash,
} from "./purchase";
import { draftSchema, day, id, positive, version } from "./purchase-schemas";
import { allocate, dec, exactAmount, money } from "./purchase-money";
import { fail } from "./errors";
type Tx = Prisma.TransactionClient;
const json = (v: unknown) =>
  JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
const scope = (p: Principal, storeId: string) => ({
  tenantId: p.tenantId,
  storeId,
});
const configSchema = z
  .object({
    expectedVersion: z.number().int().nonnegative(),
    requireOrder: z.boolean(),
    requireRequest: z.boolean(),
    autoReceive: z.boolean(),
  })
  .strict()
  .refine((v) => !v.requireRequest || v.requireOrder, "申请路径必须启用订单");
const orderSchema = z
  .object({ requestId: id.optional(), data: draftSchema })
  .strict();
const approveSchema = z
  .object({ expectedVersion: version, snapshotHash: z.string().length(64) })
  .strict();
const reasonSchema = z
  .object({
    expectedVersion: version,
    reason: z.string().trim().min(1).max(500),
    attachmentId: id,
    businessDate: day,
  })
  .strict();
const receiptSchema = z
  .object({
    expectedVersion: version,
    businessDate: day,
    reason: z.string().trim().min(1).max(500),
    attachmentId: id,
    lines: z
      .array(z.object({ lineId: id, quantity: positive }).strict())
      .min(1)
      .max(100),
    freight: draftSchema.shape.freight,
  })
  .strict();
const shipmentSchema = z
  .object({
    externalId: z.string().trim().min(1).max(100),
    receipt: receiptSchema,
  })
  .strict();
@Injectable()
export class ProcurementService {
  constructor(
    private readonly db: Database,
    private readonly access: Access,
    private readonly ops: MasterService,
    private readonly purchase: PurchaseService,
  ) {}
  async permit(p: Principal, store: string, cap = "procurement.manage") {
    await this.purchase.permit(p, store);
    return this.access.require(p, store, cap);
  }
  async config(p: Principal, store: string) {
    await this.purchase.permit(p, store);
    return (
      (await this.db.procurementConfig.findUnique({
        where: { storeId: store },
      })) || {
        version: 0,
        requireOrder: false,
        requireRequest: false,
        autoReceive: false,
      }
    );
  }
  async configure(p: Principal, store: string, raw: unknown, key: unknown) {
    await this.purchase.permit(p, store, "purchase.configure");
    const { expectedVersion, ...values } = configSchema.parse(raw);
    return this.ops.operation(
      p,
      store,
      key,
      { store, action: "procurement.config", raw },
      async (tx) => {
        const old = await tx.procurementConfig.findUnique({
          where: { storeId: store },
        });
        if ((old?.version || 0) !== expectedVersion)
          fail("VERSION_CONFLICT", "采购流程已修改", 409);
        const result = old
          ? await tx.procurementConfig.update({
              where: { id: old.id },
              data: { ...values, version: { increment: 1 } },
            })
          : await tx.procurementConfig.create({
              data: { ...scope(p, store), ...values },
            });
        await this.purchase.audit(
          tx,
          p,
          store,
          "procurement.config",
          result.id,
          result,
          old,
        );
        return result;
      },
    );
  }
  async request(
    p: Principal,
    store: string,
    raw: unknown,
    key: unknown,
    requestId?: string,
    approve = false,
  ) {
    await this.permit(p, store);
    await this.purchase.permit(
      p,
      store,
      approve ? "purchase.approve" : "purchase.edit",
    );
    return this.ops.operation(
      p,
      store,
      key,
      {
        store,
        requestId,
        action: approve ? "request.approve" : "request.save",
        raw,
      },
      async (tx) => {
        const old = requestId
          ? await tx.procurementRequest.findFirst({
              where: { ...scope(p, store), id: requestId },
            })
          : null;
        if (requestId && !old) fail("NOT_FOUND", "申请不存在", 404);
        const body = requestId
          ? z
              .object({
                expectedVersion: version,
                data: approve ? z.unknown().optional() : draftSchema,
              })
              .strict()
              .parse(raw)
          : null;
        if (
          old &&
          (old.status !== "DRAFT" || old.version !== body!.expectedVersion)
        )
          fail("VERSION_CONFLICT", "申请已处理或修改", 409);
        const input = draftSchema.parse(
          approve ? old!.input : body ? body.data : raw,
        );
        await this.purchase.date(
          p,
          store,
          input.businessDate,
          input.attachmentId,
        );
        await this.purchase.calculate(tx, p, store, input);
        const result = old
          ? await tx.procurementRequest.update({
              where: { id: old.id },
              data: {
                input: json(input),
                status: approve ? "APPROVED" : "DRAFT",
                version: { increment: 1 },
              },
            })
          : await tx.procurementRequest.create({
              data: { ...scope(p, store), input: json(input) },
            });
        await this.purchase.audit(
          tx,
          p,
          store,
          approve ? "request.approve" : "request.save",
          result.id,
          result,
          old,
        );
        return result;
      },
    );
  }
  async order(tx: Tx, p: Principal, store: string, orderId: string) {
    const result = await tx.procurementOrder.findFirst({
      where: { ...scope(p, store), id: orderId },
    });
    if (!result) fail("NOT_FOUND", "采购订单不存在或无权访问", 404);
    return result;
  }
  async save(
    p: Principal,
    store: string,
    raw: unknown,
    key: unknown,
    orderId?: string,
  ) {
    await this.permit(p, store);
    await this.purchase.permit(p, store, "purchase.edit");
    const edit = orderId
      ? z
          .object({ expectedVersion: version, value: orderSchema })
          .strict()
          .parse(raw)
      : null;
    const values = edit ? edit.value : orderSchema.parse(raw),
      input = values.data;
    await this.purchase.date(p, store, input.businessDate, input.attachmentId);
    return this.ops.operation(
      p,
      store,
      key,
      { store, orderId, action: "order.save", raw },
      async (tx) => {
        const old = orderId ? await this.order(tx, p, store, orderId) : null;
        if (
          old &&
          (old.status !== "DRAFT" || old.version !== edit!.expectedVersion)
        )
          fail("VERSION_CONFLICT", "仅未审核订单可以修改", 409);
        await this.validateRequest(tx, p, store, values.requestId, input);
        const snapshot = await this.purchase.calculate(tx, p, store, input);
        const data = {
          requestId: values.requestId || null,
          businessDate: new Date(input.businessDate),
          budgetMonth: input.businessDate.slice(0, 7),
          input: json(input),
          snapshot: json(snapshot),
        };
        const result = old
          ? await tx.procurementOrder.update({
              where: { id: old.id },
              data: { ...data, version: { increment: 1 } },
            })
          : await tx.procurementOrder.create({
              data: { ...scope(p, store), ...data },
            });
        await this.purchase.audit(
          tx,
          p,
          store,
          "order.save",
          result.id,
          result,
          old,
        );
        return { ...result, snapshotHash: snapshotHash(snapshot) };
      },
    );
  }
  async validateRequest(
    tx: Tx,
    p: Principal,
    store: string,
    requestId: string | undefined,
    input: z.infer<typeof draftSchema>,
  ) {
    const config = await tx.procurementConfig.findUnique({
      where: { storeId: store },
    });
    if (config?.requireRequest && !requestId)
      fail("REQUEST_REQUIRED", "本店订单须关联已审核申请");
    if (!requestId) return;
    const req = await tx.procurementRequest.findFirst({
      where: { ...scope(p, store), id: requestId, status: "APPROVED" },
    });
    if (!req) fail("REQUEST_REQUIRED", "来源申请未审核或不属于本店");
    const original = draftSchema.parse(req.input);
    if (
      original.supplierId !== input.supplierId ||
      original.warehouseId !== input.warehouseId
    )
      fail("REQUEST_MISMATCH", "订单供应商和仓库必须匹配来源申请");
    const sum = (lines: typeof input.lines) => {
      const m = new Map<string, Prisma.Decimal>();
      for (const l of lines) {
        const k = l.itemId + ":" + l.unitId;
        m.set(k, dec(m.get(k) || 0).plus(l.quantity));
      }
      return m;
    };
    const requested = sum(original.lines),
      ordered = sum(input.lines);
    if (
      [...ordered].some(
        ([k, v]) => !requested.has(k) || v.gt(requested.get(k)!),
      )
    )
      fail("REQUEST_MISMATCH", "订单物品及数量不能超出申请，请先修订需求");
  }
  async approve(
    p: Principal,
    store: string,
    orderId: string,
    raw: unknown,
    key: unknown,
  ) {
    await this.permit(p, store);
    await this.purchase.permit(p, store, "purchase.approve");
    const data = approveSchema.parse(raw);
    return this.ops.operation(
      p,
      store,
      key,
      { store, orderId, action: "order.approve", raw },
      async (tx) => {
        const old = await this.order(tx, p, store, orderId);
        if (old.status !== "DRAFT" || old.version !== data.expectedVersion)
          fail("VERSION_CONFLICT", "订单已审核或修改", 409);
        const input = draftSchema.parse(old.input);
        await this.validateRequest(
          tx,
          p,
          store,
          old.requestId || undefined,
          input,
        );
        await this.purchase.date(
          p,
          store,
          input.businessDate,
          input.attachmentId,
        );
        const snapshot = await this.purchase.calculate(tx, p, store, input);
        if (
          snapshotHash(snapshot) !== data.snapshotHash ||
          snapshotHash(old.snapshot) !== data.snapshotHash
        )
          fail("PRICE_CHANGED", "协议或配置已变化，请重新保存核对后审核", 409);
        await this.purchase.checkBudget(
          tx,
          p,
          store,
          old.budgetMonth,
          snapshot.budget,
        );
        for (let position = 0; position < snapshot.lines.length; position++)
          await tx.procurementOrderLine.create({
            data: {
              ...scope(p, store),
              orderId,
              position,
              quantity: snapshot.lines[position].quantity,
              snapshot: json(snapshot.lines[position]),
            },
          });
        const result = await tx.procurementOrder.update({
          where: { id: orderId },
          data: {
            status: "APPROVED",
            reserved: snapshot.budget,
            version: { increment: 1 },
          },
        });
        await tx.orderBudgetEvent.create({
          data: {
            ...scope(p, store),
            orderId,
            kind: "RESERVE",
            month: old.budgetMonth,
            reservedDelta: snapshot.budget,
          },
        });
        await this.purchase.audit(
          tx,
          p,
          store,
          "order.approve",
          orderId,
          result,
          old,
        );
        return result;
      },
    );
  }
  async receive(
    p: Principal,
    store: string,
    orderId: string,
    raw: unknown,
    key: unknown,
    shipmentId?: string,
  ) {
    await this.permit(p, store);
    await this.purchase.permit(p, store, "purchase.approve");
    const data = receiptSchema.parse(raw);
    await this.purchase.date(p, store, data.businessDate, data.attachmentId);
    return this.ops.operation(
      p,
      store,
      key,
      { store, orderId, shipmentId, action: "order.receive", raw },
      async (tx) => {
        const old = await this.order(tx, p, store, orderId);
        const ship = shipmentId
          ? await tx.procurementShipment.findFirst({
              where: { ...scope(p, store), orderId, id: shipmentId },
            })
          : null;
        if (shipmentId && !ship) fail("NOT_FOUND", "发货来源不存在", 404);
        if (ship?.status === "CANCELLED")
          fail("INVALID_STATE", "发货来源已取消");
        if (ship?.purchaseId)
          return this.purchase.get(tx, p, store, ship.purchaseId);
        if (old.status !== "APPROVED" || old.version !== data.expectedVersion)
          fail("VERSION_CONFLICT", "订单已关闭或收货数量已变化，请刷新", 409);
        if (new Date(data.businessDate) < old.businessDate)
          fail("INVALID_DATE", "实际收货日期不能早于订单业务日期");
        await this.purchase.evidence(tx, p, store, data.attachmentId);
        const original = old.snapshot as unknown as Snapshot,
          input = draftSchema.parse(old.input);
        // Revalidate active references/supply without repricing an approved order.
        const active = await tx.masterRecord.findMany({
          where: { ...scope(p, store), active: true },
        });
        if (
          !active.some(
            (r) => r.id === input.supplierId && r.kind === "suppliers",
          ) ||
          !active.some(
            (r) => r.id === input.warehouseId && r.kind === "warehouses",
          )
        )
          fail("INVALID_REFERENCE", "供方或仓库已停用");
        const orderLines = await tx.procurementOrderLine.findMany({
          where: { orderId },
          orderBy: { position: "asc" },
        });
        if (new Set(data.lines.map((l) => l.lineId)).size !== data.lines.length)
          fail("DUPLICATE_LINE", "收货行不可重复");
        const lines: SnapshotLine[] = [];
        let released = dec(0);
        for (const requested of data.lines) {
          const row = orderLines.find((l) => l.id === requested.lineId);
          if (!row) fail("INVALID_REFERENCE", "收货行不是本订单来源");
          const q = dec(requested.quantity),
            cumulative = dec(row.received).plus(q);
          if (cumulative.gt(row.quantity))
            fail(
              "EXCESS_RECEIPT",
              "超出订单未收量；超收须新建获批订单或直接采购来源",
            );
          const source = row.snapshot as unknown as SnapshotLine;
          const currentItem = active.find(
            (r) => r.id === source.itemId && r.kind === "items",
          );
          if (
            !currentItem ||
            (currentItem.data as any).unitId !== source.baseUnitId ||
            !active.some(
              (r) =>
                r.kind === "supply-scopes" &&
                (r.data as any).supplierId === input.supplierId &&
                (r.data as any).itemId === source.itemId,
            )
          )
            fail("OUT_OF_SUPPLY_SCOPE", "物品停用、基本单位变化或不在供货范围");
          const m = (v: Prisma.Decimal.Value) =>
            money(v, original.currency, original.rounding);
          const delta = (amount: string) =>
            m(dec(amount).mul(cumulative).div(row.quantity)).minus(
              m(dec(amount).mul(row.received).div(row.quantity)),
            );

          const baseQuantity = q.mul(source.factor);
          if (baseQuantity.decimalPlaces() > 6)
            fail("QUANTITY_PRECISION", "库存数量超过6位精度");
          lines.push({
            ...source,
            quantity: q.toString(),
            baseQuantity: baseQuantity.toString(),
            net: delta(source.net).toString(),
            discount: delta(source.discount).toString(),
            tax: delta(source.tax).toString(),
            weight: dec(source.weight).mul(q).div(row.quantity).toString(),
            freight: "0",
            freightTax: "0",
            payable: "0",
            budget: "0",
            cost: "0",
          });
        }
        if (
          new Set(data.freight.map((f) => f.categoryId)).size !==
          data.freight.length
        )
          fail("DUPLICATE_CATEGORY", "运费分类重复");
        for (const freight of data.freight) {
          const selected = lines.filter(
            (l) => l.categoryId === freight.categoryId,
          );
          if (!selected.length)
            fail("INVALID_CATEGORY", "运费须归属于本次实收分类");
          const method = selected[0].method,
            amount = exactAmount(freight.amount, original.currency),
            tax = exactAmount(freight.tax, original.currency);
          if (
            method === "weight" &&
            amount.plus(tax).gt(0) &&
            selected.some((l) => dec(l.weight).lte(0))
          )
            fail("WEIGHT_REQUIRED", "重量不足，不能分摊实际运费");
          if (
            method === "quantity" &&
            new Set(selected.map((l) => l.baseUnitId)).size > 1
          )
            fail("INCOMPARABLE_UNITS", "数量分摊基本单位不一致");
          const weights = selected.map((l) =>
            dec(
              method === "weight"
                ? l.weight
                : method === "quantity"
                  ? l.baseQuantity
                  : l.net,
            ),
          );
          const amounts = allocate(
              amount,
              weights,
              original.currency,
              original.rounding,
            ),
            taxes = allocate(
              tax,
              weights,
              original.currency,
              original.rounding,
            );
          selected.forEach((l, i) => {
            l.freight = amounts[i].toString();
            l.freightTax = taxes[i].toString();
          });
        }
        for (const l of lines) {
          l.budget = dec(l.net).plus(l.freight).toString();
          l.payable = dec(l.budget).plus(l.tax).plus(l.freightTax).toString();
          l.cost = original.taxInCost ? l.payable : l.budget;
        }
        for (let i = 0; i < lines.length; i++) {
          const requested = data.lines[i],
            row = orderLines.find((l) => l.id === requested.lineId)!,
            source = row.snapshot as unknown as SnapshotLine;
          const m = (v: Prisma.Decimal.Value) =>
            money(v, original.currency, original.rounding);
          const cumulative = dec(row.received).plus(requested.quantity);
          const oldNet = m(dec(source.net).mul(row.received).div(row.quantity));
          const newNet = m(dec(source.net).mul(cumulative).div(row.quantity));
          const remainingFreight = dec(source.freight).minus(
            dec(row.released).minus(oldNet),
          );
          const release = cumulative.eq(row.quantity)
            ? dec(source.budget).minus(row.released)
            : newNet
                .minus(oldNet)
                .plus(
                  Prisma.Decimal.min(remainingFreight, dec(lines[i].freight)),
                );
          released = released.plus(release);
          await tx.procurementOrderLine.update({
            where: { id: row.id },
            data: { received: cumulative, released: { increment: release } },
          });
        }
        const sum = (k: "budget" | "payable" | "cost") =>
          lines.reduce((v, l) => v.plus(l[k]), dec(0)).toString();
        const snapshot: Snapshot = {
          ...original,
          businessDate: data.businessDate,
          lines,
          budget: sum("budget"),
          payable: sum("payable"),
          cost: sum("cost"),
        };
        const receiptInput = {
          ...input,
          businessDate: data.businessDate,
          reason: data.reason,
          attachmentId: data.attachmentId,
          lines: lines.map((l) => ({
            itemId: l.itemId,
            unitId: l.unitId,
            quantity: l.quantity,
            discount: l.discount,
            tax: l.tax,
          })),
          freight: data.freight,
        };
        const receipt = await tx.purchase.create({
          data: {
            ...scope(p, store),
            orderId,
            budgetMonth: old.budgetMonth,
            supplierId: input.supplierId,
            warehouseId: input.warehouseId,
            businessDate: new Date(data.businessDate),
            currency: original.currency,
            input: json(receiptInput),
            snapshot: json(snapshot),
            payable: snapshot.payable,
            budget: snapshot.budget,
            cost: snapshot.cost,
          },
        });
        const remaining = await tx.procurementOrderLine.findMany({
            where: { orderId },
          }),
          complete = remaining.every((l) => l.received.eq(l.quantity));
        await tx.procurementOrder.update({
          where: { id: orderId },
          data: {
            reserved: { decrement: released },
            status: complete ? "CLOSED" : "APPROVED",
            version: { increment: 1 },
          },
        });
        await tx.orderBudgetEvent.create({
          data: {
            ...scope(p, store),
            orderId,
            purchaseId: receipt.id,
            kind: "CONVERT",
            month: old.budgetMonth,
            reservedDelta: released.neg(),
          },
        });
        const result = await this.purchase.postReceipt(
          tx,
          p,
          store,
          receipt.id,
          snapshot,
          old.budgetMonth,
        );
        if (ship)
          await tx.procurementShipment.update({
            where: { id: ship.id },
            data: { purchaseId: receipt.id, status: "RECEIVED", error: null },
          });
        await this.purchase.audit(
          tx,
          p,
          store,
          "order.receive",
          orderId,
          { purchaseId: receipt.id, released: released.toString() },
          old,
        );
        return result;
      },
    );
  }
  async cancel(
    p: Principal,
    store: string,
    orderId: string,
    raw: unknown,
    key: unknown,
  ) {
    await this.permit(p, store);
    await this.purchase.permit(p, store, "purchase.approve");
    const data = reasonSchema.parse(raw);
    await this.purchase.date(p, store, data.businessDate, data.attachmentId);
    return this.ops.operation(
      p,
      store,
      key,
      { store, orderId, action: "order.cancel", raw },
      async (tx) => {
        const old = await this.order(tx, p, store, orderId);
        if (
          !["APPROVED", "DRAFT"].includes(old.status) ||
          old.version !== data.expectedVersion
        )
          fail("VERSION_CONFLICT", "订单已关闭或修改", 409);
        await this.purchase.evidence(tx, p, store, data.attachmentId);
        if (
          await tx.procurementShipment.count({
            where: { orderId, status: { in: ["PENDING", "ERROR"] } },
          })
        )
          fail(
            "SHIPMENT_PENDING",
            "仍有未处理发货记录，请先收货或取消发货记录",
          );
        await tx.orderBudgetEvent.create({
          data: {
            ...scope(p, store),
            orderId,
            kind: "CANCEL_REMAINDER",
            month: old.budgetMonth,
            reservedDelta: dec(old.reserved).neg(),
          },
        });
        const result = await tx.procurementOrder.update({
          where: { id: orderId },
          data: { reserved: 0, status: "CANCELLED", version: { increment: 1 } },
        });
        await this.purchase.audit(
          tx,
          p,
          store,
          "order.cancel_remainder",
          orderId,
          { ...result, evidence: data },
          old,
        );
        return result;
      },
    );
  }
  async shipment(
    p: Principal,
    store: string,
    orderId: string,
    raw: unknown,
    key: unknown,
  ) {
    await this.permit(p, store);
    await this.purchase.permit(p, store, "purchase.edit");
    const data = shipmentSchema.parse(raw);
    const result = (await this.ops.operation(
      p,
      store,
      key,
      { store, orderId, action: "shipment.register", raw },
      async (tx) => {
        await this.order(tx, p, store, orderId);
        await this.purchase.evidence(tx, p, store, data.receipt.attachmentId);
        const old = await tx.procurementShipment.findUnique({
          where: {
            tenantId_storeId_externalId: {
              ...scope(p, store),
              externalId: data.externalId,
            },
          },
        });
        const payloadHash = hash(
          JSON.stringify({ orderId, receipt: data.receipt }),
        );
        if (old) {
          if (old.payloadHash !== payloadHash)
            fail("SHIPMENT_CONFLICT", "发货来源编号已用于不同内容", 409);
          return old;
        }
        const row = await tx.procurementShipment.create({
          data: {
            ...scope(p, store),
            orderId,
            externalId: data.externalId,
            payload: json(data.receipt),
            payloadHash,
          },
        });
        await this.purchase.audit(
          tx,
          p,
          store,
          "shipment.register",
          row.id,
          row,
        );
        return row;
      },
    )) as { id: string };
    const config = await this.db.procurementConfig.findUnique({
      where: { storeId: store },
    });
    if (config?.autoReceive) return this.processShipment(p, store, result.id);
    return this.db.procurementShipment.findUniqueOrThrow({
      where: { id: result.id },
    });
  }
  async processShipment(p: Principal, store: string, shipmentId: string) {
    await this.permit(p, store);
    await this.purchase.permit(p, store, "purchase.approve");
    const ship = await this.db.procurementShipment.findFirst({
      where: { ...scope(p, store), id: shipmentId },
    });
    if (!ship) fail("NOT_FOUND", "发货来源不存在", 404);
    if (ship.status === "CANCELLED")
      fail("INVALID_STATE", "已取消发货不能收货");
    if (ship.purchaseId) return ship;
    const order = await this.order(this.db, p, store, ship.orderId);
    try {
      await this.receive(
        p,
        store,
        ship.orderId,
        { ...(ship.payload as object), expectedVersion: order.version },
        "shipment_" + shipmentId + "_" + order.version,
        shipmentId,
      );
    } catch (e) {
      const message = e instanceof Error ? e.message : "自动收货失败";
      await this.db.procurementShipment.updateMany({
        where: {
          id: shipmentId,
          purchaseId: null,
          status: { not: "CANCELLED" },
        },
        data: { status: "ERROR", error: message.slice(0, 500) },
      });
    }
    return this.db.procurementShipment.findUniqueOrThrow({
      where: { id: shipmentId },
    });
  }
  async cancelShipment(
    p: Principal,
    store: string,
    shipmentId: string,
    raw: unknown,
    key: unknown,
  ) {
    await this.permit(p, store);
    await this.purchase.permit(p, store, "purchase.approve");
    const data = z
      .object({ reason: z.string().min(1).max(500), attachmentId: id })
      .strict()
      .parse(raw);
    return this.ops.operation(
      p,
      store,
      key,
      { store, shipmentId, action: "shipment.cancel", raw },
      async (tx) => {
        const ship = await tx.procurementShipment.findFirst({
          where: { ...scope(p, store), id: shipmentId },
        });
        if (!ship) fail("NOT_FOUND", "发货不存在", 404);
        if (ship.purchaseId)
          fail("DEPENDENCY_EXISTS", "已收货发货须走采购退货");
        await this.purchase.evidence(tx, p, store, data.attachmentId);
        const result = await tx.procurementShipment.update({
          where: { id: shipmentId },
          data: { status: "CANCELLED", error: data.reason },
        });
        await this.purchase.audit(
          tx,
          p,
          store,
          "shipment.cancel",
          shipmentId,
          { result, evidence: data },
          ship,
        );
        return result;
      },
    );
  }
  async list(p: Principal, store: string) {
    await this.purchase.permit(p, store);
    return {
      config: await this.config(p, store),
      requests: await this.db.procurementRequest.findMany({
        where: scope(p, store),
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      orders: await this.db.procurementOrder.findMany({
        where: scope(p, store),
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      shipments: await this.db.procurementShipment.findMany({
        where: scope(p, store),
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
    };
  }
  async detail(p: Principal, store: string, orderId: string) {
    await this.purchase.permit(p, store);
    const row = await this.order(this.db, p, store, orderId);
    return {
      ...row,
      snapshotHash: snapshotHash(row.snapshot),
      lines: await this.db.procurementOrderLine.findMany({
        where: { orderId },
        orderBy: { position: "asc" },
      }),
      receipts: await this.db.purchase.findMany({
        where: { ...scope(p, store), orderId },
      }),
      budgetEvents: await this.db.orderBudgetEvent.findMany({
        where: { orderId },
        orderBy: { createdAt: "asc" },
      }),
    };
  }
}
@Controller("stores/:storeId/procurement")
@UseGuards(AuthGuard)
export class ProcurementController {
  constructor(private readonly service: ProcurementService) {}
  @Get() list(@Req() r: AuthRequest, @Param("storeId") s: string) {
    return this.service.list(r.principal, s);
  }
  @Post("config") config(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Body() b: unknown,
  ) {
    return this.service.configure(
      r.principal,
      s,
      b,
      r.headers["idempotency-key"],
    );
  }
  @Post("requests") request(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Body() b: unknown,
  ) {
    return this.service.request(
      r.principal,
      s,
      b,
      r.headers["idempotency-key"],
    );
  }
  @Post("requests/:id/approve") requestApprove(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Param("id") id: string,
    @Body() b: unknown,
  ) {
    return this.service.request(
      r.principal,
      s,
      b,
      r.headers["idempotency-key"],
      id,
      true,
    );
  }
  @Post("requests/:id/draft") requestEdit(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Param("id") id: string,
    @Body() b: unknown,
  ) {
    return this.service.request(
      r.principal,
      s,
      b,
      r.headers["idempotency-key"],
      id,
    );
  }
  @Post("orders") create(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Body() b: unknown,
  ) {
    return this.service.save(r.principal, s, b, r.headers["idempotency-key"]);
  }
  @Get("orders/:id") detail(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Param("id") id: string,
  ) {
    return this.service.detail(r.principal, s, id);
  }
  @Post("orders/:id/draft") edit(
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
  @Post("orders/:id/approve") approve(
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
  @Post("orders/:id/receive") receive(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Param("id") id: string,
    @Body() b: unknown,
  ) {
    return this.service.receive(
      r.principal,
      s,
      id,
      b,
      r.headers["idempotency-key"],
    );
  }
  @Post("orders/:id/cancel") cancel(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Param("id") id: string,
    @Body() b: unknown,
  ) {
    return this.service.cancel(
      r.principal,
      s,
      id,
      b,
      r.headers["idempotency-key"],
    );
  }
  @Post("orders/:id/shipments") shipment(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Param("id") id: string,
    @Body() b: unknown,
  ) {
    return this.service.shipment(
      r.principal,
      s,
      id,
      b,
      r.headers["idempotency-key"],
    );
  }
  @Post("shipments/:id/process") process(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Param("id") id: string,
  ) {
    return this.service.processShipment(r.principal, s, id);
  }
  @Post("shipments/:id/cancel") cancelShipment(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Param("id") id: string,
    @Body() b: unknown,
  ) {
    return this.service.cancelShipment(
      r.principal,
      s,
      id,
      b,
      r.headers["idempotency-key"],
    );
  }
}
