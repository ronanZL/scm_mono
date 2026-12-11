import {
  Body,
  CanActivate,
  Controller,
  ExecutionContext,
  Get,
  Injectable,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import {
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import type { Request, Response } from "express";
import { z } from "zod";
import { Database } from "./database";
import { config } from "./config";
import { fail } from "./errors";
export const CAPABILITIES = [
  "masterdata.view",
  "masterdata.manage",
  "prices.view",
  "budget.view",
  "budget.manage",
  "attachments.upload",
  "attachments.view",
  "audit.view",
  "security.manage",
  "purchase.view",
  "purchase.edit",
  "purchase.approve",
  "purchase.backdate",
  "purchase.configure",
  "payments.record",
  "procurement.manage",
  "inventory.view",
  "inventory.edit",
  "inventory.approve",
  "inventory.backdate",
  "pos.view",
  "pos.configure",
  "pos.sync",
  "pos.process",
  "pos.return",
  "planning.view",
  "planning.configure",
  "planning.calculate",
  "planning.confirm",
  "assistant.use",
] as const;
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export const passwordHash = (s: string) => {
  const salt = randomBytes(16).toString("hex");
  return salt + ":" + scryptSync(s, salt, 64).toString("hex");
};
export function passwordMatches(s: string, stored: string) {
  const [salt, key] = stored.split(":");
  const computed = scryptSync(s, salt, 64);
  const expected = Buffer.from(key, "hex");
  return (
    expected.length === computed.length && timingSafeEqual(expected, computed)
  );
}
export interface Principal {
  userId: string;
  tenantId: string;
  sessionId: string;
  csrfToken: string;
}
export interface AuthRequest extends Request {
  principal: Principal;
}
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly db: Database) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<AuthRequest>();
    const token = req.headers.cookie
      ?.split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith("scm_session="))
      ?.slice(12);
    if (!token || !/^[a-f0-9]{64}$/.test(token))
      fail("UNAUTHORIZED", "请先登录", 401);
    const session = await this.db.session.findUnique({
      where: { id: hash(token) },
    });
    if (!session || session.expiresAt.getTime() <= Date.now())
      fail("UNAUTHORIZED", "登录已过期", 401);
    const user = await this.db.user.findUnique({
      where: { id: session.userId },
    });
    if (!user?.active) fail("UNAUTHORIZED", "账号不可用", 401);
    if (
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      req.headers["x-csrf-token"] !== session.csrfToken
    )
      fail("CSRF_INVALID", "请求校验失败，请刷新", 403);
    req.principal = {
      userId: user.id,
      tenantId: user.tenantId,
      sessionId: session.id,
      csrfToken: session.csrfToken,
    };
    return true;
  }
}
@Injectable()
export class Access {
  constructor(private readonly db: Database) {}
  async stores(p: Principal) {
    const grants = await this.db.grant.findMany({
      where: { tenantId: p.tenantId, userId: p.userId },
    });
    const roles = await this.db.role.findMany({
      where: { tenantId: p.tenantId, id: { in: grants.map((g) => g.roleId) } },
    });
    const stores = await this.db.store.findMany({
      where: { tenantId: p.tenantId, id: { in: grants.map((g) => g.storeId) } },
      orderBy: { name: "asc" },
    });
    return stores.map((s) => ({
      ...s,
      capabilities: [
        ...new Set(
          grants
            .filter((g) => g.storeId === s.id)
            .flatMap(
              (g) => roles.find((r) => r.id === g.roleId)?.capabilities || [],
            ),
        ),
      ],
    }));
  }
  async require(p: Principal, storeId: string, capability: string) {
    const store = (await this.stores(p)).find((s) => s.id === storeId);
    if (!store) fail("NOT_FOUND", "门店不存在或无权访问", 404);
    if (!store.capabilities.includes(capability))
      fail("FORBIDDEN", "无此操作权限", 403);
    return store;
  }
}
@Controller("session")
export class SessionController {
  constructor(
    private readonly db: Database,
    private readonly access: Access,
  ) {}
  @Post("login")
  async login(
    @Body() raw: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const body = z
      .object({
        email: z.string().email().max(200),
        password: z.string().min(1).max(256),
      })
      .strict()
      .parse(raw);
    const email = body.email.toLowerCase(),
      key = hash(email + "|" + req.ip);
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))::text`;
      const row = await tx.loginAttempt.findUnique({ where: { key } });
      if (row?.blockedUntil && row.blockedUntil.getTime() > Date.now())
        fail("RATE_LIMITED", "尝试过多，请15分钟后重试", 429);
      const count =
        row && Date.now() - row.windowStart.getTime() < 900000
          ? row.count + 1
          : 1;
      await tx.loginAttempt.upsert({
        where: { key },
        create: { key, count: 1 },
        update: {
          count,
          windowStart: count === 1 ? new Date() : row!.windowStart,
          blockedUntil: count >= 10 ? new Date(Date.now() + 900000) : null,
        },
      });
    });
    const user = await this.db.user.findUnique({ where: { email } });
    const valid = passwordMatches(
      body.password,
      user?.passwordHash || "dummy:" + "0".repeat(128),
    );
    if (!user?.active || !valid)
      fail("INVALID_CREDENTIALS", "账号或密码错误", 401);
    await this.db.loginAttempt.deleteMany({ where: { key } });
    const token = randomBytes(32).toString("hex");
    const session = await this.db.session.create({
      data: {
        id: hash(token),
        userId: user.id,
        csrfToken: randomBytes(32).toString("hex"),
        expiresAt: new Date(Date.now() + 8 * 3600000),
      },
    });
    res.cookie("scm_session", token, {
      httpOnly: true,
      sameSite: "strict",
      secure: config.secure,
      path: "/",
      maxAge: 8 * 3600000,
    });
    return this.view({
      userId: user.id,
      tenantId: user.tenantId,
      sessionId: session.id,
      csrfToken: session.csrfToken,
    });
  }
  private async view(p: Principal) {
    const user = await this.db.user.findUniqueOrThrow({
      where: { id: p.userId },
      select: { id: true, email: true, name: true },
    });
    const tenant = await this.db.tenant.findUniqueOrThrow({
      where: { id: p.tenantId },
      select: { id: true, name: true },
    });
    return {
      user,
      tenant,
      stores: await this.access.stores(p),
      csrfToken: p.csrfToken,
    };
  }
  @Get() @UseGuards(AuthGuard) me(@Req() req: AuthRequest) {
    return this.view(req.principal);
  }
  @Post("logout")
  @UseGuards(AuthGuard)
  async logout(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.db.session.deleteMany({
      where: { id: req.principal.sessionId },
    });
    res.clearCookie("scm_session", {
      path: "/",
      httpOnly: true,
      sameSite: "strict",
      secure: config.secure,
    });
    return { ok: true };
  }

  @Post("password")
  @UseGuards(AuthGuard)
  async changePassword(
    @Req() req: AuthRequest,
    @Body() raw: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const data = z
      .object({
        currentPassword: z.string().min(1).max(256),
        newPassword: z.string().min(12).max(128),
      })
      .strict()
      .parse(raw);
    const user = await this.db.user.findUniqueOrThrow({
      where: { id: req.principal.userId },
    });
    if (!passwordMatches(data.currentPassword, user.passwordHash))
      fail("INVALID_CREDENTIALS", "当前密码错误", 401);
    await this.db.$transaction(async (tx) => {
      const updated = await tx.user.updateMany({
        where: { id: user.id, passwordHash: user.passwordHash },
        data: { passwordHash: passwordHash(data.newPassword) },
      });
      if (updated.count !== 1)
        fail("VERSION_CONFLICT", "密码已修改，请重新登录", 409);
      await tx.session.deleteMany({ where: { userId: user.id } });
    });
    res.clearCookie("scm_session", {
      path: "/",
      httpOnly: true,
      sameSite: "strict",
      secure: config.secure,
    });
    return { ok: true };
  }
}
