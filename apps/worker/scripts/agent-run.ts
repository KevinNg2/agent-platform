/**
 * DEV ONLY: run an agent for a user right here in the terminal (no worker or queue needed),
 * then print the report, tool calls, usage, and any proposals it created.
 *
 *   npm run agent:run -- GITHUB_TRACKER you@example.com
 *   npm run agent:run -- GITHUB_TRACKER you@example.com "Focus on the GameStore repo, last 30 days"
 *
 * Requires Postgres + Redis running and OPENAI_API_KEY in .env. The user must already exist
 * locally (run the API once, or `npm run github:connect-url -w @ap/api -- <email>`).
 */
import { prisma } from "@ap/db";
import { agentRegistry } from "@ap/agents";
import { closeQueues } from "@ap/jobs";
import { agentTypes, type AgentType } from "@ap/shared";
import { executeRun } from "../src/runAgent";

const [type, email, ...inputWords] = process.argv.slice(2);
const input = inputWords.join(" ").trim() || null;

function usage(msg: string): never {
  console.error(`${msg}\nUsage: npm run agent:run -- <${agentTypes.join("|")}> <email> ["optional instruction"]`);
  process.exit(1);
}

if (!type || !(agentTypes as readonly string[]).includes(type)) usage(`Unknown agent type: ${type ?? "(none)"}`);
if (!email) usage("Missing email");
if (!process.env.OPENAI_API_KEY) usage("OPENAI_API_KEY is not set in .env");
const agentType = type as AgentType;
if (!agentRegistry[agentType].available) usage(`${agentType} is not implemented yet`);

try {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) throw new Error(`No local user with email ${email}. Sign in once (or run github:connect-url) first.`);
  const config = await prisma.agentConfig.findUniqueOrThrow({ where: { userId_type: { userId: user.id, type: agentType } } });

  const inFlight = await prisma.agentRun.count({
    where: { agentConfigId: config.id, status: { in: ["QUEUED", "RUNNING"] } },
  });
  if (inFlight > 0) throw new Error("A run is already in progress for this agent.");

  const run = await prisma.agentRun.create({
    data: { userId: user.id, agentConfigId: config.id, trigger: "MANUAL", input: input ? { text: input } : undefined },
  });
  console.log(`\nRunning ${agentType} for ${email} (run ${run.id})${input ? `\nInstruction: ${input}` : ""}\n`);

  const started = Date.now();
  await executeRun(run.id).catch(() => undefined); // failure details are saved on the run; printed below

  const done = await prisma.agentRun.findUniqueOrThrow({
    where: { id: run.id },
    include: { proposals: { select: { id: true, actionType: true, payload: true, rationale: true, risk: true } } },
  });

  console.log(`Status: ${done.status} in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  if (done.error) console.log(`Error: ${done.error}`);
  console.log(`Model: ${done.model ?? "-"} | tokens in/out: ${done.inputTokens ?? 0}/${done.outputTokens ?? 0}`);

  const calls = (done.toolCalls ?? []) as { name: string; arguments: string | null }[];
  console.log(`\nTool calls (${calls.length}):`);
  for (const c of calls) console.log(`  - ${c.name}(${c.arguments ?? ""})`);

  console.log("\nOutput:");
  console.log(JSON.stringify(done.output, null, 2));

  console.log(`\nProposals awaiting approval (${done.proposals.length}):`);
  for (const p of done.proposals) {
    console.log(`  - [${p.risk}] ${p.actionType}: ${p.rationale}`);
    console.log(`    ${JSON.stringify(p.payload)}`);
  }
  if (done.status !== "SUCCEEDED") process.exitCode = 1;
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await Promise.all([prisma.$disconnect(), closeQueues()]);
}
