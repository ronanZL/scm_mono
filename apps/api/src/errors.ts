import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import type { Response } from "express";
export function fail(code: string, message: string, status = 422): never {
  throw new HttpException({ code, message }, status);
}
@Catch()
export class Errors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    let status = 500,
      body: Record<string, unknown> = {
        code: "INTERNAL_ERROR",
        message: "操作失败，请联系管理员并提供请求编号",
      };
    if (error instanceof ZodError) {
      status = 422;
      body = {
        code: "VALIDATION_ERROR",
        message: "请检查填写内容",
        fieldErrors: error.flatten(),
      };
    } else if (error instanceof HttpException) {
      status = error.getStatus();
      const data = error.getResponse();
      body = typeof data === "object" ? { ...data } : { message: data };
    } else if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        status = 409;
        body = { code: "DUPLICATE_RECORD", message: "编码或记录已存在" };
      }
      if (error.code === "P2034") {
        status = 409;
        body = {
          code: "VERSION_CONFLICT",
          message: "并发操作冲突，请刷新后重试",
        };
      }
    }
    if (status === 500)
      console.error({
        requestId: res.getHeader("X-Request-Id"),
        errorType: error instanceof Error ? error.name : typeof error,
        code:
          error instanceof Prisma.PrismaClientKnownRequestError
            ? error.code
            : undefined,
      });
    res
      .status(status)
      .json({ ...body, requestId: res.getHeader("X-Request-Id") });
  }
}
