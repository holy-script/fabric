# Fabric OS — System of Systems Roadmap & Research Handoff

> **Quick Resume Header (For New Chats & Agents)**
> - **Date:** December 27, 2026
> - **Repository:** `/Users/holyscript/Desktop/projects/fabric` (branch `main`)
> - **Active Phase:** `Phase 4` (Fabric HQ Unified Command Console — `fabric-hq.vercel.app`)
> - **Phase Tracker:** `[x] Phase 0` · `[x] Phase 1` · `[x] Phase 1.5` · `[x] Phase 2` · `[x] Phase 3` · `[ ] Phase 4`
> - **Mirrored Working Memory Keys:** `research/fabric_system_of_systems_roadmap`, `core/fabric_constitution`
> - **Hard Invariants:**
>   - **Upstash QStash Only:** Never add `"crons"` to `vercel.json`.
>   - **Vercel Hobby 12-Function Cap:** Do NOT add any new `api/*.ts` files (12/12 currently used).
>   - **Secrets Safety:** Never print, log, or commit API keys, tokens, `.env`, or `.dev.vars`.
>   - **TDD & Green Builds:** Both root (`npm run build`, `bun test`) and `cloud/` (`npm run typecheck`, `bun test`) must pass 100%.

---

## 1. Cloudflare Cloud Brain Audit (`cloud/` — `fabric-cloud-brain`)

### Current Live Baseline (~15% utilization)
- `@cloudflare/computer` `Workspace` storing `/constitution.md` and `/sops/ooda.md`
- Embedded SQLite `PropertyGraph` (`nodes`, `node_tags`, `edges`, `sensor_readings`, `interaction_log`, FTS5 search, `WITH RECURSIVE` multi-hop traversal)
- 15-minute `evaluateOodaTick` alarm with quiet-hours guard (`23:00-08:00 IST`) and silence/cooldown gating
- Google Calendar `.ics` polling to suppress nudges during live events
- Telegram HTML card dispatch
- Optional passive watchdog calling Vercel `/api/cron?job=dispatch` (`ENABLE_CRON_WATCHDOG=true`)

### Unlocked Next-Tier Capabilities
- **Dynamic Workers (`worker_loaders` + Code Mode):** Millisecond sandboxed execution and self-authored tool extensions without cold-start containers.
- **`@cloudflare/think` durable reasoning harness:** Multi-step planning with native Human-in-the-Loop approvals (`approveExecution` / `rejectExecution`) surfaced via Telegram buttons.
- **Cloudflare Sandboxes escape hatch + R2 spillover:** Full Linux container with FUSE-mounted workspace for heavy compute or build jobs, plus R2 storage for large artifacts.
- **Bi-temporal graph edges:** `valid_from`, `valid_until`, `superseded_at` columns for non-destructive belief evolution.
- **`MCPClientManager`:** Outbound MCP tool composition from inside the Cloud Brain.
- **Persistent CDP Cloud Browser (`agents/browser/ai-sdk`):** Cloud-native browser automation decoupled from the operator's local laptop.

---

## 2. Deep Research Synthesis (Fabric Knowledge Vault + Late-2026 Frontier)

### 4-Layer "Framework of Frameworks" Architecture

| Layer | Responsibility | Key Components |
| :--- | :--- | :--- |
| **1. Kernel (Immutable Contracts)** | Long-lived truth, temporal consistency, memory hygiene, minimal tool surface | `/constitution.md`, Bi-Temporal Property Graph (Zep/Graphiti: `valid_from`, `valid_until`, `superseded_at`), Active Memory pre-turn sub-agent + 3-Phase Nightly "Dreaming" Consolidation (OpenClaw pattern), lean 5-tool MCP Kernel + A2A |
| **2. Harnesses (Swappable Brains)** | Scheduling, reasoning, self-improving procedures, safe execution | Fast deterministic OODA tick + `@cloudflare/think` with `worker_loaders` Code Mode & Telegram approval gates + Hermes-style `/skills/*.md` procedural skill compiler & 7-day Curator loop. Wrap `@cloudflare/computer` behind a thin `WorkspaceAdapter`. |
| **3. Pluggable Domain Modules (Cartridges)** | Hot-swappable personal domains and reality sensors | `StudyDeckRegistry`, Sonic Mind / **FabricPipe (NewPipe)**, Market Radar (`GOLDBEES`), Quest Tracker, Sensor Adapters (Calendar `.ics`, FOCI BLE, ADB, Local MacBook M3 Pro outbound WebSocket worker + Insomnia overnight runner) |
| **4. Interaction Surfaces (Dumb Views)** | Zero-logic views over the Kernel | Revamped Web Cockpit SPA (warm dark amber-wood / mellow cream palette, Space Grotesk) dual-purposed as a **Telegram Mini App**, Telegram inline HTML cards & 1-tap approvals, **MCP Apps (`ui://` resources via `@modelcontextprotocol/ext-apps`)**, macOS Notch/HUD, optional out-of-band critical alert channel (`ntfy`/SMS) |

### Clean Dual-Brain Boundary
- **Cloudflare (`cloud/` — `fabric-cloud-brain`):** Always-on Cortex & Agent Runtime (OODA loop, workspace, SQLite property graph, durable alarms, future `@cloudflare/think` + Code Mode).
- **Vercel / Firestore (root):** Gateway, Ledger & 5-Tool MCP Hub (12 serverless functions max, Upstash QStash exact-second cron dispatch, Firestore persistent memory, Telegram webhook ingress, public availability/contact APIs).

---

## 3. Phased Execution Checklists

### Phase 0: Repo Hygiene, Handoff Context & Live Cloud Brain Verification
- [x] Create canonical handoff dossier (`docs/ROADMAP_SYSTEM_OF_SYSTEMS.md`)
- [x] Update `AGENTS.md` and `GEMINI.md` to reflect actual Dec 27, 2026 architecture (12 Vercel functions, `cloud/`, QStash-only crons, 5-tool MCP Kernel)
- [x] Remove dead tracked test fixture files (`data/music/songs/test_song_123.json`, `data/music/songs/gem_alpha_789.json`, `data/music/playlists/mobile_playlist_1.json`, `data/music/playlists/test_playlist_focus.json`, 4 tracked `data/music/playlists/mix-*.json`, `data/sample_voice_reply.wav`); keep `data/subsystem_registry.json` (used by `src/services/registry.ts`)
- [x] Refresh `cloud/scripts/seed.ts` for Dec 27, 2026 active threads (IITM Jan 10, 2027 End-Term Exam Sprint, Nandan Kanan Homestay Website v1, Home Fitness vocal resonance/posture stack, `fabric-pipe` node & edge to `fabric-os`) and add unit tests in `cloud/tests/graph_ooda.test.ts`
- [x] Run `bun run cloud/scripts/seed.ts --dry-run`
- [x] Live Cloud Brain verification (`GET /health`, `seed.ts --apply`, `POST /ooda/tick?dryRun=true`) — verified live against `https://fabric-cloud-brain.palashjohricool.workers.dev` (secrets reconciled across `.env`, `cloud/.dev.vars`, Cloudflare, and Vercel Production; Vercel watchdog parity flips from `401` → `200` after next Vercel production deploy).
- [x] Verify green builds and tests: root `npm run build` & `bun test`, `cloud/` `npm run typecheck` & `bun test`

### Phase 1: Activate the Real Cloudflare Computer
- [x] Introduce `WorkspaceAdapter` wrapping `@cloudflare/computer` + optional R2 artifact spillover (`cloud/src/workspace.ts`, spills `/artifacts/` and `>64KB` when `FABRIC_ARTIFACTS` is bound)
- [x] Add `worker_loaders` Code Mode (`cloud/src/codemode.ts`, `globalOutbound: null` by default, `POST /code/exec` with graceful `501 not_configured` fallback — **Cloudflare Free Plan note:** `wrangler deploy` rejects `worker_loaders` with code `10195` *"In order to use Dynamic Workers, you must switch to a paid plan"*, so `worker_loaders` is omitted from `cloud/wrangler.jsonc` until upgraded)
- [x] Build durable HITL `ApprovalQueue` (`cloud/src/approvals.ts`) + Telegram `cp:approve:` / `cp:reject:` inline keyboards & callback bridge (`src/services/cloud-bridge.ts`, `src/bot/handlers/callbacks.ts`) + lightweight Gemini planning harness (`cloud/src/think.ts`; `@cloudflare/think@0.26.1` skipped due to incompatible peer deps `agents >= 0.38.0`, `ai ^7.0.0`, `react ^19.0.0`)
- [x] Add bi-temporal graph edges (`valid_from`, `valid_until`, `superseded_at` + idempotent migration + `supersedeEdge` + `?asOf=` traversal) and 3-Phase Nightly Dreaming consolidation (`cloud/src/dream.ts`, `/memory/dream-latest.md`, auto-triggered 03:00–05:00 IST)
- [x] Implement Hermes-style `/skills/*.md` procedural `SkillStore` & 7-day Curator loop (`cloud/src/skills.ts`, starter skills seeded, `/skills/_curator_log.md`)
- [ ] Optional: Local MacBook M3 Pro outbound WebSocket worker bridge & persistent CDP Cloud Browser (`agents/browser/ai-sdk`)

### Phase 1.5: Autonomous Digital Twin & Multi-Provider Quota-Burn Engine
- [x] SQLite-backed multi-provider LLM router (`cloud/src/llm_router.ts`: Gemini Flash, Flash-Lite, Groq, OpenRouter, Mistral) with 80/20 autonomous headroom policy, daily reset rollover, and 429/5xx cooldown failover
- [x] Persistent autonomous quest backlog & overnight runner (`cloud/src/quests.ts`: starter quests seeded idempotently, `/quests/<slug>.md` artifacts, self-critique score parsing, 45m spacing gate)
- [x] 24/7 quiet-hours quest execution + Morning Executive Twin Report (08:00–09:30 IST) with Telegram steering (`cp:quest:push:*`, `cp:quest:next:*`, `cp:quest:pause:*`)
- [x] Cloud Brain endpoints: `GET /quotas`, `GET /quests`, `POST /quests`, `POST /quests/run`, `GET /quests/artifact`, plus `questsCount`/`questRunsToday`/`quotaBurnPct` on `GET /health`

### Phase 2: Revamp the Fabric Website
- [x] Replace 4,546-line `api/dashboard.ts` monolith with clean `< 120`-line gateway delegating to `src/web/cockpit-api.ts` and `src/web/cockpit-ui.ts` (staying within Vercel Hobby 12-function cap)
- [x] Warm dark amber-wood default palette (`#120E0B`/`#1C1611`/`#D98A3C`) + mellow cream light mode toggle (`#F7F3EB`/`#B86A20`) with Space Grotesk & JetBrains Mono typography
- [x] Live Bento panels: Cortex & Daily Quota Burn, Autonomous Digital Twin Quest Board, HITL Approval Queue, Knowledge Graph & Hermes Skills, Gateway & Schedules (QStash crons + Working Memory)
- [x] Wire Mission Control SPA as a **Telegram Mini App** (`Telegram.WebApp.ready()`/`expand()`) + `/cockpit` launcher command (`src/bot/commands/cockpit.ts`)
- [x] Expose **MCP Apps (`ui://` interactive HTML resources)** on `/api/mcp` and `src/mcp/server.ts` (`ui://fabric/cockpit`, `ui://fabric/quests`, `ui://fabric/knowledge`, `mimeType: "text/html;profile=mcp-app"`) + `_meta.ui.resourceUri` hints

### Phase 3: FabricPipe (NewPipe Bi-Directional Cloud Engine) & Cloud Reels Pipeline
- [x] Plug FabricPipe cleanly in as a hot-swappable domain cartridge (`newpipe_sync` + `fabric_pipe` sensor source)
- [x] Harden `/api/music/sync` contract (schema validation, `400` on malformed JSON/mutations, optional `FABRIC_MUSIC_REQUIRE_AUTH`) and live Sonic Mind / FabricPipe panel in Mission Control SPA (`#panelSonicMind`)
- [x] Feed ambient mood / listening signals into the Cloud Brain sensor bus (`POST /sensors` with `source: "fabric_pipe"`, non-blocking `1500ms` timeout)
- [x] Swap Mistral (HTTP 402) → **Cloudflare Workers AI** (`env.AI` binding, `@cf/meta/llama-3.1-8b-instruct-fast`) & sweep deprecated `gemini-2.5-flash` defaults to `gemini-3.5-flash-lite`
- [x] Continuous cloud-only **Instagram Saved Reels Pipeline** (canonical URL normalization, Firestore dedup, serverless `skipVault`, live TTL-cached Firestore overlay in `fabric_search_knowledge`, `instagram_sync` cron job with auto-pause on expiry, Instagram Lite zero-cookie direct-share dedup)
- [x] **Active Memory Pre-Turn Retrieval** in `cloud/src/quests.ts` (injects live `PropertyGraph` nodes + `/memory/dream-latest.md` excerpt into every autonomous quest step)

### Phase 4: Fabric HQ (`fabric-hq.vercel.app`) — Auth, Domain Cutover & Playful Cozy Command Console
- [x] Domain cutover from `fabric-one-sage.vercel.app` to `fabric-hq.vercel.app` across runtime, Cloud Brain, scripts, CI, tests, and docs
- [ ] Frictionless `HttpOnly` 30-day JWT session cookie auth (`fabric_session`): Telegram 1-Tap Login, Telegram Mini App `initData` HMAC auto-auth, Operator Passphrase fallback
- [ ] Cozy "Sunday Studio" design system (Lo-Fi Vinyl Twilight dark / Sunlit Sunday Paper light, `Bricolage Grotesque` + `Plus Jakarta Sans` + `Fira Code`) + moodboard (`docs/COCKPIT_MOODBOARD.md`) + Nano Banana UI assets (`data/cockpit-assets/`)
- [ ] Full 6-workspace Command Console (Lounge, Digital Twin, Knowledge Vault, Memory & Journey, Ops & Logs, Settings & Access) + global `Cmd+K` palette
- [ ] Cloud Brain console endpoints (`/workspace/files`, `/workspace/file` GET/POST path-jailed, `/logs/recent`, `/dream/run`, `/graph/explore`)

---

## 4. System-of-Systems V1 Status: **COMPLETE** (December 27, 2026)

All core phases — **Phase 0, 1, 1.5, 2, and 3 (Server)** — are complete and cloud-native with zero local Mac dependency:
- **Live Cloud Brain URL:** `https://fabric-cloud-brain.palashjohricool.workers.dev`
- **5/5 Free LLM Providers:** `gemini_flash` (`gemini-3.5-flash-lite`), `gemini_flash_lite` (`gemini-3.1-flash-lite`), `groq` (`qwen/qwen3.8-27b`), `openrouter` (`nvidia/nemotron-3.5-lightning:free`), and `workers_ai` (`@cf/meta/llama-3.1-8b-instruct-fast`, native `env.AI` binding — zero Mistral 402).
- **Watchdog Auth Parity:** `src/auth/api-auth.ts` accepts `FABRIC_API_SECRET` alongside `CRON_SECRET` on `/api/cron?job=dispatch`.
- **Automated Post-Deploy Verification (8/8 Live Checks):** `scripts/verify_deploy.ts` (`npm run verify:live`) verifies Health, Mission Control SPA, FabricPipe Sync, Cockpit JSON, Cloud Brain Health & Quotas, OODA + Watchdog Parity, Quest Dry-Run, and MCP Apps (`ui://fabric/*`).
- **Entitlements / Dependency Notes:**
  - `worker_loaders`: Cloudflare API returned code `10195` (requires Workers Paid plan); `cloud/src/codemode.ts` remains wired and returns `501 not_configured` cleanly.
  - `@cloudflare/think@0.26.1`: Requires `agents >= 0.38.0`, `ai ^7.0.0`, `react ^19.0.0`; replaced by zero-bloat Gemini planning harness in `cloud/src/think.ts`.

### Backlog / V2 Optional
- [ ] **FabricPipe Android APK CI/CD:** Signed automated APK builds in `fabric-newpipe`
- [ ] **Local Mac M3 Pro Bridge:** Optional workstation telemetry & local GPU inference companion daemon
