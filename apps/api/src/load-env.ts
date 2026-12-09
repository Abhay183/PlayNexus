import { existsSync } from "fs";
import { resolve } from "path";

/**
 * Loads apps/api/.env for local development (Node >= 20.12 built-in, no dependency).
 * Real environment variables always win; in containers there is no .env file and this is a no-op.
 */
const file = resolve(__dirname, "..", ".env");
if (existsSync(file)) {
  const before = { ...process.env };
  process.loadEnvFile(file);
  Object.assign(process.env, before);
}
