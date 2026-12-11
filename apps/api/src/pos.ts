import {
  Body,
  Controller,
  Get,
  HttpException,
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
import { Database } from "./database";
import { fail } from "./errors";
import { InventoryEngine, Tx } from "./inventory-engine";
import { MasterService } from "./master";
import { dec, exactAmount, money } from "./purchase-money";
import { day, id, positive, version } from "./purchase-schemas";
import { decimal } from "./schemas";
import { InventoryService } from "./inventory";
import { snapshotHash } from "./purchase";

const json = (v: unknown) =>
  JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
const scope = (p: Principal, storeId: string) => ({
  tenantId: p.tenantId,
  storeId,
});
const external = z.string().trim().min(1).max(120);
// This is an internal normalized contract, NOT a claim about an upstream POS API.
export const posSnapshotSchema = z
  .object({
    contract: z.literal("scm-pos-v1"),
    externalStoreId: external,
    orderId: external,
    sourceVersion: version.max(2147483647),
    sourceUpdatedAt: z.iso.datetime({ offset: true }),
    businessDate: day,
    currency: z.string().regex(/^[A-Z]{3}$/),
    status: z.enum(["OPEN", "COMPLETED", "CANCELLED"]),
    refunds: z
      .array(
        z
          .object({ refundId: external, lineId: external, amount: decimal })
          .strict(),
      )
      .max(200)
      .default([]),
    lines: z
      .array(
        z
          .object({
            lineId: external,
            menuKey: external,
            quantity: decimal,
            preparedQuantity: decimal.nullable(),
            gross: decimal,
            discount: decimal,
            refund: decimal,
            tax: decimal,
            tip: decimal,
          })
          .strict(),
      )
      .max(100),
  })
  .strict();
const batchSchema = z
  .object({
    sourceBatchId: external,
    expectedCursor: z.string().max(500).nullable(),
    nextCursor: z.string().max(500).nullable(),
    events: z
      .array(
        z
          .object({
            eventId: external,
            payload: z.record(z.string(), z.unknown()),
          })
          .strict(),
      )
      .min(1)
      .max(50)
      .refine(
        (events) =>
          new Set(events.map((e) => e.eventId)).size === events.length,
        "同批次事件编号须唯一",
      ),
  })
  .strict();
const componentsSchema = z
  .array(z.object({ warehouseId: id, itemId: id, quantity: positive }).strict())
  .min(1)
  .max(30);
type Recipe = {
  id: string;
  revision: number;
  components: {
    warehouseId: string;
    itemId: string;
    unitId: string;
    quantity: string;
  }[];
};

@Injectable()
export class PosService {
  constructor(
    private readonly db: Database,
    private readonly access: Access,
    private readonly ops: MasterService,
    private readonly engine: InventoryEngine,
    private readonly inventory: InventoryService,
  ) {}
  async permit(p: Principal, store: string, cap = "pos.view") {
    await this.access.require(p, store, "pos.view");
    await this.access.require(p, store, "prices.view");
    return this.access.require(p, store, cap);
  }
  async connection(tx: Tx, p: Principal, store: string, connectionId: string) {
    const c = await tx.posConnection.findFirst({
      where: { ...scope(p, store), id: connectionId },
    });
    if (!c) fail("NOT_FOUND", "POS连接不存在或无权访问", 404);
    return c;
  }
  async audit(
    tx: Tx,
    p: Principal,
    store: string,
    action: string,
    entityId: string,
    after: unknown,
  ) {
    await tx.auditEvent.create({
      data: {
        ...scope(p, store),
        actorId: p.userId,
        action,
        entityId,
        after: json(after),
      },
    });
  }
  async createConnection(
    p: Principal,
    store: string,
    raw: unknown,
    key: unknown,
  ) {
    await this.permit(p, store, "pos.configure");
    const input = z
      .object({ code: external, externalStoreId: external })
      .strict()
      .parse(raw);
    return this.ops.operation(
      p,
      store,
      key,
      { action: "pos.connection", raw },
      async (tx) => {
        if (
          await tx.posConnection.count({
            where: {
              ...scope(p, store),
              externalStoreId: input.externalStoreId,
            },
          })
        )
          fail(
            "CONNECTION_EXISTS",
            "此门店已有该上游门店连接，请复用原连接以免重复入账",
            409,
          );
        const row = await tx.posConnection.create({
          data: { ...scope(p, store), ...input },
        });
        await this.audit(tx, p, store, "pos.connection.create", row.id, row);
        return row;
      },
    );
  }
  async saveBom(p: Principal, store: string, raw: unknown, key: unknown) {
    await this.permit(p, store, "pos.configure");
    const input = z
      .object({
        connectionId: id,
        menuKey: external,
        name: z.string().trim().min(1).max(160),
        expectedRevision: z.number().int().min(0),
        components: componentsSchema,
      })
      .strict()
      .parse(raw);
    return this.ops.operation(
      p,
      store,
      key,
      { action: "pos.bom", raw },
      async (tx) => {
        await this.connection(tx, p, store, input.connectionId);
        const last = await tx.posBom.findFirst({
          where: { connectionId: input.connectionId, menuKey: input.menuKey },
          orderBy: { revision: "desc" },
        });
        if ((last?.revision || 0) !== input.expectedRevision)
          fail("VERSION_CONFLICT", "成本卡已更新，请刷新", 409);
        if (
          new Set(input.components.map((c) => c.warehouseId + c.itemId))
            .size !== input.components.length
        )
          fail("DUPLICATE_COMPONENT", "同仓库相同物料请合并用量");
        const components = [];
        for (const c of input.components) {
          await this.engine.reference(
            tx,
            p.tenantId,
            store,
            c.warehouseId,
            "warehouses",
          );
          const item = await this.engine.reference(
            tx,
            p.tenantId,
            store,
            c.itemId,
            "items",
          );
          components.push({ ...c, unitId: item.data.unitId });
        }
        const row = await tx.posBom.create({
          data: {
            ...scope(p, store),
            connectionId: input.connectionId,
            menuKey: input.menuKey,
            name: input.name,
            revision: input.expectedRevision + 1,
            components: json(components),
          },
        });
        await this.audit(tx, p, store, "pos.bom.version", row.id, row);
        return row;
      },
    );
  }
  async ingest(
    p: Principal,
    store: string,
    connectionId: string,
    raw: unknown,
    key: unknown,
  ) {
    const shop = await this.permit(p, store, "pos.sync");
    const input = batchSchema.parse(raw);
    return this.ops.operation(
      p,
      store,
      key,
      { action: "pos.ingest", connectionId, raw },
      async (tx) => {
        const c = await this.connection(tx, p, store, connectionId);
        const requestHash = snapshotHash(input);
        const old = await tx.posBatch.findUnique({
          where: {
            connectionId_sourceBatchId: {
              connectionId,
              sourceBatchId: input.sourceBatchId,
            },
          },
        });
        if (old) {
          if (old.requestHash !== requestHash)
            fail("BATCH_CONFLICT", "同一批次编号的内容发生变化", 409);
          return old.result;
        }
        if (c.cursor !== input.expectedCursor)
          fail("CURSOR_CONFLICT", "同步游标已推进，请读取当前游标", 409);
        const batch = await tx.posBatch.create({
          data: {
            ...scope(p, store),
            connectionId,
            sourceBatchId: input.sourceBatchId,
            requestHash,
            raw: json(input),
            result: {},
          },
        });
        const results = [];
        for (const envelope of input.events) {
          const payloadHash = snapshotHash(envelope.payload);
          const duplicate = await tx.posEvent.findUnique({
            where: {
              connectionId_externalId: {
                connectionId,
                externalId: envelope.eventId,
              },
            },
          });
          if (duplicate) {
            // Conflicting source payload remains in the immutable batch; do not overwrite the original event.
            if (duplicate.payloadHash !== payloadHash) {
              const conflict = await tx.posEvent.create({
                data: {
                  ...scope(p, store),
                  connectionId,
                  batchId: batch.id,
                  externalId: "conflict:" + hash(batch.id + envelope.eventId),
                  payloadHash,
                  raw: json(envelope.payload),
                  status: "CONFLICT",
                  error: "同一上游事件编号出现不同内容，须核对上游版本",
                },
              });
              results.push(conflict);
            } else results.push(duplicate);
            continue;
          }
          const event = await tx.posEvent.create({
            data: {
              ...scope(p, store),
              connectionId,
              batchId: batch.id,
              externalId: envelope.eventId,
              payloadHash,
              raw: json(envelope.payload),
              status: "RECEIVED",
            },
          });
          const parsed = posSnapshotSchema.safeParse(envelope.payload);
          let error = parsed.success
            ? ""
            : "字段不符合 scm-pos-v1；请检查稳定ID、完整快照、版本、金额和制作数量";
          if (parsed.success) {
            const v = parsed.data;
            const today = new Intl.DateTimeFormat("en-CA", {
              timeZone: shop.timeZone,
              year: "numeric",
              month: "2-digit",
              day: "2-digit",
            }).format(new Date());
            if (v.businessDate > today) error = "销售业务日不能晚于门店今天";
            if (
              v.externalStoreId !== c.externalStoreId ||
              v.currency !== shop.currency
            )
              error = "门店映射或币种不一致";
            if (new Set(v.lines.map((l) => l.lineId)).size !== v.lines.length)
              error = "订单行编号重复";
            if (
              new Set(v.refunds.map((r) => r.refundId)).size !==
                v.refunds.length ||
              v.refunds.some((r) => !v.lines.some((l) => l.lineId === r.lineId))
            )
              error = "退款编号重复或没有对应销售行";
            for (const l of v.lines) {
              const refunded = v.refunds
                .filter((r) => r.lineId === l.lineId)
                .reduce((sum, r) => sum.plus(r.amount), dec(0));
              if (!refunded.eq(l.refund))
                error =
                  "累计退款必须等于稳定退款编号对应的明细合计，不能只传无来源金额";
              if (dec(l.discount).plus(l.refund).gt(l.gross))
                error = "商品折扣与累计退款超过商品原额";
              try {
                for (const refund of v.refunds)
                  exactAmount(refund.amount, v.currency);
                for (const value of [
                  l.gross,
                  l.discount,
                  l.refund,
                  l.tax,
                  l.tip,
                ])
                  exactAmount(value, v.currency);
              } catch {
                error = "金额精度不符合币种";
              }
            }
            if (!error) {
              const orderHash = snapshotHash(v);
              const previous = await tx.posOrder.findUnique({
                where: {
                  connectionId_externalId: {
                    connectionId,
                    externalId: v.orderId,
                  },
                },
              });
              if (previous && v.sourceVersion <= previous.sourceVersion) {
                const status =
                  v.sourceVersion < previous.sourceVersion
                    ? "STALE"
                    : previous.payloadHash === orderHash
                      ? "DUPLICATE"
                      : "CONFLICT";
                results.push(
                  await tx.posEvent.update({
                    where: { id: event.id },
                    data: {
                      orderId: previous.id,
                      status,
                      error:
                        status === "CONFLICT" ? "同一订单版本内容冲突" : null,
                    },
                  }),
                );
                continue;
              }
              const previousLines = previous
                ? await tx.posLine.findMany({ where: { orderId: previous.id } })
                : [];
              const previousRefunds = await tx.posRefund.findMany({
                where: {
                  connectionId,
                  OR: [
                    { externalId: { in: v.refunds.map((r) => r.refundId) } },
                    ...(previous ? [{ orderId: previous.id }] : []),
                  ],
                },
              });
              if (previousRefunds.some((r) => r.orderId !== previous?.id))
                error = "退款编号已用于其它订单，不能重复计入";
              if (
                previousRefunds.some(
                  (r) =>
                    !v.refunds.some(
                      (n) =>
                        n.refundId === r.externalId &&
                        n.lineId === r.externalLineId,
                    ),
                )
              )
                error =
                  "退款来源不得删除或换行；撤销退款须显式更新原编号金额为零";
              if (
                previous &&
                (previous.businessDate.toISOString().slice(0, 10) !==
                  v.businessDate ||
                  new Date(v.sourceUpdatedAt) < previous.sourceUpdatedAt)
              )
                error = "业务日变更或更新时间倒退，须核对上游更正语义";
              if (
                previousLines.some(
                  (l) => !v.lines.some((n) => n.lineId === l.externalId),
                )
              )
                error = "完整快照丢失旧行；取消行也须保留稳定ID与累计制作事实";
              if (
                previousLines.some(
                  (l) =>
                    v.lines.find((n) => n.lineId === l.externalId)?.menuKey !==
                      l.menuKey && dec(l.consumedQuantity).gt(0),
                )
              )
                error = "已扣料行的菜品标识发生变化，须通过差异处理";
              if (!error) {
                const values = {
                  sourceVersion: v.sourceVersion,
                  payloadHash: orderHash,
                  eventId: event.id,
                  businessDate: new Date(v.businessDate),
                  sourceUpdatedAt: new Date(v.sourceUpdatedAt),
                  status: v.status,
                  currency: v.currency,
                };
                const order = previous
                  ? await tx.posOrder.update({
                      where: { id: previous.id },
                      data: values,
                    })
                  : await tx.posOrder.create({
                      data: {
                        ...scope(p, store),
                        connectionId,
                        externalId: v.orderId,
                        ...values,
                      },
                    });
                for (const l of v.lines) {
                  const before = previousLines.find(
                    (x) => x.externalId === l.lineId,
                  );
                  const { lineId, ...line } = l;
                  const issue =
                    l.preparedQuantity === null
                      ? "制作事实缺失，禁止推测扣料"
                      : before &&
                          dec(l.preparedQuantity).lt(before.consumedQuantity)
                        ? "制作数量少于已扣料数量，需核对差异；退款不会自动恢复原料"
                        : null;
                  const values = {
                    ...line,
                    error: issue,
                    ...(before?.menuKey !== l.menuKey
                      ? { recipe: Prisma.DbNull }
                      : {}),
                  };
                  if (before)
                    await tx.posLine.update({
                      where: { id: before.id },
                      data: values,
                    });
                  else
                    await tx.posLine.create({
                      data: {
                        ...scope(p, store),
                        orderId: order.id,
                        externalId: lineId,
                        ...values,
                      },
                    });
                }
                for (const refund of v.refunds) {
                  await tx.posRefund.upsert({
                    where: {
                      connectionId_externalId: {
                        connectionId,
                        externalId: refund.refundId,
                      },
                    },
                    create: {
                      ...scope(p, store),
                      connectionId,
                      orderId: order.id,
                      externalId: refund.refundId,
                      externalLineId: refund.lineId,
                      amount: refund.amount,
                      sourceVersion: v.sourceVersion,
                      eventId: event.id,
                    },
                    update: {
                      amount: refund.amount,
                      sourceVersion: v.sourceVersion,
                      eventId: event.id,
                    },
                  });
                }
                results.push(
                  await tx.posEvent.update({
                    where: { id: event.id },
                    data: { orderId: order.id, status: "ACCEPTED" },
                  }),
                );
                continue;
              }
            }
          }
          results.push(
            await tx.posEvent.update({
              where: { id: event.id },
              data: { status: "REJECTED", error },
            }),
          );
        }
        // Cursor means raw data is durably received, not that consumption succeeded.
        await tx.posConnection.update({
          where: { id: connectionId },
          data: { cursor: input.nextCursor, version: { increment: 1 } },
        });
        const result = {
          batchId: batch.id,
          nextCursor: input.nextCursor,
          events: results.map((e) => ({
            id: e.id,
            status: e.status,
            error: e.error,
            orderId: e.orderId,
          })),
        };
        await tx.posBatch.update({
          where: { id: batch.id },
          data: { result: json(result) },
        });
        await this.audit(tx, p, store, "pos.batch.receive", batch.id, result);
        return result;
      },
    );
  }
  async order(tx: Tx, p: Principal, store: string, orderId: string) {
    const order = await tx.posOrder.findFirst({
      where: { ...scope(p, store), id: orderId },
    });
    if (!order) fail("NOT_FOUND", "销售来源不存在或无权访问", 404);
    return order;
  }
  async process(
    p: Principal,
    store: string,
    orderId: string,
    raw: unknown,
    key: unknown,
  ) {
    await this.permit(p, store, "pos.process");
    const { expectedVersion } = z
      .object({ expectedVersion: version })
      .strict()
      .parse(raw);
    const operationKey = z
      .string()
      .min(8)
      .max(60)
      .regex(/^[A-Za-z0-9_-]+$/)
      .parse(key);
    await this.order(this.db, p, store, orderId);
    const lines = await this.db.posLine.findMany({
      where: { ...scope(p, store), orderId },
      orderBy: { id: "asc" },
    });
    // Freeze available recipes before stock posting, so an insufficient-stock retry
    // never silently switches to a newly edited BOM.
    await this.ops.operation(
      p,
      store,
      operationKey + "_prepare",
      { action: "pos.prepare", orderId, expectedVersion },
      async (tx) => {
        const order = await this.order(tx, p, store, orderId);
        if (order.sourceVersion !== expectedVersion)
          fail("VERSION_CONFLICT", "销售版本已更新", 409);
        for (const line of await tx.posLine.findMany({ where: { orderId } })) {
          if (
            line.recipe ||
            line.preparedQuantity === null ||
            !line.preparedQuantity.gt(line.consumedQuantity)
          )
            continue;
          const bom = await tx.posBom.findFirst({
            where: { connectionId: order.connectionId, menuKey: line.menuKey },
            orderBy: { revision: "desc" },
          });
          if (bom)
            await tx.posLine.update({
              where: { id: line.id },
              data: {
                recipe: json({
                  id: bom.id,
                  revision: bom.revision,
                  components: bom.components,
                }),
              },
            });
        }
        return { prepared: true };
      },
    );
    for (const line of lines) {
      try {
        await this.ops.operation(
          p,
          store,
          operationKey + "_" + hash(line.id).slice(0, 20),
          { action: "pos.process", orderId, lineId: line.id, expectedVersion },
          async (tx) => {
            const order = await this.order(tx, p, store, orderId);
            if (order.sourceVersion !== expectedVersion)
              fail("VERSION_CONFLICT", "销售来源已更新，请刷新后补扣", 409);
            const current = await tx.posLine.findUniqueOrThrow({
              where: { id: line.id },
            });
            if (order.status === "OPEN")
              fail("ORDER_OPEN", "尚未完成的订单只存事实，完成后再扣料");
            if (current.preparedQuantity === null)
              fail("PRODUCTION_UNKNOWN", "缺少明确制作数量，不能以销量推测");
            const difference = dec(current.preparedQuantity).minus(
              current.consumedQuantity,
            );
            if (difference.lt(0))
              fail(
                "PRODUCTION_CONFLICT",
                "制作数小于已扣数；须核对并以实际可用物料退库处理",
              );
            if (difference.isZero()) {
              await tx.posLine.update({
                where: { id: line.id },
                data: { error: null },
              });
              return { id: line.id, unchanged: true };
            }
            let recipe = current.recipe as Recipe | null;
            if (!recipe) {
              const bom = await tx.posBom.findFirst({
                where: {
                  connectionId: order.connectionId,
                  menuKey: current.menuKey,
                },
                orderBy: { revision: "desc" },
              });
              if (!bom)
                fail(
                  "BOM_MISSING",
                  "缺少此菜品规格/套餐/加料组合的成本卡与仓库映射",
                );
              recipe = {
                id: bom.id,
                revision: bom.revision,
                components: bom.components as Recipe["components"],
              };
            }
            // A sales line is atomic across ingredients. Other successful lines remain committed.
            for (const component of recipe.components) {
              await this.engine.reference(
                tx,
                p.tenantId,
                store,
                component.warehouseId,
                "warehouses",
              );
              const item = await this.engine.reference(
                tx,
                p.tenantId,
                store,
                component.itemId,
                "items",
              );
              if (item.data.unitId !== component.unitId)
                fail("BOM_UNIT_CHANGED", "物料基本单位已变更，成本卡需核对");
              const needed = dec(component.quantity).mul(difference);
              if (
                needed.decimalPlaces() > 6 ||
                needed.gte("1000000000000000000")
              )
                fail(
                  "QUANTITY_PRECISION",
                  "BOM扣料数量超出精度或范围，不能静默舍入",
                );
              const portions = await this.engine.take(
                tx,
                {
                  ...scope(p, store),
                  action: "POS_CONSUME",
                  businessDate: order.businessDate,
                },
                component.warehouseId,
                component.itemId,
                needed.toString(),
              );
              for (const part of portions)
                await tx.posConsumption.create({
                  data: {
                    ...scope(p, store),
                    lineId: line.id,
                    eventId: order.eventId,
                    layerId: part.layer.id,
                    inventoryEntryId: part.entryId,
                    quantity: part.quantity,
                    cost: part.cost,
                  },
                });
            }
            await tx.posLine.update({
              where: { id: line.id },
              data: {
                consumedQuantity: current.preparedQuantity,
                recipe: json(recipe),
                error: null,
              },
            });
            await this.audit(tx, p, store, "pos.line.consume", line.id, {
              eventId: order.eventId,
              recipe,
              portions: difference.toString(),
            });
            return { id: line.id, consumed: difference.toString() };
          },
        );
      } catch (error) {
        if (!(error instanceof HttpException) || error.getStatus() >= 500)
          throw error;
        if (error.getStatus() === 409) throw error;
        await this.ops.operation(
          p,
          store,
          operationKey + "_e_" + hash(line.id).slice(0, 20),
          { action: "pos.failure", lineId: line.id, expectedVersion },
          async (tx) => {
            const order = await this.order(tx, p, store, orderId);
            if (order.sourceVersion !== expectedVersion)
              return { superseded: true };
            const current = await tx.posLine.findUniqueOrThrow({
              where: { id: line.id },
            });
            if (
              current.preparedQuantity !== null &&
              current.preparedQuantity.eq(current.consumedQuantity)
            )
              return { alreadyComplete: true };
            const result = await tx.posLine.update({
              where: { id: line.id },
              data: { error: error.message },
            });
            await this.audit(tx, p, store, "pos.line.failed", line.id, {
              error: error.message,
              eventId: order.eventId,
            });
            return result;
          },
        );
      }
    }
    return this.detail(p, store, orderId);
  }
  async createReturn(p: Principal, store: string, raw: unknown, key: unknown) {
    await this.permit(p, store, "pos.return");
    const input = z
      .object({
        consumptionId: id,
        quantity: positive,
        disposition: z.enum(["USABLE", "UNUSABLE"]),
        businessDate: day,
        reason: z.string().trim().min(1).max(500),
        attachmentId: id,
      })
      .strict()
      .parse(raw);
    await this.inventory.date(p, store, input.businessDate, input.attachmentId);
    return this.ops.operation(
      p,
      store,
      key,
      { action: "pos.return.draft", raw },
      async (tx) => {
        const source = await tx.posConsumption.findFirst({
          where: { ...scope(p, store), id: input.consumptionId },
        });
        if (!source) fail("NOT_FOUND", "原耗料记录不存在或无权访问", 404);
        await this.inventory.evidence(tx, p, store, input.attachmentId);
        const row = await tx.posMaterialReturn.create({
          data: {
            ...scope(p, store),
            ...input,
            businessDate: new Date(input.businessDate),
          },
        });
        await this.audit(tx, p, store, "pos.return.draft", row.id, row);
        return row;
      },
    );
  }
  async approveReturn(
    p: Principal,
    store: string,
    returnId: string,
    raw: unknown,
    key: unknown,
  ) {
    await this.permit(p, store, "pos.return");
    await this.access.require(p, store, "inventory.approve");
    const { expectedVersion } = z
      .object({ expectedVersion: version })
      .strict()
      .parse(raw);
    return this.ops.operation(
      p,
      store,
      key,
      { action: "pos.return.approve", returnId, raw },
      async (tx) => {
        const row = await tx.posMaterialReturn.findFirst({
          where: { ...scope(p, store), id: returnId },
        });
        if (!row) fail("NOT_FOUND", "退库来源不存在", 404);
        if (row.status !== "DRAFT" || row.version !== expectedVersion)
          fail("VERSION_CONFLICT", "退库已处理或修改", 409);
        await this.inventory.date(
          p,
          store,
          row.businessDate.toISOString().slice(0, 10),
          row.attachmentId,
        );
        await this.inventory.evidence(tx, p, store, row.attachmentId);
        const source = await tx.posConsumption.findUniqueOrThrow({
          where: { id: row.consumptionId },
        });
        const line = await tx.posLine.findUniqueOrThrow({
          where: { id: source.lineId },
        });
        const order = await this.order(tx, p, store, line.orderId);
        if (row.businessDate < order.businessDate)
          fail("INVALID_DATE", "退库日期不能早于销售来源日期");
        const prior = await tx.posMaterialReturn.aggregate({
          where: { consumptionId: source.id, status: "APPROVED" },
          _sum: { quantity: true },
        });
        if (
          dec(prior._sum.quantity || 0)
            .plus(row.quantity)
            .gt(source.quantity)
        )
          fail("RETURN_EXCEEDED", "实际退回数量超过原耗料尚未处理数量");
        let cost = dec(0),
          inventoryLayerId: string | null = null;
        if (row.disposition === "USABLE") {
          const layer = await tx.inventoryLayer.findUniqueOrThrow({
            where: { id: source.layerId },
          });
          await this.engine.reference(
            tx,
            p.tenantId,
            store,
            layer.warehouseId,
            "warehouses",
          );
          await this.engine.reference(
            tx,
            p.tenantId,
            store,
            layer.itemId,
            "items",
          );
          const policy = await this.engine.policy(tx, store);
          const cumulative = dec(source.returnedQuantity).plus(row.quantity);
          cost = (
            cumulative.eq(source.quantity)
              ? dec(source.cost)
              : money(
                  dec(source.cost).mul(cumulative).div(source.quantity),
                  policy.currency,
                  policy.rounding,
                )
          ).minus(source.returnedCost);
          const result = await this.engine.add(
            tx,
            {
              ...scope(p, store),
              action: "POS_MATERIAL_RETURN",
              businessDate: row.businessDate,
            },
            {
              warehouseId: layer.warehouseId,
              itemId: layer.itemId,
              quantity: row.quantity.toString(),
              cost: cost.toString(),
              sourceLayerId: layer.id,
              batchCode: layer.batchCode,
              expiresAt: layer.expiresAt,
            },
          );
          inventoryLayerId = result.id;
          await tx.posConsumption.update({
            where: { id: source.id },
            data: {
              returnedQuantity: { increment: row.quantity },
              returnedCost: { increment: cost },
            },
          });
        }
        // UNUSABLE records the same already-consumed loss; never deducts stock or cost twice.
        const result = await tx.posMaterialReturn.update({
          where: { id: returnId },
          data: {
            status: "APPROVED",
            cost,
            inventoryLayerId,
            version: { increment: 1 },
          },
        });
        await this.audit(tx, p, store, "pos.return.approve", row.id, result);
        return result;
      },
    );
  }
  async resolveEvent(
    p: Principal,
    store: string,
    eventId: string,
    raw: unknown,
    key: unknown,
  ) {
    await this.permit(p, store, "pos.sync");
    const input = z
      .object({
        replacementEventId: id,
        reason: z.string().trim().min(1).max(500),
        attachmentId: id,
      })
      .strict()
      .parse(raw);
    return this.ops.operation(
      p,
      store,
      key,
      { action: "pos.event.resolve", eventId, raw },
      async (tx) => {
        const old = await tx.posEvent.findFirst({
          where: { ...scope(p, store), id: eventId },
        });
        const replacement = await tx.posEvent.findFirst({
          where: {
            ...scope(p, store),
            id: input.replacementEventId,
            status: "ACCEPTED",
          },
        });
        if (!old || !replacement)
          fail("NOT_FOUND", "异常或替代的有效事件不存在", 404);
        if (
          !["REJECTED", "CONFLICT"].includes(old.status) ||
          old.connectionId !== replacement.connectionId
        )
          fail("INVALID_REPLACEMENT", "只可用同连接已接收的正确事件处理异常");
        const originalOrder = (old.raw as Record<string, unknown>).orderId;
        if (
          typeof originalOrder !== "string" ||
          originalOrder !== (replacement.raw as Record<string, unknown>).orderId
        )
          fail(
            "INVALID_REPLACEMENT",
            "替代事件必须属于同一上游订单；缺稳定ID须先核实原始资料",
          );
        await this.inventory.evidence(tx, p, store, input.attachmentId);
        const oldVersion = (old.raw as Record<string, unknown>).sourceVersion;
        const replacementVersion = (replacement.raw as Record<string, unknown>)
          .sourceVersion;
        if (
          typeof oldVersion === "number" &&
          (typeof replacementVersion !== "number" ||
            replacementVersion < oldVersion)
        )
          fail("INVALID_REPLACEMENT", "替代事件版本不能早于异常来源版本");
        const result = await tx.posEvent.update({
          where: { id: eventId },
          data: { status: "RESOLVED", resolution: json(input) },
        });
        await this.audit(tx, p, store, "pos.event.resolve", eventId, input);
        return result;
      },
    );
  }
  async detail(p: Principal, store: string, orderId: string) {
    await this.permit(p, store);
    const order = await this.order(this.db, p, store, orderId);
    const lines = await this.db.posLine.findMany({
      where: { orderId },
      orderBy: { id: "asc" },
    });
    const consumptions = await this.db.posConsumption.findMany({
      where: { ...scope(p, store), lineId: { in: lines.map((l) => l.id) } },
    });
    const refunds = await this.db.posRefund.findMany({
      where: { ...scope(p, store), orderId },
    });
    return { ...order, lines, consumptions, refunds };
  }
  async list(p: Principal, store: string) {
    await this.permit(p, store);
    const where = scope(p, store);
    const [connections, boms, orders, events, returns] = await Promise.all([
      this.db.posConnection.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      this.db.posBom.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      this.db.posOrder.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      this.db.posEvent.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      this.db.posMaterialReturn.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
    ]);
    return {
      connections,
      boms,
      orders,
      events,
      returns,
      integration: "LOCAL_CONTRACT_ONLY",
      realIntegrationVerified: false,
    };
  }
  async summary(p: Principal, store: string, raw: unknown) {
    await this.permit(p, store);
    const query = z.object({ from: day, to: day }).strict().parse(raw);
    const from = new Date(query.from),
      to = new Date(query.to);
    if (from > to || to.getTime() - from.getTime() > 366 * 86400000)
      fail("INVALID_RANGE", "查询区间须在一年以内");
    // Consistent read prevents the summary combining a refund revision with stale consumption.
    return this.db.$transaction(
      async (tx) => {
        const orders = await tx.posOrder.findMany({
          where: { ...scope(p, store), businessDate: { gte: from, lte: to } },
        });
        const lines = await tx.posLine.findMany({
          where: {
            ...scope(p, store),
            orderId: { in: orders.map((o) => o.id) },
          },
        });
        const used = await tx.posConsumption.findMany({
          where: { ...scope(p, store), lineId: { in: lines.map((l) => l.id) } },
        });
        const badEvents = await tx.posEvent.count({
          where: {
            ...scope(p, store),
            status: { in: ["REJECTED", "CONFLICT", "RECEIVED"] },
          },
        });
        const incompleteLines = lines.filter(
          (l) =>
            l.preparedQuantity === null ||
            !l.preparedQuantity.eq(l.consumedQuantity) ||
            !!l.error,
        ).length;
        const incomplete =
          badEvents > 0 ||
          incompleteLines > 0 ||
          orders.some((o) => o.status === "OPEN");
        const revenue = lines.reduce(
          (s, l) => s.plus(l.gross).minus(l.discount).minus(l.refund),
          dec(0),
        );
        const cost = used.reduce(
          (s, c) => s.plus(c.cost).minus(c.returnedCost),
          dec(0),
        );
        const grossProfit = revenue.minus(cost);
        const differenceDocs = await tx.inventoryDocument.findMany({
          where: {
            ...scope(p, store),
            kind: { in: ["COUNT", "LOSS", "ADJUST"] },
          },
        });
        const differenceEntries = await tx.inventoryEntry.findMany({
          where: {
            ...scope(p, store),
            documentId: { in: differenceDocs.map((d) => d.id) },
            businessDate: { gte: from, lte: to },
          },
        });
        const grouped = new Map<
          string,
          { cost: Prisma.Decimal; quantity: Prisma.Decimal }
        >();
        for (const e of differenceEntries) {
          const action = e.action === "REVERSE" ? "REVERSE" : e.action;
          const old = grouped.get(action) || { cost: dec(0), quantity: dec(0) };
          grouped.set(action, {
            cost: old.cost.plus(e.cost),
            quantity: old.quantity.plus(e.quantity),
          });
        }
        const differences = [...grouped].map(([action, totals]) => ({
          action,
          _sum: {
            cost: totals.cost.toString(),
            quantity: totals.quantity.toString(),
          },
        }));
        return {
          ...query,
          orderCount: orders.length,
          netRevenue: revenue.toString(),
          recordedCost: cost.toString(),
          incomplete,
          incompleteLines,
          unresolvedEvents: badEvents,
          grossProfit: incomplete ? null : grossProfit.toString(),
          grossMargin:
            incomplete || revenue.isZero()
              ? null
              : grossProfit.div(revenue).toDecimalPlaces(6).toString(),
          differences,
          realIntegrationVerified: false,
          periodBasis:
            "销售归属日；退款最新累计值及原耗料退库冲回归属原销售，不重算其它历史出库",
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }
}

@Controller("stores/:storeId/pos")
@UseGuards(AuthGuard)
export class PosController {
  constructor(private readonly pos: PosService) {}
  @Get() list(@Req() r: AuthRequest, @Param("storeId") s: string) {
    return this.pos.list(r.principal, s);
  }
  @Get("summary") summary(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Query() q: unknown,
  ) {
    return this.pos.summary(r.principal, s, q);
  }
  @Post("connections") connect(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Body() b: unknown,
  ) {
    return this.pos.createConnection(
      r.principal,
      s,
      b,
      r.headers["idempotency-key"],
    );
  }
  @Post("boms") bom(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Body() b: unknown,
  ) {
    return this.pos.saveBom(r.principal, s, b, r.headers["idempotency-key"]);
  }
  @Post("connections/:id/batches") ingest(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Param("id") id: string,
    @Body() b: unknown,
  ) {
    return this.pos.ingest(r.principal, s, id, b, r.headers["idempotency-key"]);
  }
  @Get("orders/:id") detail(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Param("id") id: string,
  ) {
    return this.pos.detail(r.principal, s, id);
  }
  @Post("orders/:id/process") process(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Param("id") id: string,
    @Body() b: unknown,
  ) {
    return this.pos.process(
      r.principal,
      s,
      id,
      b,
      r.headers["idempotency-key"],
    );
  }
  @Post("returns") draftReturn(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Body() b: unknown,
  ) {
    return this.pos.createReturn(
      r.principal,
      s,
      b,
      r.headers["idempotency-key"],
    );
  }
  @Post("returns/:id/approve") approveReturn(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Param("id") id: string,
    @Body() b: unknown,
  ) {
    return this.pos.approveReturn(
      r.principal,
      s,
      id,
      b,
      r.headers["idempotency-key"],
    );
  }
  @Post("events/:id/resolve") resolve(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Param("id") id: string,
    @Body() b: unknown,
  ) {
    return this.pos.resolveEvent(
      r.principal,
      s,
      id,
      b,
      r.headers["idempotency-key"],
    );
  }
}
