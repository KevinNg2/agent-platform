import pino from "pino";
import { env } from "./env";

export const logger = pino({
  level: env.LOG_LEVEL,
  base: { service: "api" },
  redact: ["req.headers.authorization", "req.headers.cookie"],
  ...(env.NODE_ENV === "development" ? { transport: { target: "pino-pretty" } } : {}),
});
