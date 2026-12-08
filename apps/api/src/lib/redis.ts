import { Redis } from "@upstash/redis";

/**
 * Upstash Redis over HTTP (REST), for small stateless features like rate limiting.
 * Separate from the BullMQ connection (@ap/jobs getRedis), which needs Redis's TCP protocol.
 * Null when UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN aren't set (e.g. local dev);
 * callers fall back to in-memory behavior.
 */
export const redis: Redis | null =
  process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
    ? new Redis({ url: process.env.UPSTASH_REDIS_REST_URL, token: process.env.UPSTASH_REDIS_REST_TOKEN })
    : null;
