import { Router } from "express";
import { z } from "zod";
import { prisma } from "@ap/db";
import { syncAgentSchedule } from "@ap/jobs";
import { registerDeviceInput } from "@ap/shared";
import { currentUser } from "../lib/auth";
import { notFound } from "../lib/errors";

export const meRouter = Router();

const timezone = z.string().refine((tz) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}, "invalid IANA timezone");

meRouter.get("/me", async (req, res) => {
  const user = currentUser(req);
  const integrations = await prisma.integration.findMany({
    where: { userId: user.id },
    select: { provider: true, status: true, scopes: true, metadata: true, updatedAt: true },
  });
  res.json({ user, integrations });
});

meRouter.patch("/me", async (req, res) => {
  const current = currentUser(req);
  const input = z
    .object({
      timezone: timezone.optional(),
      digestEnabled: z.boolean().optional(),
      digestHour: z.number().int().min(0).max(23).optional(),
    })
    .parse(req.body);
  const user = await prisma.user.update({ where: { id: current.id }, data: input });
  if (input.timezone && input.timezone !== current.timezone) {
    // Schedules are evaluated in the user's timezone, so re-sync them.
    const configs = await prisma.agentConfig.findMany({ where: { userId: user.id } });
    await Promise.all(configs.map((c) => syncAgentSchedule({ ...c, timezone: user.timezone })));
  }
  res.json({ user });
});

meRouter.post("/devices", async (req, res) => {
  const user = currentUser(req);
  const { platform, token } = registerDeviceInput.parse(req.body);
  const device = await prisma.pushDevice.upsert({
    where: { token },
    update: { userId: user.id, platform, lastSeen: new Date() },
    create: { userId: user.id, platform, token },
  });
  res.status(201).json({ device: { id: device.id, platform: device.platform } });
});

meRouter.get("/notifications", async (req, res) => {
  const user = currentUser(req);
  const notifications = await prisma.notification.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  res.json({ notifications });
});

meRouter.post("/notifications/:id/read", async (req, res) => {
  const user = currentUser(req);
  const { count } = await prisma.notification.updateMany({
    where: { id: req.params.id, userId: user.id, readAt: null },
    data: { readAt: new Date() },
  });
  if (count === 0 && !(await prisma.notification.findFirst({ where: { id: req.params.id, userId: user.id } }))) {
    throw notFound("Notification");
  }
  res.status(204).end();
});
