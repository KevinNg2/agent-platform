import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().default(4000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  CLERK_SECRET_KEY: z.string().min(1),
  CLERK_PUBLISHABLE_KEY: z.string().min(1),
  CORS_ORIGINS: z.string().default("http://localhost:3000"),
  SENTRY_DSN: z.string().optional(),
  LOG_LEVEL: z.string().default("info"),
  /** Run the BullMQ worker inside the API process (for hosts where a separate worker costs extra). */
  RUN_WORKER_IN_API: z.stringbool().default(false),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error(`Invalid environment:\n${z.prettifyError(parsed.error)}`);
  process.exit(1);
}

export const env = parsed.data;
