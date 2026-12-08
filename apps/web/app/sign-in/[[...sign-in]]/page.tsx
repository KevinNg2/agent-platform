import { SignIn } from "@clerk/nextjs";

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ demo?: string; __clerk_ticket?: string }> }) {
  const { demo, __clerk_ticket: ticket } = await searchParams;
  const demoEnabled = process.env.NEXT_PUBLIC_DEMO_ENABLED === "true";

  return (
    <div className="auth">
      <div style={{ display: "grid", gap: 16, justifyItems: "center" }}>
        {ticket && <p className="muted small">Signing you in to the demo…</p>}
        <SignIn />
        {demoEnabled && !ticket && (
          <div className="card" style={{ maxWidth: 400, textAlign: "center" }}>
            <b>Just looking around?</b>
            <p className="small muted" style={{ margin: "6px 0 12px" }}>
              Explore a demo account with sample agents, runs and proposals. No sign-up, and nothing touches real
              accounts.
            </p>
            <a className="btn primary" href="/demo">
              Try the demo
            </a>
            {demo === "unavailable" && <div className="error">The demo isn&apos;t available right now. Try again shortly.</div>}
          </div>
        )}
      </div>
    </div>
  );
}
