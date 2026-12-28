import { CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor } from "@nestjs/common";
import { Request, Response } from "express";
import { Observable, tap } from "rxjs";
import { DskAuthenticatedRequest } from "../auth/auth.types";
import { PlatformLogsService, PlatformLogLevel } from "./platform-logs.service";

@Injectable()
export class PlatformRequestLoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger(PlatformRequestLoggingInterceptor.name);
  constructor(private readonly logs: PlatformLogsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== "http") return next.handle();
    const http = context.switchToHttp();
    const request = http.getRequest<DskAuthenticatedRequest & Request>();
    const response = http.getResponse<Response>();
    const startedAt = Date.now();
    const method = request.method.toUpperCase();
    const routePath = typeof request.route?.path === "string"
      ? String(request.baseUrl ?? "") + String(request.route.path)
      : ((request.path ?? "/").split("?")[0] ?? "/");
    const route = (routePath ?? "/").replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ":id").slice(0, 240) || "/";
    if (!request.dskPrincipal?.id || route.includes("/monitoring/logs")) return next.handle();

    const record = (statusCode: number) => {
      const level: PlatformLogLevel = statusCode >= 500 ? "error" : statusCode >= 400 ? "warning" : "info";
      const category = ["GET", "HEAD", "OPTIONS"].includes(method) ? "technical" : "audit";
      void this.logs.record({
        actorId: request.dskPrincipal.id, level, category,
        event: statusCode >= 400 ? "http.request.failed" : "http.request.completed",
        method, route, statusCode: Math.min(599, Math.max(100, statusCode || 200)),
        durationMs: Date.now() - startedAt,
      }).catch(() => this.logger.warn("Persistent request log write failed"));
    };

    return next.handle().pipe(
      tap({
        next: () => record(response.statusCode || 200),
        error: (error: unknown) => {
          const statusCode = typeof error === "object" && error !== null &&
            "getStatus" in error && typeof error.getStatus === "function"
            ? Number(error.getStatus()) : response.statusCode >= 400 ? response.statusCode : 500;
          record(statusCode);
        },
      }),
    );
  }
}
