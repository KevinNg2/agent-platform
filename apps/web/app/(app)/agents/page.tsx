import { api } from "@/lib/api";
import type { AgentConfig, Me } from "@/lib/types";
import { AgentCard } from "./AgentCard";
import { DigestCard } from "./DigestCard";

export default async function AgentsPage() {
  const [{ agents }, me] = await Promise.all([api<{ agents: AgentConfig[] }>("/agents"), api<Me>("/me")]);
  const connected = (p: string) => me.integrations.some((i) => i.provider === p && i.status === "ACTIVE");
  const missing = [
    ...(connected("GITHUB") ? [] : ["GitHub"]),
    ...(connected("GOOGLE_CALENDAR") ? [] : ["Google Calendar"]),
  ];
  // Available agents first.
  const sorted = [...agents].sort((a, b) => Number(b.available) - Number(a.available));

  return (
    <>
      <h1>Agents</h1>
      <p className="sub">Turn agents on or off, set schedules, and start a run manually. Runs need the worker running.</p>
      <DigestCard enabled={me.user.digestEnabled} hour={me.user.digestHour} timezone={me.user.timezone} demo={me.user.isDemo} />
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))" }}>
        {sorted.map((a) => (
          <AgentCard key={a.id} agent={a} missing={missing} demo={me.user.isDemo} />
        ))}
      </div>
    </>
  );
}
