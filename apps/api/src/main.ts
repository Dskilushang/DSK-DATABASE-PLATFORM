import "reflect-metadata";
import { Logger, ValidationPipe } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { json } from "express";
import { AppModule } from "./app.module";

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    cors: false,
    bodyParser: false,
  });
  // Leave room for the bounded SQL parameters plus JSON escaping and statement text.
  app.use(json({ limit: "2mb" }));
  const config = app.get(ConfigService);

  app.setGlobalPrefix("v1");
  app.enableCors({
    origin: config.getOrThrow<string>("CORS_ORIGIN").split(","),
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

  await app.listen(config.getOrThrow<number>("API_PORT"), "0.0.0.0");
}

const logger = new Logger("Bootstrap");
void bootstrap().catch((error: unknown) => {
  logger.error("API startup failed", error instanceof Error ? error.stack : String(error));
  process.exitCode = 1;
});
