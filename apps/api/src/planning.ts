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
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
import { z } from "zod";
import { Access, AuthGuard, AuthRequest, Principal } from "./auth";
import { Database } from "./database";
import { fail } from "./errors";
import { MasterService } from "./master";
import { InventoryEngine, Tx } from "./inventory-engine";
import { InventoryService } from "./inventory";
import { PurchaseService, snapshotHash } from "./purchase";
import { PosService } from "./pos";
import { dec } from "./purchase-money";
import { day, id, positive, version } from "./purchase-schemas";
import { decimal } from "./schemas";
const json = (v: unknown) =>
  JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
const scope = (p: Principal, storeId: string) => ({
  tenantId: p.tenantId,
  storeId,
});
const text = z.string().trim().min(1).max(500);
const policySchema = z
  .object({
    expectedVersion: z.number().int().nonnegative(),
    warehouseId: id,
    itemId: id,
    supplierId: id,
    unitId: id,
    model: z.enum(["SALES", "SAFETY", "THOUSAND_DISABLED"]),
    safety: decimal,
    pack: positive,
    minimum: decimal,
    shelfLifeDays: z.number().int().positive().max(3650).nullable(),
    reason: text,
  })
  .strict();
const suggestionSchema = z
  .object({
    dataMode: z.literal("SYNTHETIC"),
    warehouseId: id,
    from: day,
    to: day,
    policyIds: z.array(id).min(1).max(100),
    mappings: z
      .array(
        z
          .object({
            forecastId: id,
            bomId: id,
            portionsPerCount: decimal,
            reason: text,
          })
          .strict(),
      )
      .max(100),
  })
  .strict();
type SuggestionInput = z.infer<typeof suggestionSchema>;
export function planAmount(
  demand: string,
  safety: string,
  available: string,
  inbound: string,
  model: string,
  pack: string,
  minimum: string,
) {
  if (model === "THOUSAND_DISABLED")
    fail("R04_PENDING", "R04未确认，千元用量模型禁止计算");
  const target = model === "SAFETY" ? dec(safety) : dec(demand).plus(safety);
  const gap = Prisma.Decimal.max(0, target.minus(available).minus(inbound));
  const quantity = gap.isZero()
    ? dec(0)
    : Prisma.Decimal.max(gap, minimum).div(pack).ceil().mul(pack);
  if (quantity.decimalPlaces() > 6 || quantity.gte("1000000000000"))
    fail("QUANTITY_RANGE", "建议数量超出精度或范围");
  return {
    target: target.toString(),
    gap: gap.toString(),
    quantity: quantity.toString(),
  };
}
async function baseline(
  channel: string,
  input: unknown,
): Promise<{ result: any; modelDigest: string }> {
  return new Promise((ok, reject) => {
    const venv = resolve(
      __dirname,
      "../../../../.local/p5-venv",
      process.platform === "win32" ? "Scripts/python.exe" : "bin/python",
    );
    const child = spawn(
      process.env.PYTHON_BIN || (existsSync(venv) ? venv : "python"),
      ["-B", resolve(__dirname, "../../../../scripts/p5-baseline.py")],
      {
        shell: false,
        windowsHide: true,
        env: { ...process.env, PYTHONUTF8: "1" },
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    let output = "",
      bytes = 0,
      finished = false;
    const done = (error?: Error, result?: any) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (error) reject(error);
      else ok(result);
    };
    const timer = setTimeout(() => {
      child.kill();
      done(new Error("预测超过20秒限制，请缩小输入"));
    }, 20000);
    child.on("error", () =>
      done(new Error("本地Python预测运行时不可用，请配置PYTHON_BIN")),
    );
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      bytes += Buffer.byteLength(chunk);
      if (bytes > 4 * 1024 * 1024) {
        child.kill();
        done(new Error("预测输出超出限制"));
      } else output += chunk;
    });
    child.stderr.resume();
    child.stdin.on("error", () => {});
    child.on("close", (code) => {
      try {
        const result = JSON.parse(output);
        if (code !== 0) done(new Error(result.error || "基线输入不合格"));
        else done(undefined, result);
      } catch {
        done(new Error("基线没有返回有效结果"));
      }
    });
    child.stdin.end(JSON.stringify({ channel, input }));
  });
}
@Injectable()
export class PlanningService {
  constructor(
    private readonly db: Database,
    private readonly access: Access,
    private readonly ops: MasterService,
    private readonly engine: InventoryEngine,
    private readonly inventory: InventoryService,
    private readonly purchase: PurchaseService,
    private readonly pos: PosService,
  ) {}
  async permit(p: Principal, store: string, cap = "planning.view") {
    await this.access.require(p, store, "planning.view");
    await this.access.require(p, store, "prices.view");
    return this.access.require(p, store, cap);
  }
  local() {
    if (process.env.NODE_ENV === "production")
      fail("LOCAL_ONLY", "P5当前仅允许本地合成验证，不用于生产", 403);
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
  today(timeZone: string) {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  }
  async forecast(p: Principal, store: string, raw: unknown, key: unknown) {
    this.local();
    const shop = await this.permit(p, store, "planning.calculate");
    const body = z
      .object({
        dataMode: z.literal("SYNTHETIC"),
        sourceKey: z.string().min(1).max(120),
        channel: z.enum(["dine_in", "delivery"]),
        input: z.record(z.string(), z.unknown()),
      })
      .strict()
      .parse(raw);
    const input = body.input as any,
      r = input.request,
      s = input.scope;
    if (
      !r ||
      !s ||
      s.scope_type !== "store" ||
      s.scope_id !== store ||
      s.store_ids?.length !== 1 ||
      s.store_ids[0] !== store ||
      r.timezone !== shop.timeZone
    )
      fail(
        "FORECAST_SCOPE",
        "预测必须为当前授权门店及其时区，不接受混店或品牌汇总",
      );
    if (new Date(r.data_as_of) > new Date())
      fail("FUTURE_INFORMATION", "数据可知时点不能晚于当前时间");
    if (
      Array.isArray(input.history) &&
      input.history.some(
        (h: any) =>
          h.business_date > r.reference_end_date ||
          new Date(h.observed_at) > new Date(r.data_as_of),
      )
    )
      fail(
        "FUTURE_INFORMATION",
        "历史包含截止后日期或事后观察，禁止用于历史预测",
      );
    const inputHash = snapshotHash(body);
    const old = await this.db.forecastRun.findUnique({
      where: {
        tenantId_storeId_sourceKey: {
          ...scope(p, store),
          sourceKey: body.sourceKey,
        },
      },
    });
    if (old) {
      if (old.inputHash !== inputHash)
        fail(
          "SOURCE_CONFLICT",
          "同一预测来源编号内容变化，请使用新修订编号",
          409,
        );
      return old;
    }
    let computed;
    try {
      computed = await baseline(body.channel, input);
    } catch (e) {
      fail("FORECAST_INPUT", (e as Error).message);
    }
    return this.ops.operation(
      p,
      store,
      key,
      { action: "forecast.run", raw },
      async (tx) => {
        const existing = await tx.forecastRun.findUnique({
          where: {
            tenantId_storeId_sourceKey: {
              ...scope(p, store),
              sourceKey: body.sourceKey,
            },
          },
        });
        if (existing) {
          if (existing.inputHash !== inputHash)
            fail("SOURCE_CONFLICT", "预测来源冲突", 409);
          return existing;
        }
        const status =
          computed.result.summary.forecast_total === null
            ? "INCOMPLETE"
            : "READY";
        const row = await tx.forecastRun.create({
          data: {
            ...scope(p, store),
            sourceKey: body.sourceKey,
            channel: body.channel,
            status,
            input: json(body),
            output: json(computed.result),
            inputHash,
            modelDigest: computed.modelDigest,
          },
        });
        await this.audit(tx, p, store, "forecast.run", row.id, {
          status,
          modelDigest: row.modelDigest,
          synthetic: true,
        });
        return row;
      },
    );
  }
  async policy(p: Principal, store: string, raw: unknown, key: unknown) {
    this.local();
    await this.permit(p, store, "planning.configure");
    const { expectedVersion, ...input } = policySchema.parse(raw);
    return this.ops.operation(
      p,
      store,
      key,
      { action: "planning.policy", raw },
      async (tx) => {
        for (const [value, kind] of [
          [input.warehouseId, "warehouses"],
          [input.itemId, "items"],
          [input.supplierId, "suppliers"],
          [input.unitId, "units"],
        ])
          await this.engine.reference(tx, p.tenantId, store, value, kind);
        const where = {
          tenantId_storeId_warehouseId_itemId: {
            ...scope(p, store),
            warehouseId: input.warehouseId,
            itemId: input.itemId,
          },
        };
        const old = await tx.planningPolicy.findUnique({ where });
        if ((old?.version || 0) !== expectedVersion)
          fail("VERSION_CONFLICT", "物料策略已变化", 409);
        const result = old
          ? await tx.planningPolicy.update({
              where: { id: old.id },
              data: { input: json(input), version: { increment: 1 } },
            })
          : await tx.planningPolicy.create({
              data: {
                ...scope(p, store),
                warehouseId: input.warehouseId,
                itemId: input.itemId,
                input: json(input),
              },
            });
        await this.audit(tx, p, store, "planning.policy", result.id, result);
        return result;
      },
    );
  }
  async inboundSource(
    tx: Tx,
    p: Principal,
    store: string,
    type: string,
    sourceId: string,
  ) {
    if (type === "ORDER_LINE") {
      await this.access.require(p, store, "purchase.view");
      const line = await tx.procurementOrderLine.findFirst({
        where: { ...scope(p, store), id: sourceId },
      });
      if (!line) fail("NOT_FOUND", "采购在途来源不存在", 404);
      const order = await tx.procurementOrder.findUniqueOrThrow({
        where: { id: line.orderId },
      });
      const snap = line.snapshot as any;
      return {
        sourceId,
        type,
        itemId: snap.itemId,
        warehouseId: (order.input as any).warehouseId,
        quantity:
          order.status === "APPROVED"
            ? dec(line.quantity)
                .minus(line.received)
                .mul(snap.factor)
                .toString()
            : "0",
        version: order.version,
      };
    }
    const transit = await tx.inventoryTransit.findFirst({
      where: { tenantId: p.tenantId, targetStoreId: store, id: sourceId },
    });
    if (!transit) fail("NOT_FOUND", "调拨在途来源不存在", 404);
    await this.access.require(p, transit.storeId, "inventory.view");
    await this.access.require(p, store, "inventory.view");
    return {
      sourceId,
      type,
      itemId: transit.targetItemId,
      warehouseId: transit.targetWarehouseId,
      quantity: transit.remaining.toString(),
      version: transit.version,
    };
  }
  async inbound(p: Principal, store: string, raw: unknown, key: unknown) {
    this.local();
    await this.permit(p, store, "planning.configure");
    const body = z
      .object({
        sourceType: z.enum(["ORDER_LINE", "TRANSFER"]),
        sourceId: id,
        expectedDate: day,
        expectedVersion: z.number().int().nonnegative(),
        reason: text,
        attachmentId: id,
      })
      .strict()
      .parse(raw);
    return this.ops.operation(
      p,
      store,
      key,
      { action: "planning.inbound", raw },
      async (tx) => {
        await this.inboundSource(tx, p, store, body.sourceType, body.sourceId);
        await this.inventory.evidence(tx, p, store, body.attachmentId);
        const old = await tx.planningInbound.findUnique({
          where: {
            tenantId_storeId_sourceType_sourceId: {
              ...scope(p, store),
              sourceType: body.sourceType,
              sourceId: body.sourceId,
            },
          },
        });
        if ((old?.version || 0) !== body.expectedVersion)
          fail("VERSION_CONFLICT", "预计到货资料已变化", 409);
        const values = {
          sourceType: body.sourceType,
          sourceId: body.sourceId,
          reason: body.reason,
          attachmentId: body.attachmentId,
        };
        const data = { ...values, expectedDate: new Date(body.expectedDate) };
        const result = old
          ? await tx.planningInbound.update({
              where: { id: old.id },
              data: { ...data, version: { increment: 1 } },
            })
          : await tx.planningInbound.create({
              data: { ...scope(p, store), ...data },
            });
        await this.audit(tx, p, store, "planning.inbound", result.id, result);
        return result;
      },
    );
  }
  async calculate(tx: Tx, p: Principal, store: string, input: SuggestionInput) {
    const shop = await this.permit(p, store, "planning.calculate");
    await this.access.require(p, store, "inventory.view");
    const today = this.today(shop.timeZone);
    if (
      input.from < today ||
      input.to < input.from ||
      (Date.parse(input.to) - Date.parse(input.from)) / 86400000 > 30
    )
      fail(
        "PLANNING_HORIZON",
        "建议只计算今天起最多31天，不用当前库存伪造历史建议",
      );
    await this.engine.reference(
      tx,
      p.tenantId,
      store,
      input.warehouseId,
      "warehouses",
    );
    if (
      new Set(input.policyIds).size !== input.policyIds.length ||
      new Set(input.mappings.map((m) => m.forecastId + "/" + m.bomId)).size !==
        input.mappings.length
    )
      fail("DUPLICATE_SOURCE", "策略或预测BOM映射重复，不能重复计算需求");
    const policies = await tx.planningPolicy.findMany({
      where: {
        ...scope(p, store),
        warehouseId: input.warehouseId,
        id: { in: input.policyIds },
      },
      orderBy: { id: "asc" },
    });
    if (policies.length !== input.policyIds.length)
      fail("NOT_FOUND", "物料策略不属于当前门店仓库", 404);
    const need = new Map<string, Prisma.Decimal>();
    const forecastSources: any[] = [];
    const bomSources: any[] = [];
    const warnings: string[] = [];
    const appliedEvents = new Set<string>();
    let incomplete = false;
    const runs = await tx.forecastRun.findMany({
      where: {
        ...scope(p, store),
        id: { in: [...new Set(input.mappings.map((m) => m.forecastId))] },
      },
      orderBy: { id: "asc" },
    });
    if (runs.length !== new Set(input.mappings.map((m) => m.forecastId)).size)
      fail("NOT_FOUND", "预测来源不属于当前门店", 404);
    for (const run of runs) {
      const out = run.output as any;
      const request = out.forecast_request;
      const rows = out.traffic_forecast.filter(
        (r: any) =>
          r.business_date >= input.from && r.business_date <= input.to,
      );
      if (
        rows.length !==
          (Date.parse(input.to) - Date.parse(input.from)) / 86400000 + 1 ||
        rows.some((r: any) => r.predicted_value === null)
      )
        incomplete = true;
      if (rows.some((r: any) => r.forecast_mode === "provisional"))
        warnings.push("预测 " + run.sourceKey + " 含暂定值，须人工核对证据");
      for (const row of rows)
        for (const a of row.adjustments_applied)
          for (const event of a.event_ids)
            appliedEvents.add(row.business_date + "/" + event);
      for (const before of forecastSources) {
        const b = before.request;
        if (
          run.channel === before.channel &&
          request.platform_members.some((v: string) =>
            b.platform_members.includes(v),
          ) &&
          rows.some((r: any) =>
            before.rows.some((prior: any) => {
              const a = Date.parse(r.business_date) / 60000,
                c = Date.parse(prior.business_date) / 60000;
              return (
                a + request.slot.start_minute < c + b.slot.end_minute &&
                c + b.slot.start_minute < a + request.slot.end_minute
              );
            }),
          )
        )
          fail(
            "OVERLAPPING_FORECAST",
            "同渠道平台的预测时段重叠，不能把同一销量或事件重复累加",
          );
      }
      forecastSources.push({
        id: run.id,
        channel: run.channel,
        inputHash: run.inputHash,
        modelDigest: run.modelDigest,
        request,
        rows,
      });
    }
    for (const mapping of input.mappings) {
      const f = forecastSources.find((f) => f.id === mapping.forecastId);
      const bom = await tx.posBom.findFirst({
        where: { ...scope(p, store), id: mapping.bomId },
      });
      if (!bom) fail("NOT_FOUND", "BOM不存在或不属于当前门店", 404);
      bomSources.push({
        id: bom.id,
        revision: bom.revision,
        components: bom.components,
        mapping,
      });
      const count = f.rows.reduce(
        (n: Prisma.Decimal, r: any) => n.plus(r.predicted_value ?? 0),
        dec(0),
      );
      for (const part of bom.components as any[]) {
        if (part.warehouseId !== input.warehouseId)
          fail("BOM_WAREHOUSE", "BOM跨仓物料须分别规划，不能扣错仓库库存");
        const item = await this.engine.reference(
          tx,
          p.tenantId,
          store,
          part.itemId,
          "items",
        );
        if (item.data.unitId !== part.unitId)
          fail("BOM_UNIT", "BOM基本单位已变化");
        if (!policies.some((policy) => policy.itemId === part.itemId))
          fail("POLICY_MISSING", "BOM物料缺策略，不能静默丢弃共享原料需求");
        const quantity = count.mul(mapping.portionsPerCount).mul(part.quantity);
        if (quantity.decimalPlaces() > 6)
          fail("QUANTITY_PRECISION", "原料需求超出6位小数，不能静默舍入");
        need.set(part.itemId, (need.get(part.itemId) || dec(0)).plus(quantity));
      }
    }
    const arrivals = await tx.planningInbound.findMany({
      where: scope(p, store),
      orderBy: { id: "asc" },
    });
    const inboundSources: any[] = [];
    // Missing arrival evidence is unknown, not verified zero. Do not silently
    // over-order against an existing open order or a transfer in transit.
    const openOrders = await tx.procurementOrder.findMany({
      where: { ...scope(p, store), status: "APPROVED" },
      orderBy: { id: "asc" },
    });
    const openLines = await tx.procurementOrderLine.findMany({
      where: {
        ...scope(p, store),
        orderId: {
          in: openOrders
            .filter((o) => inputWarehouse(o.input) === input.warehouseId)
            .map((o) => o.id),
        },
      },
      orderBy: { id: "asc" },
    });
    const transfers = await tx.inventoryTransit.findMany({
      where: {
        tenantId: p.tenantId,
        targetStoreId: store,
        targetWarehouseId: input.warehouseId,
        remaining: { gt: 0 },
      },
      orderBy: { id: "asc" },
    });
    const missingArrivalSources = [
      ...openLines
        .filter(
          (l) =>
            dec(l.quantity).minus(l.received).gt(0) &&
            policies.some((p) => p.itemId === (l.snapshot as any).itemId),
        )
        .map((l) => ({ type: "ORDER_LINE", sourceId: l.id })),
      ...transfers
        .filter((t) => policies.some((p) => p.itemId === t.targetItemId))
        .map((t) => ({ type: "TRANSFER", sourceId: t.id })),
    ].filter(
      (s) =>
        !arrivals.some(
          (a) => a.sourceType === s.type && a.sourceId === s.sourceId,
        ),
    );
    if (missingArrivalSources.length) {
      incomplete = true;
      warnings.push(
        "存在未登记预计到货依据的在途；补齐后重算，不能当作真实零。",
      );
    }
    for (const arrival of arrivals) {
      const source = await this.inboundSource(
        tx,
        p,
        store,
        arrival.sourceType,
        arrival.sourceId,
      );
      if (
        source.warehouseId !== input.warehouseId ||
        !policies.some((p) => p.itemId === source.itemId)
      )
        continue;
      const date = arrival.expectedDate.toISOString().slice(0, 10);
      const included = date >= today && date <= input.to;
      inboundSources.push({
        ...source,
        expectedDate: date,
        included,
        expectationVersion: arrival.version,
        reason: arrival.reason,
        attachmentId: arrival.attachmentId,
      });
      if (!included && dec(source.quantity).gt(0))
        warnings.push("未扣减逾期或范围外在途 " + source.sourceId);
    }
    const lines = [];
    const stockSources: any[] = [];
    for (const policy of policies) {
      const config = policySchema
        .omit({ expectedVersion: true })
        .parse(policy.input);
      if (config.model === "THOUSAND_DISABLED")
        fail("R04_PENDING", "R04未确认，千元用量模型不输出正式值");
      const item = await this.engine.reference(
        tx,
        p.tenantId,
        store,
        config.itemId,
        "items",
      );
      const layers = await tx.inventoryLayer.findMany({
        where: {
          ...scope(p, store),
          warehouseId: input.warehouseId,
          itemId: config.itemId,
          remaining: { gt: 0 },
        },
        orderBy: { id: "asc" },
      });
      const stock = layers.map((l) => ({
        id: l.id,
        quantity: l.remaining.toString(),
        expiresAt: l.expiresAt?.toISOString().slice(0, 10) || null,
        included:
          !l.expiresAt || l.expiresAt.toISOString().slice(0, 10) > input.to,
      }));
      stockSources.push({ itemId: config.itemId, layers: stock });
      const available = stock
        .filter((s) => s.included)
        .reduce((n, s) => n.plus(s.quantity), dec(0));
      const inbound = inboundSources
        .filter((s) => s.itemId === config.itemId && s.included)
        .reduce((n, s) => n.plus(s.quantity), dec(0));
      const demand = need.get(config.itemId);
      const missing =
        missingArrivalSources.length > 0 ||
        (config.model === "SALES" && (!demand || incomplete));
      if (missing) incomplete = true;
      if (stock.some((s) => !s.included))
        warnings.push(item.data.name + " 有保质期不覆盖规划期的库存，已排除");
      if (stock.some((s) => s.expiresAt === null))
        warnings.push(item.data.name + " 有未知保质期库存，须核对");
      if (
        config.shelfLifeDays === null ||
        config.shelfLifeDays <
          (Date.parse(input.to) - Date.parse(input.from)) / 86400000 + 1
      )
        warnings.push(
          item.data.name + " 保质期未知或短于规划期，须分批采购核对",
        );
      lines.push({
        policyId: policy.id,
        policyVersion: policy.version,
        itemId: config.itemId,
        itemName: item.data.name || item.code,
        baseUnitId: item.data.unitId,
        model: config.model,
        demand:
          config.model === "SAFETY"
            ? null
            : missing
              ? null
              : demand!.toString(),
        safety: config.safety,
        available: available.toString(),
        inbound: missingArrivalSources.length ? null : inbound.toString(),
        config,
        ...(missing
          ? { target: null, gap: null, quantity: null }
          : planAmount(
              (demand || dec(0)).toString(),
              config.safety,
              available.toString(),
              inbound.toString(),
              config.model,
              config.pack,
              config.minimum,
            )),
      });
    }
    return {
      dataMode: "SYNTHETIC",
      modelVersion: "planning-v1",
      thousandModelEnabled: false,
      from: input.from,
      to: input.to,
      incomplete,
      warnings: [...new Set(warnings)],
      lines,
      forecastSources,
      bomSources,
      stockSources,
      inboundSources,
      missingArrivalSources,
      appliedEvents: [...appliedEvents].sort(),
      eventsReapplied: false,
    };
  }
  async suggestion(p: Principal, store: string, raw: unknown, key: unknown) {
    this.local();
    await this.permit(p, store, "planning.calculate");
    const input = suggestionSchema.parse(raw);
    return this.ops.operation(
      p,
      store,
      key,
      { action: "planning.suggestion", raw },
      async (tx) => {
        const snapshot = await this.calculate(tx, p, store, input);
        const row = await tx.planningSuggestion.create({
          data: {
            ...scope(p, store),
            input: json(input),
            snapshot: json(snapshot),
            snapshotHash: snapshotHash(snapshot),
          },
        });
        await this.audit(tx, p, store, "planning.suggestion", row.id, {
          snapshotHash: row.snapshotHash,
        });
        return row;
      },
    );
  }
  async confirm(
    p: Principal,
    store: string,
    suggestionId: string,
    raw: unknown,
    key: unknown,
  ) {
    this.local();
    await this.permit(p, store, "planning.confirm");
    await this.access.require(p, store, "procurement.manage");
    await this.purchase.permit(p, store, "purchase.edit");
    const body = z
      .object({
        expectedVersion: version,
        snapshotHash: z.string().length(64),
        reason: text,
        acknowledgeRisks: z.literal(true),
        overrides: z
          .array(
            z.object({ itemId: id, quantity: decimal, reason: text }).strict(),
          )
          .max(100)
          .default([]),
      })
      .strict()
      .parse(raw);
    return this.ops.operation(
      p,
      store,
      key,
      { action: "planning.confirm", suggestionId, raw },
      async (tx) => {
        const row = await tx.planningSuggestion.findFirst({
          where: { ...scope(p, store), id: suggestionId },
        });
        if (!row) fail("NOT_FOUND", "建议不存在", 404);
        if (row.status === "CONFIRMED") return row;
        if (
          row.version !== body.expectedVersion ||
          row.snapshotHash !== body.snapshotHash
        )
          fail("VERSION_CONFLICT", "建议版本已变化", 409);
        const input = suggestionSchema.parse(row.input),
          current = await this.calculate(tx, p, store, input);
        if (snapshotHash(current) !== row.snapshotHash)
          fail(
            "SOURCE_CHANGED",
            "预测、策略、库存或在途已变化，请重新计算并核对建议",
            409,
          );
        if (current.incomplete)
          fail(
            "INCOMPLETE_DATA",
            "预测或BOM转换不完整，不能把未知当零生成采购",
          );
        if (
          new Set(body.overrides.map((o) => o.itemId)).size !==
            body.overrides.length ||
          body.overrides.some(
            (o) => !current.lines.some((l) => l.itemId === o.itemId),
          )
        )
          fail("INVALID_OVERRIDE", "修改项重复或不属于本建议");
        const groups = new Map<string, any[]>();
        const modifications = [];
        for (const line of current.lines) {
          const override = body.overrides.find((o) => o.itemId === line.itemId);
          const q = dec(override?.quantity ?? line.quantity!);
          modifications.push({
            itemId: line.itemId,
            suggested: line.quantity,
            confirmed: q.toString(),
            reason: override?.reason || body.reason,
          });
          if (q.isZero()) continue;
          if (q.lt(line.config.minimum) || !q.mod(line.config.pack).isZero())
            fail(
              "PACKAGE_RULE",
              "人工数量也须满足整包及起订量；可改策略后重算",
            );
          let factor = dec(1);
          if (line.config.unitId !== line.baseUnitId) {
            const conversion = await tx.masterRecord.findFirst({
              where: {
                ...scope(p, store),
                kind: "conversions",
                active: true,
                data: { path: ["itemId"], equals: line.itemId },
              },
            });
            const conversions = await tx.masterRecord.findMany({
              where: { ...scope(p, store), kind: "conversions", active: true },
            });
            const match = conversions.filter(
              (c) =>
                (c.data as any).itemId === line.itemId &&
                (c.data as any).unitId === line.config.unitId,
            );
            if (!conversion || match.length !== 1)
              fail("CONVERSION_MISSING", "采购单位换算缺失或不唯一");
            factor = dec((match[0].data as any).factor);
          }
          const quantity = q.div(factor);
          if (quantity.decimalPlaces() > 6)
            fail("CONVERSION_PRECISION", "采购单位换算超过6位精度，请核对包装");
          const lines = groups.get(line.config.supplierId) || [];
          lines.push({
            itemId: line.itemId,
            unitId: line.config.unitId,
            quantity: quantity.toString(),
            discount: "0",
            tax: "0",
          });
          groups.set(line.config.supplierId, lines);
        }
        const shop = await this.access.require(p, store, "purchase.edit");
        const drafts = [];
        for (const [supplierId, lines] of groups) {
          const input = {
            supplierId,
            warehouseId: inputWarehouse(row.input),
            businessDate: this.today(shop.timeZone),
            reason: body.reason,
            lines,
            freight: [],
          };
          await this.purchase.calculate(tx, p, store, input);
          const draft = await tx.procurementRequest.create({
            data: { ...scope(p, store), input: json(input) },
          });
          drafts.push({ id: draft.id, supplierId, status: "DRAFT" });
          await this.audit(
            tx,
            p,
            store,
            "planning.procurement.request",
            draft.id,
            { suggestionId, input },
          );
        }
        const result = await tx.planningSuggestion.update({
          where: { id: suggestionId },
          data: {
            status: "CONFIRMED",
            version: { increment: 1 },
            confirmation: json({
              drafts,
              reason: body.reason,
              modifications,
              acknowledgeRisks: true,
              noPosting: true,
            }),
          },
        });
        await this.audit(
          tx,
          p,
          store,
          "planning.confirm",
          suggestionId,
          result.confirmation,
        );
        return result;
      },
    );
  }
  async assistant(p: Principal, store: string, raw: unknown) {
    this.local();
    await this.permit(p, store, "assistant.use");
    const body = z
      .object({
        message: text,
        from: day.optional(),
        to: day.optional(),
        suggestionId: id.optional(),
      })
      .strict()
      .parse(raw);
    if (body.message === "查看库存") {
      await this.access.require(p, store, "inventory.view");
      return {
        mode: "LOCAL_RULES",
        intent: "STOCK",
        rows: await this.db.inventoryLayer.groupBy({
          by: ["warehouseId", "itemId"],
          where: scope(p, store),
          _sum: { remaining: true, remainingCost: true },
        }),
      };
    }
    if (body.message === "查看毛利") {
      if (!body.from || !body.to)
        return {
          mode: "LOCAL_RULES",
          intent: "CLARIFY",
          message: "请提供查询起止日期",
        };
      return {
        mode: "LOCAL_RULES",
        intent: "MARGIN",
        result: await this.pos.summary(p, store, {
          from: body.from,
          to: body.to,
        }),
      };
    }
    if (body.message === "生成采购草稿") {
      if (!body.suggestionId)
        return {
          mode: "LOCAL_RULES",
          intent: "CLARIFY",
          message: "请选择已计算的采购建议，核对数量和原因后人工确认",
        };
      const suggestion = await this.db.planningSuggestion.findFirst({
        where: { ...scope(p, store), id: body.suggestionId },
      });
      if (!suggestion) fail("NOT_FOUND", "建议不存在", 404);
      return {
        mode: "LOCAL_RULES",
        intent: "CONFIRM_REQUIRED",
        suggestion,
        message:
          "仅准备确认内容；请由有采购权限的人员核对建议并确认，助手不会下单、审核或过账",
      };
    }
    return {
      mode: "LOCAL_RULES",
      intent: "CLARIFY",
      message:
        "本地助手仅支持：查看库存、查看毛利、生成采购草稿。请补充这些意图所需的日期或建议；不执行自由文本指令或SQL。",
    };
  }
  async list(p: Principal, store: string) {
    await this.permit(p, store);
    const where = scope(p, store);
    const [forecasts, policies, inbounds, suggestions] = await Promise.all([
      this.db.forecastRun.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      this.db.planningPolicy.findMany({ where, take: 100 }),
      this.db.planningInbound.findMany({ where, take: 100 }),
      this.db.planningSuggestion.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
    ]);
    return {
      forecasts,
      policies,
      inbounds,
      suggestions,
      thousandModelEnabled: false,
      pendingRule: "R04",
      mode: "SYNTHETIC_LOCAL_ONLY",
    };
  }
}
function inputWarehouse(input: unknown) {
  return (input as { warehouseId: string }).warehouseId;
}
@Controller("stores/:storeId/planning")
@UseGuards(AuthGuard)
export class PlanningController {
  constructor(private readonly service: PlanningService) {}
  @Get() list(@Req() r: AuthRequest, @Param("storeId") s: string) {
    return this.service.list(r.principal, s);
  }
  @Post("forecasts") forecast(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Body() b: unknown,
  ) {
    return this.service.forecast(
      r.principal,
      s,
      b,
      r.headers["idempotency-key"],
    );
  }
  @Post("policies") policy(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Body() b: unknown,
  ) {
    return this.service.policy(r.principal, s, b, r.headers["idempotency-key"]);
  }
  @Post("inbounds") inbound(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Body() b: unknown,
  ) {
    return this.service.inbound(
      r.principal,
      s,
      b,
      r.headers["idempotency-key"],
    );
  }
  @Post("suggestions") suggestion(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Body() b: unknown,
  ) {
    return this.service.suggestion(
      r.principal,
      s,
      b,
      r.headers["idempotency-key"],
    );
  }
  @Post("suggestions/:id/confirm") confirm(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Param("id") id: string,
    @Body() b: unknown,
  ) {
    return this.service.confirm(
      r.principal,
      s,
      id,
      b,
      r.headers["idempotency-key"],
    );
  }
  @Post("assistant") assistant(
    @Req() r: AuthRequest,
    @Param("storeId") s: string,
    @Body() b: unknown,
  ) {
    return this.service.assistant(r.principal, s, b);
  }
}
