import { api } from "@/lib/api";

/** Shows today's digest exactly as the email would look. Sends nothing. */
export async function GET() {
  const preview = await api<{ subject: string; html: string; empty: boolean; emailConfigured: boolean }>("/digest/preview");
  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const notes = [
    `Subject: ${preview.subject}`,
    preview.empty ? "Nothing to report right now, so the scheduled digest would be skipped today." : null,
    preview.emailConfigured ? null : "Email isn't set up (RESEND_API_KEY), so it would only appear in the app.",
  ].filter(Boolean);
  const banner = `<div style="font:13px system-ui;background:#eef2ff;color:#3730a3;padding:10px 16px">${notes.map((n) => esc(n!)).join("<br>")}</div>`;
  return new Response(preview.html.replace(/<body([^>]*)>/, `<body$1>${banner}`), {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}
