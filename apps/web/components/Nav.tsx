"use client";

import { UserButton } from "@clerk/nextjs";
import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { href: "/", label: "Dashboard" },
  { href: "/inbox", label: "Approval inbox", countKey: "pending" },
  { href: "/agents", label: "Agents" },
  { href: "/runs", label: "Run history" },
  { href: "/tasks", label: "Tasks" },
  { href: "/integrations", label: "Integrations" },
] as const;

export function Nav({ pending, email }: { pending: number | null; email: string | null }) {
  const pathname = usePathname();
  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  return (
    <nav>
      <div className="brand">⚡ Agent Platform</div>
      {links.map((l) => (
        <Link key={l.href} href={l.href} className={`nav ${isActive(l.href) ? "active" : ""}`}>
          {l.label}
          {"countKey" in l && pending ? <span className="count">{pending}</span> : null}
        </Link>
      ))}
      <div className="spacer" />
      <div className="user row">
        <UserButton />
        <span className="small">{email}</span>
      </div>
    </nav>
  );
}
