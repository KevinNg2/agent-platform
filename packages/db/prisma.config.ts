import path from "node:path";
import { defineConfig } from "prisma/config";

// Load the monorepo-root .env for local CLI use. In deployed envs, vars come from the platform.
try {
  process.loadEnvFile(path.resolve(process.cwd(), "../../.env"));
} catch {
  // no .env file - fine
}

export default defineConfig({
  schema: path.join("prisma", "schema.prisma"),
});
