import type { Job } from "bullmq";
import { Prisma, prisma } from "@ap/db";
import type { NotificationJob } from "@ap/jobs";
import { logger } from "./logger";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

interface ExpoTicket {
  status: "ok" | "error";
  details?: { error?: string };
}

export async function processNotificationJob(job: Job<NotificationJob>) {
  const { userId, kind, title, body, data } = job.data;

  // Persist once (in-app inbox); retries only re-attempt push delivery.
  if (job.attemptsMade === 0) {
    await prisma.notification.create({
      data: { userId, kind, title, body, data: (data ?? Prisma.JsonNull) as Prisma.InputJsonValue },
    });
  }

  const devices = await prisma.pushDevice.findMany({ where: { userId } });
  const expo = devices.filter((d) => d.platform === "EXPO");

  if (expo.length > 0) {
    const res = await fetch(EXPO_PUSH_URL, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(expo.map((d) => ({ to: d.token, title, body, data: { kind, ...data } }))),
    });
    if (!res.ok) throw new Error(`Expo push failed: ${res.status}`);
    const { data: tickets } = (await res.json()) as { data: ExpoTicket[] };

    // Drop tokens for uninstalled apps.
    const stale = expo.filter((_, i) => tickets[i]?.details?.error === "DeviceNotRegistered");
    if (stale.length) await prisma.pushDevice.deleteMany({ where: { id: { in: stale.map((d) => d.id) } } });
  }

  if (devices.some((d) => d.platform === "WEB")) {
    // TODO(phase 4): Web Push via the `web-push` package + VAPID keys.
    logger.debug({ userId }, "web push not implemented yet");
  }
}
