import * as Sentry from "@sentry/node";
import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { InvalidActionError } from "@ap/shared";
import { logger } from "./logger";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

export const notFound = (what = "Resource") => new HttpError(404, `${what} not found`, "not_found");

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof ZodError) {
    res.status(400).json({ error: { code: "validation_error", message: "Invalid request", issues: err.issues } });
    return;
  }
  if (err instanceof InvalidActionError) {
    res.status(400).json({ error: { code: "invalid_action", message: err.message, issues: err.issues } });
    return;
  }
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: { code: err.code ?? "error", message: err.message } });
    return;
  }
  logger.error({ err, path: req.path }, "unhandled error");
  Sentry.captureException(err);
  res.status(500).json({ error: { code: "internal_error", message: "Something went wrong" } });
};
