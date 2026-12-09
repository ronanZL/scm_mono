import "reflect-metadata";
import { Controller, Get, Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { randomUUID } from "node:crypto";
import { json } from "express";
import { Database } from "./database";
import { Access, AuthGuard, SessionController } from "./auth";
import { MasterController, MasterService } from "./master";
import { SecurityController } from "./security";
import { AttachmentController } from "./attachments";
import { Errors } from "./errors";
import { config } from "./config";
@Controller("health")
class HealthController {
  constructor(private readonly db: Database) {}
  @Get() async health() {
    await this.db.$queryRaw`SELECT 1`;
    return { ok: true, phase: "P1" };
  }
}
@Module({
  controllers: [
    HealthController,
    SessionController,
    MasterController,
    SecurityController,
    AttachmentController,
  ],
  providers: [Database, Access, AuthGuard, MasterService],
})
export class AppModule {}
export async function createApp() {
  const app = await NestFactory.create(AppModule, {
    logger: ["error", "warn"],
    bodyParser: false,
  });
  app.use(json({ limit: "256kb" }));
  app.use((req: any, res: any, next: () => void) => {
    res.setHeader("X-Request-Id", randomUUID());
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    if (
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      req.headers.origin !== config.origin
    )
      return res
        .status(403)
        .json({ code: "ORIGIN_FORBIDDEN", message: "请求来源不允许" });
    next();
  });
  app.setGlobalPrefix("api/v1");
  app.useGlobalFilters(new Errors());
  app.enableShutdownHooks();
  return app;
}
