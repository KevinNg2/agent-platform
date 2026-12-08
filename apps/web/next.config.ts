import path from "node:path";
import type { NextConfig } from "next";

// Share the monorepo-root .env in local dev. In deployed envs, vars come from the platform.
try {
  process.loadEnvFile(path.resolve(process.cwd(), "../../.env"));
} catch {
  // no .env file - fine
}

const nextConfig: NextConfig = {
  // @ap/shared ships TypeScript source.
  transpilePackages: ["@ap/shared"],
  env: {
    // Clerk's client reads NEXT_PUBLIC_*; reuse the single key from the root .env.
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:
      process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? process.env.CLERK_PUBLISHABLE_KEY ?? "",
    NEXT_PUBLIC_CLERK_SIGN_IN_URL: "/sign-in",
    NEXT_PUBLIC_CLERK_SIGN_UP_URL: "/sign-up",
    // Shows "Try the demo" on the sign-in page; the API independently refuses demo sign-ins unless enabled.
    NEXT_PUBLIC_DEMO_ENABLED: process.env.DEMO_ENABLED === "true" ? "true" : "",
  },
};

export default nextConfig;
