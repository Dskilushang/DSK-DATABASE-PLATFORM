import "reflect-metadata";
import { Logger, ValidationPipe } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import service from "./service.mjs";

const DEFAULT_CORS_ORIGIN = "http://localhost:3000";

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { cors: false });
  const config = app.get(ConfigService);

  app.setGlobalPrefix("v1");
  app.enableCors({
    origin: (config.get<string>("CORS_ORIGIN") ?? DEFAULT_CORS_ORIGIN).split(","),
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.enableShutdownHooks();

  await app.listen(service.port(), "0.0.0.0");
}

const logger = new Logger("Bootstrap");
void bootstrap().catch((error: unknown) => {
  logger.error("API startup failed", error instanceof Error ? error.stack : String(error));
  process.exitCode = 1;
});
