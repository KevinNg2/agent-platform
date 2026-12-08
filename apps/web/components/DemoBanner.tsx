"use client";

import { SignOutButton } from "@clerk/nextjs";
import { useTransition } from "react";
import { resetDemo } from "@/app/(app)/demo-actions";

export function DemoBanner() {
  const [pending, start] = useTransition();
  return (
    <div className="note row between" style={{ marginTop: 0, marginBottom: 20 }}>
      <span>
        <b>Demo account.</b> Sample data only. Approvals are simulated for GitHub and Calendar, and agent runs are
        turned off.
      </span>
      <span className="row">
        <button className="btn" disabled={pending} onClick={() => start(() => resetDemo())}>
          {pending ? "Resetting…" : "Reset demo data"}
        </button>
        <SignOutButton redirectUrl="/sign-up">
          <button className="btn primary">Create your own account</button>
        </SignOutButton>
      </span>
    </div>
  );
}
