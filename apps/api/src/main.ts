import "./load-env"; // must stay the first import
import "reflect-metadata";
import { Logger, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { AppModule } from "./app.module";
import { assertConfig, config } from "./common/config";

async function bootstrap() {
  assertConfig();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ["error", "warn", "log"] });
  // Trust exactly TRUST_PROXY reverse proxies (local Next rewrite = 1; Vercel rewrite -> Render router = 2)
  // so req.ip is the real client IP for rate limiting, and spoofed X-Forwarded-For entries are ignored.
  app.set("trust proxy", config.trustProxy);
  app.disable("x-powered-by");
  app.use(helmet({ crossOriginResourcePolicy: { policy: "same-site" } }));
  app.use(cookieParser());
  app.enableCors({ origin: config.webOrigins, credentials: true, allowedHeaders: ["Content-Type", config.csrfHeader] });
  app.setGlobalPrefix("api", { exclude: [] });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, stopAtFirstError: true }));
  app.enableShutdownHooks();
  await app.listen(config.port, "0.0.0.0");
  Logger.log(`PlayNexus API listening on :${config.port}`, "Bootstrap");
}

void bootstrap();
