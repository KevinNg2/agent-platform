import { auth } from "@clerk/nextjs/server";
import { DemoBanner } from "@/components/DemoBanner";
import { Nav } from "@/components/Nav";
import { TimezoneSync } from "@/components/TimezoneSync";
import { api } from "@/lib/api";
import type { Me, Proposal } from "@/lib/types";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await auth.protect(); // redirects signed-out visitors to /sign-in
  // Nav badge data. If the API is down, still render the shell; pages show the error.
  const [me, pending] = await Promise.all([
    api<Me>("/me").catch(() => null),
    api<{ proposals: Proposal[] }>("/proposals").catch(() => null),
  ]);

  return (
    <div className="app">
      <Nav pending={pending?.proposals.length ?? null} email={me?.user.email ?? null} />
      <main>
        {me?.user.isDemo && <DemoBanner />}
        {/* The demo account keeps its seeded timezone. */}
        {me && !me.user.isDemo && <TimezoneSync current={me.user.timezone} />}
        {children}
      </main>
    </div>
  );
}
