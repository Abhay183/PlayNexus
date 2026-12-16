import "./load-env"; // must stay the first import
import "reflect-metadata";
import { Logger, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import compression from "compression";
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
  app.use(compression({ threshold: 1024 })); // JSON payloads like /games/home shrink ~5x over the wire
  app.use(cookieParser());
  app.enableCors({ origin: config.webOrigins, credentials: true, allowedHeaders: ["Content-Type", config.csrfHeader] });
  app.setGlobalPrefix("api", { exclude: [] });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, stopAtFirstError: true }));
  app.enableShutdownHooks();
  await app.listen(config.port, "0.0.0.0");
  // Keep idle connections from the proxy in front of us (Vercel rewrite, Render router) open longer than their
  // own idle timeout, so they're reused instead of re-handshaking TLS on every request.
  const server = app.getHttpServer();
  server.keepAliveTimeout = 75_000;
  server.headersTimeout = 76_000;
  Logger.log(`PlayNexus API listening on :${config.port}`, "Bootstrap");
}

void bootstrap();
