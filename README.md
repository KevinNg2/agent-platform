# Agent Platform

A multi-platform AI agent platform where agents **propose** actions and humans **approve** them.
Agents: Daily Task Manager (live), GitHub Progress Tracker (live), Calendar Assistant (phase 2).

## Architecture

```
web (Next.js) ─┐                      ┌─> Postgres (Prisma)
mobile (Expo) ─┴─> api (Express) ─────┤
                                      └─> Redis (BullMQ) ─> worker
                                                             ├─ agent-runs   (OpenAI Agents SDK)
                                                             ├─ action-exec  (deterministic executors)
                                                             └─ notifications (Expo push, in-app)
```

**Propose / approve / execute.** Agents only have read tools and `propose_*` tools. A proposal is a
row in `ActionProposal` whose payload is validated against the action registry
([packages/shared/src/actions.ts](packages/shared/src/actions.ts)). When the user approves (optionally
editing the payload), the worker re-validates it and runs a plain-TypeScript executor. No LLM is involved in writes.

Safety properties:
- **Atomic state transitions**: `PENDING → APPROVED/REJECTED → EXECUTING → EXECUTED/FAILED` use conditional updates, so double-taps and duplicate job deliveries are no-ops.
- **Idempotency**: each proposal has a content hash, so identical proposals are deduped and rejected ideas aren't re-proposed. Executors use it to make retries safe, e.g. as the deterministic Google event ID.
- **Retry classification**: provider 5xx/429 errors and network errors are retried with backoff. Validation errors, auth errors, and missing resources fail immediately and notify the user.
- **Budgets**: max turns per run, a daily token budget per user, and at most one in-flight run per agent.
- **Expiry**: undecided proposals expire after a per-action TTL.
- **Secrets**: OAuth tokens are encrypted with AES-256-GCM, and the format is versioned to allow key rotation.

## Layout

| Path | Purpose |
|---|---|
| `apps/api` | Express REST API, Clerk auth, Zod validation |
| `apps/worker` | BullMQ workers: agent runs, action execution, notifications, sweeps |
| `packages/shared` | Browser-safe Zod schemas + action registry (used by api, worker, web, mobile) |
| `packages/db` | Prisma schema + client |
| `packages/jobs` | Queue names, job payloads, enqueue helpers, schedulers |
| `packages/integrations` | Token encryption/refresh, Google Calendar + GitHub clients |
| `packages/agents` | Agent definitions, tools, proposal creation |

## Getting started

Prereqs: Node 22+, Docker.

```bash
cp .env.example .env          # fill in CLERK_*, OPENAI_API_KEY, TOKEN_ENCRYPTION_KEY
npm install
npm run services:up           # Postgres + Redis
npm run db:migrate            # creates tables
npm run dev                   # api on :4000 + worker
```

Run checks: `npm run typecheck` and `npm test`.

## API (all under `/v1`, Clerk session required)

| Method | Path | |
|---|---|---|
| GET/PATCH | `/me` | Profile, integrations, timezone |
| GET/POST/PATCH/DELETE | `/tasks[/:id]` | Task CRUD |
| GET | `/proposals?status=PENDING` | Approval inbox |
| POST | `/proposals/:id/decision` | `{decision:"approve", editedPayload?}` or `{decision:"reject", reason?}` |
| GET/PATCH | `/agents[/:type]` | Agent configs (enabled, cron schedule, settings.model) |
| POST | `/agents/:type/runs` | Manual run, optional `{input}` instruction |
| GET | `/runs[/:id]` | Run history with tool calls, tokens, cost, proposals |
| POST | `/integrations/github/connect` | Returns the GitHub authorize URL (signed 10-min state) |
| POST | `/integrations/github/callback` | `{code, state}` from the web app; state must match the signed-in user |
| DELETE | `/integrations/github` | Revoke the grant and wipe tokens |
| POST | `/devices` | Register Expo / Web Push token |
| GET | `/notifications` | In-app notifications |

## Known limitations / next steps

- GitHub connect is built; Google Calendar connect is not yet. Until the web app exists, use `npm run github:connect-url -w @ap/api -- <clerk email>` (dev-only callback at `GET /integrations/github/callback`).
- The GitHub tracker reads commits on each repo's default branch only.
- A worker crash mid-execution leaves a proposal in `EXECUTING`. Add a sweep that reconciles stale `EXECUTING` rows.
- Web Push delivery is stubbed. Expo push works.
- Apps run with `tsx` in production for simplicity. Switch to a bundled build (tsup) before scaling.
