import type { ConnectDb } from "@pult/connect-db";
import { openConnectDb } from "@pult/connect-db-pg";
import type { Env } from "./env.js";

export function connectDbFromEnv(env: Env): ConnectDb {
  return openConnectDb(env).db;
}
