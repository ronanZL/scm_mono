import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { z } from "zod";
import {
  Access,
  AuthGuard,
  AuthRequest,
  CAPABILITIES,
  passwordHash,
} from "./auth";
import { Database } from "./database";
import { MasterService } from "./master";
import { fail } from "./errors";
@Controller("stores/:storeId/security")
@UseGuards(AuthGuard)
export class SecurityController {
  constructor(
    private readonly db: Database,
    private readonly access: Access,
    private readonly master: MasterService,
  ) {}
  @Get() async list(
    @Req() req: AuthRequest,
    @Param("storeId") storeId: string,
  ) {
    await this.access.require(req.principal, storeId, "security.manage");
    return {
      roles: await this.db.role.findMany({
        where: { tenantId: req.principal.tenantId },
      }),
      users: await this.db.user.findMany({
        where: { tenantId: req.principal.tenantId },
        select: { id: true, email: true, name: true, active: true },
      }),
      grants: await this.db.grant.findMany({
        where: { tenantId: req.principal.tenantId, storeId },
      }),
    };
  }
  @Post("roles") async role(
    @Req() req: AuthRequest,
    @Param("storeId") storeId: string,
    @Body() raw: unknown,
  ) {
    await this.access.require(req.principal, storeId, "security.manage");
    const data = z
      .object({
        name: z.string().trim().min(1).max(60),
        capabilities: z.array(z.enum(CAPABILITIES)).max(CAPABILITIES.length),
      })
      .strict()
      .parse(raw);
    return this.master.operation(
      req.principal,
      storeId,
      req.headers["idempotency-key"],
      { action: "role", storeId, data },
      async (tx) => {
        const result = await tx.role.create({
          data: {
            ...data,
            capabilities: [...new Set(data.capabilities)],
            tenantId: req.principal.tenantId,
          },
        });
        await tx.auditEvent.create({
          data: {
            tenantId: req.principal.tenantId,
            storeId,
            actorId: req.principal.userId,
            action: "role.create",
            entityId: result.id,
            after: result,
          },
        });
        return result;
      },
    );
  }
  @Post("users") async user(
    @Req() req: AuthRequest,
    @Param("storeId") storeId: string,
    @Body() raw: unknown,
  ) {
    await this.access.require(req.principal, storeId, "security.manage");
    const data = z
      .object({
        name: z.string().trim().min(1).max(100),
        email: z.string().email().max(200),
        password: z.string().min(12).max(128),
      })
      .strict()
      .parse(raw);
    return this.master.operation(
      req.principal,
      storeId,
      req.headers["idempotency-key"],
      { action: "user", storeId, data },
      async (tx) => {
        const result = await tx.user.create({
          data: {
            name: data.name,
            email: data.email.toLowerCase(),
            passwordHash: passwordHash(data.password),
            tenantId: req.principal.tenantId,
          },
          select: { id: true, email: true, name: true, active: true },
        });
        await tx.auditEvent.create({
          data: {
            tenantId: req.principal.tenantId,
            storeId,
            actorId: req.principal.userId,
            action: "user.create",
            entityId: result.id,
            after: result,
          },
        });
        return result;
      },
    );
  }
  @Post("grants") async grant(
    @Req() req: AuthRequest,
    @Param("storeId") storeId: string,
    @Body() raw: unknown,
  ) {
    await this.access.require(req.principal, storeId, "security.manage");
    const data = z
      .object({
        userId: z.string().uuid(),
        roleId: z.string().uuid(),
        remove: z.boolean().default(false),
      })
      .strict()
      .parse(raw);
    if (data.userId === req.principal.userId)
      fail("SELF_GRANT_FORBIDDEN", "请由另一名授权管理员调整本人权限");
    return this.master.operation(
      req.principal,
      storeId,
      req.headers["idempotency-key"],
      { action: "grant", storeId, data },
      async (tx) => {
        if (
          !(await tx.user.findFirst({
            where: { id: data.userId, tenantId: req.principal.tenantId },
          })) ||
          !(await tx.role.findFirst({
            where: { id: data.roleId, tenantId: req.principal.tenantId },
          }))
        )
          fail("NOT_FOUND", "用户或角色不存在", 404);
        if (data.remove)
          await tx.grant.deleteMany({
            where: {
              userId: data.userId,
              roleId: data.roleId,
              tenantId: req.principal.tenantId,
              storeId,
            },
          });
        else
          await tx.grant.upsert({
            where: {
              userId_storeId_roleId: {
                userId: data.userId,
                storeId,
                roleId: data.roleId,
              },
            },
            create: {
              userId: data.userId,
              roleId: data.roleId,
              storeId,
              tenantId: req.principal.tenantId,
            },
            update: {},
          });
        await tx.auditEvent.create({
          data: {
            tenantId: req.principal.tenantId,
            storeId,
            actorId: req.principal.userId,
            action: data.remove ? "grant.remove" : "grant.add",
            entityId: data.userId,
            after: data,
          },
        });
        return { ok: true };
      },
    );
  }

  @Post("stores") async store(
    @Req() req: AuthRequest,
    @Param("storeId") storeId: string,
    @Body() raw: unknown,
  ) {
    await this.access.require(req.principal, storeId, "security.manage");
    const data = z
      .object({
        name: z.string().trim().min(1).max(100),
        currency: z
          .string()
          .regex(/^[A-Z]{3}$/)
          .refine(
            (v) => Intl.supportedValuesOf("currency").includes(v),
            "币种无效",
          ),
        timeZone: z
          .string()
          .max(100)
          .refine((v) => {
            try {
              new Intl.DateTimeFormat("en", { timeZone: v });
              return true;
            } catch {
              return false;
            }
          }, "时区无效"),
      })
      .strict()
      .parse(raw);
    return this.master.operation(
      req.principal,
      storeId,
      req.headers["idempotency-key"],
      { action: "store", storeId, data },
      async (tx) => {
        const result = await tx.store.create({
          data: { ...data, tenantId: req.principal.tenantId },
        });
        const grants = await tx.grant.findMany({
          where: {
            tenantId: req.principal.tenantId,
            storeId,
            userId: req.principal.userId,
          },
        });
        for (const grant of grants)
          await tx.grant.create({
            data: {
              tenantId: req.principal.tenantId,
              storeId: result.id,
              userId: req.principal.userId,
              roleId: grant.roleId,
            },
          });
        await tx.auditEvent.create({
          data: {
            tenantId: req.principal.tenantId,
            storeId,
            actorId: req.principal.userId,
            action: "store.create",
            entityId: result.id,
            after: JSON.parse(JSON.stringify(result)),
          },
        });
        return result;
      },
    );
  }
}
