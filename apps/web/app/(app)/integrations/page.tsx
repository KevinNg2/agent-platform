import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import type { Me } from "@/lib/types";
import { connectGitHub, disconnectGitHub } from "./actions";

const messages: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "GitHub connected." },
  disconnected: { ok: true, text: "GitHub disconnected. Access was revoked on GitHub too." },
  error: { ok: false, text: "GitHub connection failed. Try again." },
};

export default async function IntegrationsPage({ searchParams }: { searchParams: Promise<{ github?: string; reason?: string }> }) {
  const { github: flash, reason } = await searchParams;
  const me = await api<Me>("/me");
  const gh = me.integrations.find((i) => i.provider === "GITHUB");
  const ghActive = gh?.status === "ACTIVE";
  const gcal = me.integrations.find((i) => i.provider === "GOOGLE_CALENDAR");
  const msg = flash ? messages[flash] : undefined;
  const demo = me.user.isDemo;

  return (
    <>
      <h1>Integrations</h1>
      <p className="sub">Accounts your agents can read from. Tokens are stored encrypted and refreshed automatically.</p>
      {msg && <div className={msg.ok ? "ok" : "error"}>{msg.text}{reason ? ` (${reason})` : ""}</div>}

      <div className="grid">
        <div className="card row between">
          <div>
            <b>GitHub</b> <span className={`badge ${gh?.status ?? ""}`}>{gh ? gh.status.replace("_", " ") : "NOT CONNECTED"}</span>
            <div className="muted small">
              {ghActive
                ? `${gh.metadata?.login ?? "Connected"}${gh.metadata?.installationId ? " · app installed" : " · app not installed on any repos yet"} · since ${formatDate(gh.updatedAt)}`
                : gh?.status === "NEEDS_REAUTH"
                  ? "Access expired. Reconnect to keep the GitHub tracker working."
                  : "Needed by the GitHub Progress Tracker."}
            </div>
          </div>
          <div className="row">
            {demo && <span className="small muted">Sample connection (demo)</span>}
            {ghActive && !demo && (
              <>
                <a className="btn" href="https://github.com/settings/installations" target="_blank" rel="noreferrer">
                  Choose repos ↗
                </a>
                <form action={disconnectGitHub} className="inline">
                  <button className="btn danger">Disconnect</button>
                </form>
              </>
            )}
            {!ghActive && !demo && (
              <form action={connectGitHub} className="inline">
                <button className="btn primary">{gh ? "Reconnect" : "Connect"}</button>
              </form>
            )}
          </div>
        </div>

        <div className="card row between">
          <div>
            <b>Google Calendar</b> <span className={`badge ${gcal?.status ?? ""}`}>{gcal ? gcal.status : "NOT CONNECTED"}</span>
            <div className="muted small">Needed by the Calendar Assistant and focus-block proposals. Coming in phase 2.</div>
          </div>
          <button className="btn" disabled>
            Connect
          </button>
        </div>
      </div>
    </>
  );
}
