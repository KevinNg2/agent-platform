# Agent Platform

[![CI](https://github.com/KevinNg2/agent-platform/actions/workflows/ci.yml/badge.svg)](https://github.com/KevinNg2/agent-platform/actions/workflows/ci.yml)

A multi-platform AI agent platform where agents **propose** actions and humans **approve** them.
Agents: Daily Task Manager, GitHub Progress Tracker, and Calendar & Meeting Assistant.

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
| `apps/web` | Next.js 16 web app: dashboard, approval inbox, agents, runs, tasks, integrations |
| `packages/shared` | Browser-safe Zod schemas + action registry (used by api, worker, web, mobile) |
| `packages/db` | Prisma schema + client |
| `packages/jobs` | Queue names, job payloads, enqueue helpers, schedulers |
| `packages/integrations` | Token encryption/refresh, Google Calendar + GitHub clients |
| `packages/agents` | Agent definitions, tools, proposal creation |

## Getting started

Prereqs: Node 22+, Docker, a [Clerk](https://clerk.com) application, an OpenAI API key, and a GitHub App (see below).

```bash
cp .env.example .env          # fill in CLERK_*, OPENAI_*, TOKEN_ENCRYPTION_KEY, GITHUB_APP_*
npm install
npm run services:up           # Postgres (host port 5433) + Redis
npm run db:migrate            # creates tables
npm run dev                   # api :4000, worker, web :3000
```

Run checks: `npm run typecheck` and `npm test`. Run an agent from the terminal: `npm run agent:run -- GITHUB_TRACKER <email>`.

Set `OPENAI_INPUT_USD_PER_MTOK` / `OPENAI_OUTPUT_USD_PER_MTOK` to your model's prices so each run records its cost.

### GitHub App setup

Create one at <https://github.com/settings/apps/new> (use a separate App for production):

| Setting | Value |
|---|---|
| Callback URL | `http://localhost:4000/integrations/github/callback` (dev). In production, use the web app's `/integrations/github/callback` and list it **first**. |
| Expire user authorization tokens | On |
| Request user authorization (OAuth) during installation | On |
| Webhook | Off (not used yet) |
| **Repository permissions** | **Issues: Read and write** · Contents: Read-only · Pull requests: Read-only · Metadata: Read-only |

Then copy the Client ID, a generated client secret, and the App's slug into `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, and `GITHUB_APP_SLUG`.

**Issues: Read and write is required.** Without it, approved `github.create_issue` proposals can't be labeled. On public repos the issue is still created (anyone can open one); on private repos creation fails. Labels are applied with a separate call after the issue is created, because labels in the create request are dropped unless the caller has push access, and this App deliberately has read-only Contents. If labeling fails, the reason is saved in the proposal's `result.labelError`.

If you change permissions on an existing App, approve the change on the installation (<https://github.com/settings/installations> → Configure → review request) before it takes effect.

### Google Calendar setup

Needed by the Calendar & Meeting Assistant and the Task Manager's focus-block proposals. In <https://console.cloud.google.com>:

1. Create a project, then enable the **Google Calendar API** (APIs & Services → Library).
2. **OAuth consent screen** (Google Auth Platform): user type **External**, publishing status **Testing**. Add your own Google account under **Test users**. Testing mode needs no Google verification, but only listed test users can connect, and their refresh tokens expire after 7 days (reconnect from the Integrations page).
3. **Data access**: add the scope `https://www.googleapis.com/auth/calendar.events` (plus `openid` and `email`).
4. **Clients** → Create client → **Web application**. Authorized redirect URI: `http://localhost:3000/integrations/google/callback` (and later `https://<your web app>/integrations/google/callback`).
5. Copy the client ID and secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. The redirect URI defaults to `${WEB_APP_URL}/integrations/google/callback`; override it with `GOOGLE_OAUTH_REDIRECT_URI`.

The app asks for one Calendar scope, `calendar.events` (read and write events, nothing else). Google lets users untick scopes on the consent screen, so the callback checks it was granted.

### Morning digest

One daily summary per user: today's meetings (from the Calendar & Meeting Assistant's briefing, if it ran today), overdue and due-today tasks, proposals waiting for approval, GitHub items that need attention, and each agent's latest summary from the last 24 hours. It's assembled from data the agents already produced, so it makes **no LLM calls**.

- **Settings:** Agents page → Morning digest: on/off and the hour, in the user's timezone. Preview shows the exact email; Send now sends one immediately.
- **Delivery:** an in-app notification (plus mobile push when a device is registered), and an email when `RESEND_API_KEY` is set. Without a verified domain, Resend only delivers from `onboarding@resend.dev` to the email that owns the Resend account.
- **Scheduling:** the worker's 5-minute sweep sends a digest once per local day, within 3 hours after the chosen hour, so a host that was asleep at that hour still sends it when it wakes. Each send claims the day with a conditional update on `lastDigestAt`, so overlapping sweeps can't double-send, and Resend's idempotency key stops a retried email. Days with nothing to report are skipped.

### Demo mode

Set `DEMO_ENABLED=true` to add a **Try the demo** button to the sign-in page. It signs visitors into a shared demo account (created in Clerk automatically, see `DEMO_USER_EMAIL`) with sample tasks, runs and proposals, using a one-time Clerk sign-in token.

- Agent runs are blocked for the demo account (API and worker), so public visitors can't spend OpenAI credits.
- Connecting or disconnecting integrations is blocked; the GitHub connection shown is sample data.
- Approving a GitHub issue or calendar event returns a simulated result. Task changes are real but only affect the demo account.
- Sample data reseeds when it's more than 30 minutes old, or from the banner's **Reset demo data** button. Sign-in tickets are single-use, expire after 2 minutes, and the endpoint is rate-limited (10 per minute per visitor, 60 per minute overall). With `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN` set, the limits live in Upstash via `@upstash/ratelimit` and survive restarts; otherwise they are in memory.

## Deployment (free tier)

| Piece | Host | Notes |
|---|---|---|
| Web (`apps/web`) | Vercel | Root Directory `apps/web`; `apps/web/vercel.json` pins the build to `next build` |
| API + worker | Render free web service | `render.yaml` Blueprint. `RUN_WORKER_IN_API=true` runs the BullMQ worker inside the API process, since free services can't run a separate worker. Sleeps after 15 idle minutes; the first request after that takes up to about a minute. |
| Postgres | Neon (free) | Use the **direct** (non-pooled) connection string; migrations run during the Render build (`npm run db:deploy`) |
| Redis | Upstash (free) | Use the `rediss://` (TLS) URL as `REDIS_URL` (BullMQ needs TCP), and the same database's REST URL and token as `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` (demo rate limit) |

Environment variables:

- **Render:** `DATABASE_URL`, `REDIS_URL`, `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY`, a **new** `TOKEN_ENCRYPTION_KEY`, `WEB_APP_URL` (the Vercel URL), and optionally `OPENAI_API_KEY`. The rest are set in `render.yaml`.
- **Vercel:** `API_URL` (the Render URL), `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY`, `DEMO_ENABLED=true`.

Clerk production instances require a domain you own; a Clerk **development** instance works on a `*.vercel.app` URL (with a small "Development mode" badge). GitHub connect in production needs a separate GitHub App whose first callback URL is `https://<web>/integrations/github/callback`, with `GITHUB_OAUTH_REDIRECT_URI` set to match.

## API (all under `/v1`, Clerk session required)

| Method | Path | |
|---|---|---|
| GET/PATCH | `/me` | Profile and integrations; PATCH sets `timezone`, `digestEnabled`, `digestHour` |
| GET/POST/PATCH/DELETE | `/tasks[/:id]` | Task CRUD |
| GET | `/proposals?status=PENDING` | Approval inbox |
| POST | `/proposals/:id/decision` | `{decision:"approve", editedPayload?}` or `{decision:"reject", reason?}` |
| GET/PATCH | `/agents[/:type]` | Agent configs (enabled, cron schedule, settings.model) |
| POST | `/agents/:type/runs` | Manual run, optional `{input}` instruction |
| GET | `/runs[/:id]` | Run history with tool calls, tokens, cost, proposals |
| POST | `/integrations/github/connect` | Returns the GitHub authorize URL (signed 10-min state) |
| POST | `/integrations/github/callback` | `{code, state}` from the web app; state must match the signed-in user |
| DELETE | `/integrations/github` | Revoke the grant and wipe tokens |
| POST | `/integrations/google/connect` | Returns the Google consent URL (signed 10-min state; 503 if Google isn't configured) |
| POST | `/integrations/google/callback` | `{code, state}` from the web app; checks the state user and that calendar access was granted |
| DELETE | `/integrations/google` | Revoke the grant on Google and wipe tokens |
| GET | `/digest/preview` | Today's digest as it would be sent (subject, HTML, text), without sending |
| POST | `/digest/send` | Send the digest now (doesn't count as the day's scheduled one) |
| POST | `/demo/reset` | Reseed the demo account's sample data (demo account only) |
| POST | `/devices` | Register Expo / Web Push token |
| GET | `/notifications` | In-app notifications |

Public (no session): `POST /demo/session` returns a one-time sign-in ticket for the demo account (404 unless `DEMO_ENABLED=true`).

## Known limitations / next steps

- The Calendar & Meeting Assistant reads the primary calendar only and briefs one day per run.
- Google OAuth in Testing mode: refresh tokens expire after 7 days. Publishing the app removes that limit but requires Google verification for the Calendar scope.
- The GitHub tracker reads commits on each repo's default branch only.
- A worker crash mid-execution leaves a proposal in `EXECUTING`. Add a sweep that reconciles stale `EXECUTING` rows.
- Web Push delivery is stubbed. Expo push works.
- Apps run with `tsx` in production for simplicity. Switch to a bundled build (tsup) before scaling.
