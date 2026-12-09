/**
 * Transactional email via Resend's HTTP API (https://resend.com/docs/api-reference/emails/send-email).
 * Plain fetch, no SDK. Without RESEND_API_KEY, email is simply off; callers fall back to in-app only.
 *
 * Without a verified domain, Resend only delivers from onboarding@resend.dev to the address that
 * owns the Resend account, which is enough for a single-user portfolio deployment.
 */

export const emailConfigured = () => Boolean(process.env.RESEND_API_KEY);

export class EmailError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "EmailError";
  }
  /** 4xx (other than 429) won't succeed on retry. */
  get retryable() {
    return this.status === 429 || this.status >= 500;
  }
}

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Resend dedupes sends with the same key for 24h, so a retry can't double-send. */
  idempotencyKey: string;
}

export async function sendEmail(message: EmailMessage): Promise<{ id: string }> {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new EmailError("RESEND_API_KEY is not set", 0);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
      "idempotency-key": message.idempotencyKey,
    },
    body: JSON.stringify({
      from: process.env.DIGEST_FROM_EMAIL ?? "Agent Platform <onboarding@resend.dev>",
      to: [message.to],
      subject: message.subject,
      html: message.html,
      text: message.text,
    }),
  });
  const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
  if (!res.ok || !body.id) throw new EmailError(`Resend ${res.status}: ${body.message ?? "send failed"}`, res.status);
  return { id: body.id };
}
