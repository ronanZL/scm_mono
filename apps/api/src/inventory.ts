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
import { Access, AuthGuard, AuthRequest, Principal } from "./auth";
import { Database } from "./database";
import { MasterService } from "./master";
import { InventoryEngine, StockContext, Tx } from "./inventory-engine";
import { day, id, positive, version } from "./purchase-schemas";
import { decimal } from "./schemas";
import { allocate, dec, exactAmount, money } from "./purchase-money";
import { fail } from "./errors";
const json = (v: unknown) =>
  JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
const scope = (p: Principal, storeId: string) => ({
  tenantId: p.tenantId,
  storeId,
});
const inputSchema = z
  .object({
    kind: z.enum([
      "OPENING",
      "COUNT",
      "ISSUE",
      "LOSS",
      "MOVE",
      "TRANSFER",
      "ADJUST",
    ]),
    warehouseId: id,
    targetStoreId: id.optional(),
    targetWarehouseId: id.optional(),
    businessDate: day,
    reason: z.string().trim().min(1).max(500),
    attachmentId: id.optional(),
    sourcePurchaseId: id.optional(),
    businessConfirmation: z.string().trim().max(100).optional(),
    financeConfirmation: z.string().trim().max(100).optional(),
    lines: z
      .array(
        z
          .object({
            itemId: id,
            targetItemId: id.optional(),
            quantity: decimal,
            amount: z
              .string()
              .regex(/^-?(0|[1-9]\d{0,11})(\.\d{1,6})?$/)
              .optional(),
            batchCode: z.string().max(100).optional(),
            expiresAt: day.optional(),
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict();
const actionSchema = z.object({ expectedVersion: version }).strict();
const reasonSchema = z
  .object({
    expectedVersion: version,
    reason: z.string().trim().min(1).max(500),
    attachmentId: id,
    businessDate: day,
  })
  .strict();
const transitSchema = reasonSchema
  .extend({
    kind: z.enum(["RECEIVE", "RETURN", "WRITE_OFF"]),
    quantity: positive,
  })
  .strict();
type Input = z.infer<typeof inputSchema>;

@Injectable()
export class InventoryService {
  constructor(
    private readonly db: Database,
    private readonly access: Access,
    private readonly ops: MasterService,
    private readonly engine: InventoryEngine,
  ) {}
  async permit(p: Principal, store: string, cap = "inventory.view") {
    await this.access.require(p, store, "inventory.view");
    await this.access.require(p, store, "prices.view");
    return this.access.require(p, store, cap);
  }
  async evidence(tx: Tx, p: Principal, store: string, attachmentId?: string) {
    if (!attachmentId) return;
    await this.access.require(p, store, "attachments.view");
    if (
      !(await tx.attachment.findFirst({
        where: { ...scope(p, store), id: attachmentId },
      }))
    )
      fail("INVALID_ATTACHMENT", "凭证不属于当前门店");
  }
  async date(p: Principal, store: string, date: string, attachmentId?: string) {
    const s = await this.permit(p, store);
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: s.timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    if (date > today) fail("FUTURE_DATE", "业务日期不能晚于门店今天");
    if (date < today) {
      await this.access.require(p, store, "inventory.backdate");
      if (!attachmentId) fail("BACKDATE_EVIDENCE", "补录必须提供凭证");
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
  async get(tx: Tx, p: Principal, store: string, id: string) {
    const row = await tx.inventoryDocument.findFirst({
      where: { ...scope(p, store), id },
    });
    if (!row) fail("NOT_FOUND", "库存来源单不存在或无权访问", 404);
    return row;
  }
  async references(
    tx: Tx,
    p: Principal,
    store: string,
    input: Input,
    cap: string,
  ) {
    await this.engine.reference(
      tx,
      p.tenantId,
      store,
      input.warehouseId,
      "warehouses",
    );
    if (new Set(input.lines.map((l) => l.itemId)).size !== input.lines.length)
      fail("DUPLICATE_LINE", "同一物品请合并为一行");
    const moved = input.kind === "MOVE" || input.kind === "TRANSFER";
    if (moved) {
      if (!input.targetWarehouseId) fail("TARGET_REQUIRED", "请选择调入仓库");
      const target = input.kind === "MOVE" ? store : input.targetStoreId;
      if (!target || (input.kind === "TRANSFER" && target === store))
        fail("TARGET_REQUIRED", "跨店调拨请选择不同门店");
      const a = await this.permit(p, store, cap),
        b = await this.permit(p, target, cap);
      if (a.currency !== b.currency)
        fail(
          "CURRENCY_MISMATCH",
          "跨币种调拨须先明确换算口径，本阶段不自动换汇",
        );
      await this.engine.reference(
        tx,
        p.tenantId,
        target,
        input.targetWarehouseId,
        "warehouses",
      );
      if (target === store && input.targetWarehouseId === input.warehouseId)
        fail("SAME_WAREHOUSE", "调入调出仓库不能相同");
    } else if (input.targetStoreId || input.targetWarehouseId)
      fail("INVALID_TARGET", "此单据不需要调入门店或仓库");
    for (const line of input.lines) {
      const item = await this.engine.reference(
        tx,
        p.tenantId,
        store,
        line.itemId,
        "items",
      );
      if (input.kind === "TRANSFER") {
        if (!line.targetItemId)
          fail("TARGET_REQUIRED", "请明确调入门店的对应物品");
        const target = await this.engine.reference(
          tx,
          p.tenantId,
          input.targetStoreId!,
          line.targetItemId,
          "items",
        );
        const a = await this.engine.reference(
          tx,
          p.tenantId,
          store,
          item.data.unitId,
          "units",
        );
        const b = await this.engine.reference(
          tx,
          p.tenantId,
          input.targetStoreId!,
          target.data.unitId,
          "units",
        );
        if (a.code !== b.code)
          fail(
            "UNIT_MISMATCH",
            "跨店对应物品基本单位编码须一致，不自动推测换算",
          );
      }
      if (
        !["COUNT", "ADJUST"].includes(input.kind) &&
        dec(line.quantity).lte(0)
      )
        fail("INVALID_QUANTITY", "数量必须大于零");
      if (input.kind === "ADJUST" && line.quantity !== "0")
        fail("INVALID_QUANTITY", "金额调整不修改库存数量，请填0");
      if (
        !["OPENING", "ADJUST"].includes(input.kind) &&
        line.amount !== undefined
      )
        fail("COST_INPUT_FORBIDDEN", "此单据成本由库存来源自动计算，不能手填");
      if (input.kind !== "OPENING" && (line.batchCode || line.expiresAt))
        fail("BATCH_INPUT_FORBIDDEN", "批次和保质期由库存来源继承");
    }
    if (
      input.sourcePurchaseId &&
      !(await tx.purchase.findFirst({
        where: { ...scope(p, store), id: input.sourcePurchaseId },
      }))
    )
      fail("INVALID_REFERENCE", "晚入库纠正来源不存在");
    await this.evidence(tx, p, store, input.attachmentId);
  }
  async save(
    p: Principal,
    store: string,
    raw: unknown,
    key: unknown,
    documentId?: string,
  ) {
    await this.permit(p, store, "inventory.edit");
    const edit = documentId
      ? z
          .object({ expectedVersion: version, data: inputSchema })
          .strict()
          .parse(raw)
      : null;
    const input = edit ? edit.data : inputSchema.parse(raw);
    await this.date(p, store, input.businessDate, input.attachmentId);
    if (input.targetStoreId)
      await this.permit(p, input.targetStoreId, "inventory.edit");
    return this.ops.operation(
      p,
      store,
      key,
      { store, documentId, action: "inventory.save", raw },
      async (tx) => {
        const old = documentId
          ? await this.get(tx, p, store, documentId)
          : null;
        if (
          old &&
          (old.status !== "DRAFT" || old.version !== edit!.expectedVersion)
        )
          fail("VERSION_CONFLICT", "仅当前草稿可以编辑", 409);
        await this.references(tx, p, store, input, "inventory.edit");
        const observed: Record<string, { quantity: string; cost: string }> = {};
        for (const l of input.lines) {
          const b = await this.engine.balance(
            tx,
            p.tenantId,
            store,
            input.warehouseId,
            l.itemId,
          );
          observed[l.itemId] = {
            quantity: b.quantity.toString(),
            cost: b.cost.toString(),
          };
        }
        const values = {
          kind: input.kind,
          targetStoreId: input.kind === "TRANSFER" ? input.targetStoreId : null,
          businessDate: new Date(input.businessDate),
          input: json({ data: input, observed }),
        };
        const result = old
          ? await tx.inventoryDocument.update({
              where: { id: old.id },
              data: { ...values, version: { increment: 1 } },
            })
          : await tx.inventoryDocument.create({
              data: { ...scope(p, store), ...values },
            });
        await this.audit(
          tx,
          p,
          store,
          "inventory.draft",
          result.id,
          result,
          old,
        );
        return result;
      },
      input.targetStoreId ? [input.targetStoreId] : [],
    );
  }
  async approve(
    p: Principal,
    store: string,
    documentId: string,
    raw: unknown,
    key: unknown,
  ) {
    await this.permit(p, store, "inventory.approve");
    const action = actionSchema.parse(raw);
    const initial = await this.get(this.db, p, store, documentId);
    if (initial.targetStoreId)
      await this.permit(p, initial.targetStoreId, "inventory.approve");
    return this.ops.operation(
      p,
      store,
      key,
      { store, documentId, action: "inventory.approve", raw },
      async (tx) => {
        const old = await this.get(tx, p, store, documentId);
        if (old.status !== "DRAFT" || old.version !== action.expectedVersion)
          fail("VERSION_CONFLICT", "单据已生效或修改", 409);
        const wrapper = old.input as any,
          input = inputSchema.parse(wrapper.data);
        await this.references(tx, p, store, input, "inventory.approve");
        await this.date(p, store, input.businessDate, input.attachmentId);
        const policy = await this.engine.policy(tx, store);
        const c: StockContext = {
          ...scope(p, store),
          documentId,
          businessDate: old.businessDate,
          action: input.kind,
        };
        // Preflight all blocking differences before any stock movement is created.
        let blocked = "";
        for (const l of input.lines) {
          const b = await this.engine.balance(
            tx,
            p.tenantId,
            store,
            input.warehouseId,
            l.itemId,
          );
          if (
            input.kind === "COUNT" &&
            (b.quantity.toString() !== wrapper.observed[l.itemId].quantity ||
              b.cost.toString() !== wrapper.observed[l.itemId].cost)
          )
            fail(
              "COUNT_STALE",
              "盘点后库存已变动，请重新核对实盘数量并保存",
              409,
            );
          if (
            input.kind === "COUNT" &&
            dec(l.quantity).gt(b.quantity) &&
            (!b.quantity.gt(0) || !b.cost.gt(0))
          )
            blocked =
              "盘盈缺少有效移动加权成本来源；先补有效期初或采购来源，再重新盘点。";
          if (input.kind === "ADJUST" && b.quantity.isZero())
            blocked =
              "零库存金额差异，不得摊入未来新入库；记录证据后由业务与财务另行处理。";
        }
        if (blocked) {
          const result = await tx.inventoryDocument.update({
            where: { id: documentId },
            data: {
              status: "BLOCKED",
              version: { increment: 1 },
              resolution: json({ reason: blocked }),
            },
          });
          await this.audit(
            tx,
            p,
            store,
            "inventory.blocked",
            documentId,
            result,
            old,
          );
          return result;
        }
        for (const l of input.lines) {
          const b = await this.engine.balance(
            tx,
            p.tenantId,
            store,
            input.warehouseId,
            l.itemId,
          );
          if (input.kind === "OPENING") {
            if (
              !input.businessConfirmation ||
              !input.financeConfirmation ||
              !input.attachmentId
            )
              fail(
                "OPENING_CONFIRMATION_REQUIRED",
                "期初须有业务和财务确认说明及凭证",
              );
            if (
              await tx.inventoryEntry.count({
                where: {
                  ...scope(p, store),
                  warehouseId: input.warehouseId,
                  itemId: l.itemId,
                },
              })
            )
              fail("OPENING_EXISTS", "已有库存历史，不允许再录期初");
            const cost = exactAmount(positive.parse(l.amount), policy.currency);
            await this.engine.add(tx, c, {
              warehouseId: input.warehouseId,
              itemId: l.itemId,
              quantity: l.quantity,
              cost: cost.toString(),
              batchCode: l.batchCode,
              expiresAt: l.expiresAt ? new Date(l.expiresAt) : undefined,
            });
          } else if (input.kind === "COUNT") {
            const difference = dec(l.quantity).minus(b.quantity);
            if (difference.gt(0))
              await this.engine.add(
                tx,
                { ...c, action: "COUNT_GAIN" },
                {
                  warehouseId: input.warehouseId,
                  itemId: l.itemId,
                  quantity: difference.toString(),
                  cost: money(
                    b.cost.mul(difference).div(b.quantity),
                    policy.currency,
                    policy.rounding,
                  ).toString(),
                },
              );
            if (difference.lt(0))
              await this.engine.take(
                tx,
                { ...c, action: "COUNT_LOSS" },
                input.warehouseId,
                l.itemId,
                difference.abs().toString(),
              );
          } else if (input.kind === "ADJUST") {
            if (!l.amount || dec(l.amount).isZero() || !input.attachmentId)
              fail("ADJUSTMENT_EVIDENCE", "金额差异须填写非零金额及凭证");
            const delta = exactAmount(l.amount, policy.currency);
            const layers = await tx.inventoryLayer.findMany({
              where: {
                ...scope(p, store),
                warehouseId: input.warehouseId,
                itemId: l.itemId,
                remaining: { gt: 0 },
              },
              orderBy: { id: "asc" },
            });
            const parts = allocate(
              delta.abs(),
              layers.map((x) =>
                dec(delta.lt(0) ? x.remainingCost : x.remaining),
              ),
              policy.currency,
              policy.rounding,
            );
            for (let i = 0; i < layers.length; i++) {
              const amount = delta.lt(0) ? parts[i].neg() : parts[i];
              if (dec(layers[i].remainingCost).plus(amount).lt(0))
                fail("NEGATIVE_COST", "金额调整不能造成负库存金额");
              await tx.inventoryLayer.update({
                where: { id: layers[i].id },
                data: { remainingCost: { increment: amount } },
              });
              await this.engine.entry(tx, c, layers[i], 0, amount);
            }
          } else {
            const parts = await this.engine.take(
              tx,
              c,
              input.warehouseId,
              l.itemId,
              l.quantity,
            );
            if (input.kind === "MOVE")
              for (const part of parts)
                await this.engine.add(
                  tx,
                  { ...c, action: "MOVE_IN" },
                  {
                    warehouseId: input.targetWarehouseId!,
                    itemId: l.itemId,
                    quantity: part.quantity.toString(),
                    cost: part.cost.toString(),
                    sourceLayerId: part.layer.id,
                    batchCode: part.layer.batchCode,
                    expiresAt: part.layer.expiresAt,
                    acquiredAt: part.layer.acquiredAt,
                  },
                );
            if (input.kind === "TRANSFER")
              for (const part of parts)
                await tx.inventoryTransit.create({
                  data: {
                    ...scope(p, store),
                    targetStoreId: input.targetStoreId!,
                    documentId,
                    sourceLayerId: part.layer.id,
                    targetItemId: l.targetItemId!,
                    targetWarehouseId: input.targetWarehouseId!,
                    quantity: part.quantity,
                    cost: part.cost,
                    remaining: part.quantity,
                    remainingCost: part.cost,
                  },
                });
          }
        }
        const result = await tx.inventoryDocument.update({
          where: { id: documentId },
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
          "inventory.approve",
          documentId,
          result,
          old,
        );
        return result;
      },
      initial.targetStoreId ? [initial.targetStoreId] : [],
    );
  }
  async reverse(
    p: Principal,
    store: string,
    documentId: string,
    raw: unknown,
    key: unknown,
  ) {
    await this.permit(p, store, "inventory.approve");
    const data = reasonSchema.parse(raw);
    await this.date(p, store, data.businessDate, data.attachmentId);
    const initial = await this.get(this.db, p, store, documentId);
    if (initial.targetStoreId)
      await this.permit(p, initial.targetStoreId, "inventory.approve");
    return this.ops.operation(
      p,
      store,
      key,
      { store, documentId, action: "inventory.reverse", raw },
      async (tx) => {
        const old = await this.get(tx, p, store, documentId);
        if (old.status !== "POSTED" || old.version !== data.expectedVersion)
          fail("VERSION_CONFLICT", "单据未生效或版本变化", 409);
        if (new Date(data.businessDate) < old.businessDate)
          fail("INVALID_DATE", "撤销日期不能早于来源日期");
        await this.evidence(tx, p, store, data.attachmentId);
        const transits = await tx.inventoryTransit.findMany({
          where: { documentId },
        });
        if (transits.some((t) => !t.remaining.eq(t.quantity)))
          fail("DEPENDENCY_EXISTS", "调拨已有收货或差异处理，不能整体撤销");
        const entries = await tx.inventoryEntry.findMany({
          where: { documentId },
          orderBy: { createdAt: "desc" },
        });
        for (const e of entries) {
          if (
            (await tx.inventoryEntry.count({
              where: {
                layerId: e.layerId,
                documentId: { not: documentId },
                createdAt: { gt: old.postedAt! },
              },
            })) ||
            (await tx.inventoryEntry.count({
              where: {
                layerId: e.layerId,
                documentId: null,
                createdAt: { gt: old.postedAt! },
              },
            }))
          )
            fail(
              "DEPENDENCY_EXISTS",
              "来源层已有后续变动，不能反审；请走当前差异处理",
            );
        }
        // Remove incoming layers first, then restore their original FIFO layers.
        for (const e of [...entries].sort((a, b) =>
          b.quantity.comparedTo(a.quantity),
        )) {
          const layer = await tx.inventoryLayer.findUniqueOrThrow({
            where: { id: e.layerId },
          });
          const q = dec(layer.remaining).minus(e.quantity),
            cost = dec(layer.remainingCost).minus(e.cost);
          if (q.lt(0) || cost.lt(0))
            fail("DEPENDENCY_EXISTS", "库存不足，不能撤销");
          await tx.inventoryLayer.update({
            where: { id: layer.id },
            data: { remaining: q, remainingCost: cost },
          });
          if (layer.purchaseLineId)
            await tx.purchaseLine.update({
              where: { id: layer.purchaseLineId },
              data: { remainingQuantity: { decrement: e.quantity } },
            });
          await this.engine.entry(
            tx,
            {
              ...scope(p, e.storeId),
              documentId,
              businessDate: new Date(data.businessDate),
              action: "REVERSE",
            },
            layer,
            dec(e.quantity).neg(),
            dec(e.cost).neg(),
          );
        }
        await tx.inventoryTransit.updateMany({
          where: { documentId },
          data: { remaining: 0, remainingCost: 0, version: { increment: 1 } },
        });
        const result = await tx.inventoryDocument.update({
          where: { id: documentId },
          data: {
            status: "REVERSED",
            version: { increment: 1 },
            resolution: json(data),
          },
        });
        await this.audit(
          tx,
          p,
          store,
          "inventory.reverse",
          documentId,
          result,
          old,
        );
        return result;
      },
      initial.targetStoreId ? [initial.targetStoreId] : [],
    );
  }
  async transit(
    p: Principal,
    store: string,
    transitId: string,
    raw: unknown,
    key: unknown,
  ) {
    const data = transitSchema.parse(raw);
    const initial = await this.db.inventoryTransit.findFirst({
      where: {
        tenantId: p.tenantId,
        id: transitId,
        OR: [{ storeId: store }, { targetStoreId: store }],
      },
    });
    if (!initial) fail("NOT_FOUND", "在途来源不存在", 404);
    for (const s of [initial.storeId, initial.targetStoreId])
      await this.permit(p, s, "inventory.approve");
    await this.date(p, store, data.businessDate, data.attachmentId);
    return this.ops.operation(
      p,
      store,
      key,
      { store, transitId, action: "inventory.transit", raw },
      async (tx) => {
        const row = await tx.inventoryTransit.findUniqueOrThrow({
          where: { id: transitId },
        });
        if (row.version !== data.expectedVersion)
          fail("VERSION_CONFLICT", "在途已变动", 409);
        const document = await tx.inventoryDocument.findUniqueOrThrow({
          where: { id: row.documentId },
        });
        if (
          document.status !== "POSTED" ||
          new Date(data.businessDate) < document.businessDate
        )
          fail("INVALID_STATE", "调出未生效或业务日期早于调出");
        const q = dec(data.quantity);
        if (q.gt(row.remaining)) fail("EXCESS_TRANSIT", "处理数量超过剩余在途");
        await this.evidence(tx, p, store, data.attachmentId);
        const source = await tx.inventoryLayer.findUniqueOrThrow({
          where: { id: row.sourceLayerId },
        });
        const policy = await this.engine.policy(tx, row.storeId);
        const cost = q.eq(row.remaining)
          ? dec(row.remainingCost)
          : money(
              dec(row.remainingCost).mul(q).div(row.remaining),
              policy.currency,
              policy.rounding,
            );
        if (data.kind !== "WRITE_OFF") {
          const target =
              data.kind === "RECEIVE" ? row.targetStoreId : row.storeId,
            warehouseId =
              data.kind === "RECEIVE"
                ? row.targetWarehouseId
                : source.warehouseId,
            itemId = data.kind === "RECEIVE" ? row.targetItemId : source.itemId;
          await this.engine.reference(
            tx,
            p.tenantId,
            target,
            warehouseId,
            "warehouses",
          );
          await this.engine.reference(tx, p.tenantId, target, itemId, "items");
          await this.engine.add(
            tx,
            {
              ...scope(p, target),
              documentId: row.documentId,
              businessDate: new Date(data.businessDate),
              action: "TRANSIT_" + data.kind,
            },
            {
              warehouseId,
              itemId,
              quantity: q.toString(),
              cost: cost.toString(),
              sourceLayerId: source.id,
              batchCode: source.batchCode,
              expiresAt: source.expiresAt,
              acquiredAt: source.acquiredAt,
            },
          );
        }
        await tx.transitEvent.create({
          data: {
            tenantId: p.tenantId,
            transitId,
            kind: data.kind,
            quantity: q,
            cost,
            actorId: p.userId,
            businessDate: new Date(data.businessDate),
            reason: data.reason,
            attachmentId: data.attachmentId,
          },
        });
        const result = await tx.inventoryTransit.update({
          where: { id: transitId },
          data: {
            remaining: { decrement: q },
            remainingCost: { decrement: cost },
            version: { increment: 1 },
          },
        });
        await this.audit(
          tx,
          p,
          store,
          "transit." + data.kind.toLowerCase(),
          transitId,
          result,
          row,
        );
        return result;
      },
      [initial.storeId, initial.targetStoreId],
    );
  }
  async resolve(
    p: Principal,
    store: string,
    documentId: string,
    raw: unknown,
    key: unknown,
  ) {
    await this.permit(p, store, "inventory.approve");
    const data = reasonSchema.parse(raw);
    return this.ops.operation(
      p,
      store,
      key,
      { store, documentId, action: "inventory.resolve", raw },
      async (tx) => {
        const old = await this.get(tx, p, store, documentId);
        if (old.status !== "BLOCKED" || old.version !== data.expectedVersion)
          fail("VERSION_CONFLICT", "差异已处理或版本变化", 409);
        await this.evidence(tx, p, store, data.attachmentId);
        await this.date(p, store, data.businessDate, data.attachmentId);
        const result = await tx.inventoryDocument.update({
          where: { id: documentId },
          data: {
            status: "RESOLVED",
            version: { increment: 1 },
            resolution: json({
              previous: old.resolution,
              handling: data,
              stockChanged: false,
            }),
          },
        });
        await this.audit(
          tx,
          p,
          store,
          "inventory.difference.resolve",
          documentId,
          result,
          old,
        );
        return result;
      },
    );
  }
  async list(p: Principal, store: string) {
    await this.permit(p, store);
    const permitted = (await this.access.stores(p))
      .filter(
        (s) =>
          s.capabilities.includes("inventory.view") &&
          s.capabilities.includes("prices.view"),
      )
      .map((s) => s.id);
    const [documents, layers, transits] = await Promise.all([
      this.db.inventoryDocument.findMany({
        where: scope(p, store),
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      this.db.inventoryLayer.findMany({
        where: { ...scope(p, store), remaining: { gt: 0 } },
        orderBy: [{ acquiredAt: "asc" }, { id: "asc" }],
        take: 1000,
      }),
      this.db.inventoryTransit.findMany({
        where: {
          tenantId: p.tenantId,
          storeId: { in: permitted },
          targetStoreId: { in: permitted },
          OR: [{ storeId: store }, { targetStoreId: store }],
        },
        orderBy: { id: "asc" },
        take: 100,
      }),
    ]);
    return { documents, layers, transits };
  }
  async detail(p: Principal, store: string, documentId: string) {
    await this.permit(p, store);
    const doc = await this.get(this.db, p, store, documentId);
    if (doc.targetStoreId) await this.permit(p, doc.targetStoreId);
    return {
      ...doc,
      entries: await this.db.inventoryEntry.findMany({
        where: { documentId },
        orderBy: { createdAt: "asc" },
      }),
      transits: await this.db.inventoryTransit.findMany({
        where: { documentId },
      }),
    };
  }
}
@Controller("stores/:storeId/inventory")
@UseGuards(AuthGuard)
export class InventoryController {
  constructor(private readonly service: InventoryService) {}
  @Get() list(@Req() r: AuthRequest, @Param("storeId") s: string) {
    return this.service.list(r.principal, s);
  }
  @Post() save(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Body() b: unknown,
  ) {
    return this.service.save(r.principal, s, b, r.headers["idempotency-key"]);
  }
  @Post("transit/:id") transit(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Param("id") id: string,
    @Body() b: unknown,
  ) {
    return this.service.transit(
      r.principal,
      s,
      id,
      b,
      r.headers["idempotency-key"],
    );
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
  @Post(":id/reverse") reverse(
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
  @Post(":id/resolve") resolve(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Param("id") id: string,
    @Body() b: unknown,
  ) {
    return this.service.resolve(
      r.principal,
      s,
      id,
      b,
      r.headers["idempotency-key"],
    );
  }
}
