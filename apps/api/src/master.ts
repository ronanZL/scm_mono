import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
  Injectable,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { Database } from "./database";
import { Access, AuthGuard, AuthRequest, hash, Principal } from "./auth";
import { fail } from "./errors";
import { editSchema, Kind, parseKind, schemas } from "./schemas";
type Tx = Prisma.TransactionClient;
const json = (value: unknown) =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
@Injectable()
export class MasterService {
  constructor(
    private readonly db: Database,
    private readonly access: Access,
  ) {}
  async permit(p: Principal, storeId: string, kind: Kind, write = false) {
    const cap =
      kind === "budgets"
        ? write
          ? "budget.manage"
          : "budget.view"
        : write
          ? "masterdata.manage"
          : "masterdata.view";
    const store = await this.access.require(p, storeId, cap);
    if (kind === "agreements")
      await this.access.require(p, storeId, "prices.view");
    return store;
  }
  async list(p: Principal, storeId: string, kind: Kind, query: unknown) {
    await this.permit(p, storeId, kind);
    const { cursor, limit } = z
      .object({
        cursor: z.string().uuid().optional(),
        limit: z.coerce.number().int().min(1).max(100).default(50),
      })
      .strict()
      .parse(query);
    const where = {
      tenantId: p.tenantId,
      storeId,
      ...(cursor ? { id: { gt: cursor } } : {}),
    };
    let rows: any[];
    if (kind === "agreements")
      rows = await this.db.agreement.findMany({
        where,
        orderBy: { id: "asc" },
        take: limit + 1,
      });
    else if (kind === "budgets")
      rows = await this.db.budget.findMany({
        where,
        orderBy: { id: "asc" },
        take: limit + 1,
      });
    else
      rows = (
        await this.db.masterRecord.findMany({
          where: { ...where, kind },
          orderBy: { id: "asc" },
          take: limit + 1,
        })
      ).map((row) => ({
        ...(row.data as object),
        id: row.id,
        version: row.version,
        updatedAt: row.updatedAt,
      }));
    const hasNext = rows.length > limit;
    rows = rows.slice(0, limit);
    return { items: rows, nextCursor: hasNext ? rows.at(-1).id : null };
  }
  async operation<T>(
    p: Principal,
    storeId: string,
    key: unknown,
    body: unknown,
    fn: (tx: Tx) => Promise<T>,
    lockStores: string[] = [],
  ) {
    const operationKey = z
      .string()
      .min(8)
      .max(100)
      .regex(/^[A-Za-z0-9_-]+$/)
      .parse(key);
    const requestHash = hash(JSON.stringify(body));
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.db.$transaction(
          async (tx) => {
            // One lock per actor/key prevents concurrent retries across different stores.
            await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${p.tenantId + p.userId + operationKey}))::text`;
            const existing = await tx.operation.findUnique({
              where: {
                tenantId_actorId_key: {
                  tenantId: p.tenantId,
                  actorId: p.userId,
                  key: operationKey,
                },
              },
            });
            if (existing) {
              if (existing.requestHash !== requestHash)
                fail(
                  "IDEMPOTENCY_CONFLICT",
                  "同一操作编号不能用于不同内容",
                  409,
                );
              return existing.result;
            }
            for (const lockedStore of [
              ...new Set([storeId, ...lockStores]),
            ].sort())
              await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${p.tenantId + lockedStore}))::text`;
            const result = await fn(tx);
            await tx.operation.create({
              data: {
                tenantId: p.tenantId,
                actorId: p.userId,
                storeId,
                key: operationKey,
                requestHash,
                result: json(result),
              },
            });
            return result;
          },
          { isolationLevel: "Serializable", timeout: 15000 },
        );
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2034" &&
          attempt < 2
        )
          continue;
        throw error;
      }
    }
  }
  async save(
    p: Principal,
    storeId: string,
    kind: Kind,
    raw: unknown,
    key: unknown,
    id?: string,
  ) {
    const store = await this.permit(p, storeId, kind, true);
    const edit = id ? editSchema.parse(raw) : null;
    const data: any = schemas[kind].parse(edit ? edit.data : raw);
    return this.operation(
      p,
      storeId,
      key,
      { storeId, kind, id, raw },
      async (tx) => {
        const where = { id: id || "", tenantId: p.tenantId, storeId };
        const previous = id
          ? kind === "agreements"
            ? await tx.agreement.findFirst({ where })
            : kind === "budgets"
              ? await tx.budget.findFirst({ where })
              : await tx.masterRecord.findFirst({ where: { ...where, kind } })
          : null;
        if (id && !previous) fail("NOT_FOUND", "记录不存在", 404);
        if (previous && previous.version !== edit!.expectedVersion)
          fail("VERSION_CONFLICT", "记录已修改，请刷新后重试", 409);
        const ref = async (refId: string, refKind: string) => {
          const record = await tx.masterRecord.findFirst({
            where: {
              id: refId,
              tenantId: p.tenantId,
              storeId,
              kind: refKind,
              active: true,
            },
          });
          if (!record)
            fail("INVALID_REFERENCE", "关联资料不存在、已停用或不属于本门店");
          return record;
        };
        if (data.supplierId) await ref(data.supplierId, "suppliers");
        if (data.itemId) await ref(data.itemId, "items");
        if (data.unitId) await ref(data.unitId, "units");
        if (data.categoryId) await ref(data.categoryId, "categories");
        if (
          kind === "items" &&
          previous &&
          (previous as any).data.unitId !== data.unitId &&
          ((await tx.inventoryLayer.count({
            where: { tenantId: p.tenantId, storeId, itemId: previous.id },
          })) ||
            (await tx.inventoryTransit.count({
              where: {
                tenantId: p.tenantId,
                targetStoreId: storeId,
                targetItemId: previous.id,
              },
            })))
        )
          fail("UNIT_IN_USE", "物品已有库存来源记录，不能更换库存基本单位");
        if (kind === "conversions") {
          const item = await ref(data.itemId, "items");
          if ((item.data as any).unitId === data.unitId)
            fail("INVALID_CONVERSION", "基本单位无需额外换算");
          const matches = await tx.masterRecord.findMany({
            where: { tenantId: p.tenantId, storeId, kind, active: true },
          });
          if (
            data.active &&
            matches.some(
              (x) =>
                x.id !== id &&
                (x.data as any).itemId === data.itemId &&
                (x.data as any).unitId === data.unitId,
            )
          )
            fail("DUPLICATE_CONVERSION", "同物品同单位只能有一条有效换算");
        }
        if (kind === "supply-scopes") {
          const matches = await tx.masterRecord.findMany({
            where: { tenantId: p.tenantId, storeId, kind, active: true },
          });
          if (
            data.active &&
            matches.some(
              (x) =>
                x.id !== id &&
                (x.data as any).itemId === data.itemId &&
                (x.data as any).supplierId === data.supplierId,
            )
          )
            fail("DUPLICATE_SCOPE", "供货范围已存在");
        }
        let result: any;
        if (kind === "agreements") {
          if (data.currency !== store.currency)
            fail("CURRENCY_MISMATCH", "协议币种必须与门店一致");
          const scope = await tx.masterRecord.findFirst({
            where: {
              tenantId: p.tenantId,
              storeId,
              kind: "supply-scopes",
              active: true,
              data: { path: ["supplierId"], equals: data.supplierId },
            },
          });
          const scopes = scope
            ? await tx.masterRecord.findMany({
                where: {
                  tenantId: p.tenantId,
                  storeId,
                  kind: "supply-scopes",
                  active: true,
                },
              })
            : [];
          if (
            !scopes.some(
              (x) =>
                (x.data as any).supplierId === data.supplierId &&
                (x.data as any).itemId === data.itemId,
            )
          )
            fail("OUT_OF_SUPPLY_SCOPE", "请先维护供应商供货范围");
          const item = await ref(data.itemId, "items");
          if ((item.data as any).unitId !== data.unitId) {
            const conversions = await tx.masterRecord.findMany({
              where: {
                tenantId: p.tenantId,
                storeId,
                kind: "conversions",
                active: true,
              },
            });
            if (
              !conversions.some(
                (x) =>
                  (x.data as any).itemId === data.itemId &&
                  (x.data as any).unitId === data.unitId,
              )
            )
              fail("UNIT_NOT_CONFIGURED", "请先维护采购单位换算");
          }
          const validFrom = new Date(data.validFrom),
            validTo = new Date(data.validTo);
          if (
            data.active &&
            (await tx.agreement.findFirst({
              where: {
                tenantId: p.tenantId,
                storeId,
                supplierId: data.supplierId,
                itemId: data.itemId,
                active: true,
                id: { not: id || "" },
                validFrom: { lte: validTo },
                validTo: { gte: validFrom },
              },
            }))
          )
            fail("AGREEMENT_OVERLAP", "该供方和物品的协议有效期重叠");
          const values = {
            ...data,
            validFrom,
            validTo,
            version: previous ? previous.version + 1 : 1,
          };
          result = id
            ? await tx.agreement.update({ where: { id }, data: values })
            : await tx.agreement.create({
                data: { ...values, tenantId: p.tenantId, storeId },
              });
        } else if (kind === "budgets") {
          if (data.currency !== store.currency)
            fail("CURRENCY_MISMATCH", "预算币种必须与门店一致");
          const precision =
            new Intl.NumberFormat("en", {
              style: "currency",
              currency: store.currency,
            }).resolvedOptions().maximumFractionDigits ?? 2;
          if ((data.amount.split(".")[1]?.length || 0) > precision)
            fail("AMOUNT_PRECISION", "预算金额超出币种精度");
          if (previous && (previous as any).month !== data.month)
            fail("IMMUTABLE_PERIOD", "已建预算月份不可变更");
          result = id
            ? await tx.budget.update({
                where: { id },
                data: { ...data, version: previous!.version + 1 },
              })
            : await tx.budget.create({
                data: { ...data, tenantId: p.tenantId, storeId },
              });
        } else {
          result = id
            ? await tx.masterRecord.update({
                where: { id },
                data: {
                  code: data.code,
                  data,
                  active: data.active,
                  version: previous!.version + 1,
                },
              })
            : await tx.masterRecord.create({
                data: {
                  tenantId: p.tenantId,
                  storeId,
                  kind,
                  code: data.code,
                  data,
                  active: data.active,
                },
              });
        }
        await tx.auditEvent.create({
          data: {
            tenantId: p.tenantId,
            storeId,
            actorId: p.userId,
            action: kind + (id ? ".update" : ".create"),
            entityId: result.id,
            ...(previous ? { before: json(previous) } : {}),
            after: json(result),
          },
        });
        return kind === "agreements" || kind === "budgets"
          ? result
          : { ...result.data, id: result.id, version: result.version };
      },
    );
  }
}
@Controller("stores/:storeId")
@UseGuards(AuthGuard)
export class MasterController {
  constructor(
    private readonly service: MasterService,
    private readonly db: Database,
    private readonly access: Access,
  ) {}
  @Get("master/:kind") list(
    @Req() req: AuthRequest,
    @Param("storeId") store: string,
    @Param("kind") kind: string,
    @Query() query: unknown,
  ) {
    return this.service.list(req.principal, store, parseKind(kind), query);
  }
  @Post("master/:kind") create(
    @Req() req: AuthRequest,
    @Param("storeId") store: string,
    @Param("kind") kind: string,
    @Body() body: unknown,
  ) {
    return this.service.save(
      req.principal,
      store,
      parseKind(kind),
      body,
      req.headers["idempotency-key"],
    );
  }
  @Patch("master/:kind/:id") update(
    @Req() req: AuthRequest,
    @Param("storeId") store: string,
    @Param("kind") kind: string,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.service.save(
      req.principal,
      store,
      parseKind(kind),
      body,
      req.headers["idempotency-key"],
      z.string().uuid().parse(id),
    );
  }
  @Get("audit") async audit(
    @Req() req: AuthRequest,
    @Param("storeId") store: string,
  ) {
    for (const cap of ["audit.view", "prices.view", "budget.view"])
      await this.access.require(req.principal, store, cap);
    return {
      items: await this.db.auditEvent.findMany({
        where: { tenantId: req.principal.tenantId, storeId: store },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 100,
      }),
    };
  }
  @Get("readiness") async readiness(
    @Req() req: AuthRequest,
    @Param("storeId") store: string,
  ) {
    await this.access.require(req.principal, store, "masterdata.view");
    return {
      phase: "P3",
      postingEnabled: !!(await this.db.purchasePolicy.findUnique({
        where: { storeId: store },
      })),
      pendingRules: ["R04"],
      message:
        "直接采购须先配置税额成本归属与舍入方式；审核校验协议、库存和预算。R04仅涉及后续预测。",
    };
  }
}
