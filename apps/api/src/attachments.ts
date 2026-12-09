import {
  Controller,
  Get,
  Param,
  Post,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, unlink } from "node:fs/promises";
import { basename, join } from "node:path";
import type { Response } from "express";
import { z } from "zod";
import { Access, AuthGuard, AuthRequest } from "./auth";
import { Database } from "./database";
import { config } from "./config";
import { fail } from "./errors";
@Controller("stores/:storeId/attachments")
@UseGuards(AuthGuard)
export class AttachmentController {
  constructor(
    private readonly db: Database,
    private readonly access: Access,
  ) {}
  @Post()
  @UseInterceptors(
    FileInterceptor("file", {
      limits: { fileSize: 5 * 1024 * 1024, files: 1 },
    }),
  )
  async upload(
    @Req() req: AuthRequest,
    @Param("storeId") storeId: string,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    await this.access.require(req.principal, storeId, "attachments.upload");
    if (!file) fail("FILE_REQUIRED", "请选择PDF或图片");
    const b = file.buffer;
    const mime =
      b.subarray(0, 5).toString() === "%PDF-"
        ? "application/pdf"
        : b
              .subarray(0, 8)
              .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
          ? "image/png"
          : b[0] === 255 && b[1] === 216 && b[2] === 255
            ? "image/jpeg"
            : null;
    if (!mime) fail("UNSUPPORTED_FILE", "仅支持PDF、PNG、JPEG");
    const storageKey = randomUUID();
    await mkdir(config.storage, { recursive: true });
    const path = join(config.storage, storageKey);
    await writeFile(path, b, { flag: "wx", mode: 0o600 });
    try {
      return await this.db.$transaction(async (tx) => {
        const record = await tx.attachment.create({
          data: {
            tenantId: req.principal.tenantId,
            storeId,
            actorId: req.principal.userId,
            originalName: basename(file.originalname).slice(0, 200),
            storageKey,
            mimeType: mime,
            size: file.size,
            sha256: createHash("sha256").update(b).digest("hex"),
          },
        });
        await tx.auditEvent.create({
          data: {
            tenantId: req.principal.tenantId,
            storeId,
            actorId: req.principal.userId,
            action: "attachment.upload",
            entityId: record.id,
            after: { name: record.originalName, size: record.size },
          },
        });
        return {
          id: record.id,
          name: record.originalName,
          size: record.size,
          mimeType: mime,
        };
      });
    } catch (e) {
      await unlink(path);
      throw e;
    }
  }
  @Get() async list(
    @Req() req: AuthRequest,
    @Param("storeId") storeId: string,
  ) {
    await this.access.require(req.principal, storeId, "attachments.view");
    return {
      items: await this.db.attachment.findMany({
        where: { tenantId: req.principal.tenantId, storeId },
        orderBy: { createdAt: "desc" },
        take: 100,
        select: {
          id: true,
          originalName: true,
          mimeType: true,
          size: true,
          createdAt: true,
        },
      }),
    };
  }
  @Get(":id") async download(
    @Req() req: AuthRequest,
    @Param("storeId") storeId: string,
    @Param("id") id: string,
    @Res() res: Response,
  ) {
    await this.access.require(req.principal, storeId, "attachments.view");
    const record = await this.db.attachment.findFirst({
      where: {
        id: z.string().uuid().parse(id),
        tenantId: req.principal.tenantId,
        storeId,
      },
    });
    if (!record) fail("NOT_FOUND", "附件不存在", 404);
    res.setHeader("Content-Type", record.mimeType);
    res.setHeader(
      "Content-Disposition",
      "attachment; filename*=UTF-8''" + encodeURIComponent(record.originalName),
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    try {
      res.send(await readFile(join(config.storage, record.storageKey)));
    } catch {
      fail("FILE_UNAVAILABLE", "附件暂不可用", 503);
    }
  }
}
