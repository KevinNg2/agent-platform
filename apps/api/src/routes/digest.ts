import { Router } from "express";
import { previewDigest, sendDigest } from "@ap/worker";
import { assertNotDemo } from "../demo";
import { currentUser } from "../lib/auth";

/** Morning digest, mounted under /v1/digest. Settings live on PATCH /v1/me. */
export const digestRouter = Router();

/** What today's digest would contain right now (subject, HTML, text). Read-only; sends nothing. */
digestRouter.get("/preview", async (req, res) => {
  const user = currentUser(req);
  res.json(await previewDigest(user.id));
});

/** Send today's digest now (email if configured, plus in-app). Doesn't replace the scheduled one. */
digestRouter.post("/send", async (req, res) => {
  const user = currentUser(req);
  assertNotDemo(user, "Sending the digest");
  res.json(await sendDigest(user.id, { manual: true }));
});
