# Fabric OS — System of Systems Roadmap & Research Handoff

> **Quick Resume Header (For New Chats & Agents)**
> - **Date:** December 27, 2026
> - **Repository:** `/Users/holyscript/Desktop/projects/fabric` (branch `main`)
> - **Active Phase:** `Phase 0` (complete) → Next: `Phase 1` (Activate the Real Cloudflare Computer)
> - **Phase Tracker:** `[x] Phase 0` · `[ ] Phase 1` · `[ ] Phase 2` · `[ ] Phase 3`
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
- [ ] Live Cloud Brain verification (`GET /health`, `seed.ts --apply`, `POST /ooda/tick?dryRun=true`) — **pending local secrets**: `FABRIC_CLOUD_BRAIN_URL` and `FABRIC_API_SECRET` are not set in `.env`, `.env.local`, `cloud/.dev.vars`, or shell environment. Run manually once exported:
  ```bash
  export FABRIC_CLOUD_BRAIN_URL="https://<your-worker>.workers.dev"
  export FABRIC_API_SECRET="<your-secret>"
  curl -sf "${FABRIC_CLOUD_BRAIN_URL}/health"
  bun run cloud/scripts/seed.ts --apply
  curl -sf -X POST -H "Authorization: Bearer ${FABRIC_API_SECRET}" \
    "${FABRIC_CLOUD_BRAIN_URL}/ooda/tick?dryRun=true"
  ```
- [x] Verify green builds and tests: root `npm run build` & `bun test`, `cloud/` `npm run typecheck` & `bun test`

### Phase 1: Activate the Real Cloudflare Computer
- [ ] Introduce `WorkspaceAdapter` wrapping `@cloudflare/computer` + R2 artifact spillover
- [ ] Enable `worker_loaders` Code Mode + `@cloudflare/think` with Telegram HITL approvals (`approveExecution` / `rejectExecution`)
- [ ] Add bi-temporal graph edges (`valid_from`, `valid_until`, `superseded_at`) + 3-Phase Dreaming consolidation
- [ ] Implement Hermes-style `/skills/*.md` procedural skill compiler & 7-day Curator loop
- [ ] Optional: Local MacBook M3 Pro outbound WebSocket worker bridge & persistent CDP Cloud Browser (`agents/browser/ai-sdk`)

### Phase 2: Revamp the Fabric Website
- [ ] Replace 4,546-line `api/dashboard.ts` monolith with clean static-asset SPA + compact JSON aggregator (staying within Vercel Hobby 12-function cap)
- [ ] Warm dark amber-wood / mellow cream palette with Space Grotesk typography
- [ ] Live panels: Cloud Brain status, QStash crons, Working Memory, Study Decks, Sonic Mind
- [ ] Wire Web Cockpit as a **Telegram Mini App** WebApp button
- [ ] Explore **MCP Apps (`ui://` resources via `@modelcontextprotocol/ext-apps`)**

### Phase 3: FabricPipe (NewPipe Bi-Directional Cloud Engine)
- [ ] Plug FabricPipe cleanly in as a hot-swappable domain cartridge
- [ ] Set up Android CI/CD signed APK builds
- [ ] Harden `/api/music/sync` contract and Sonic Mind UI panel
- [ ] Feed ambient mood / listening signals into the Cloud Brain sensor bus

---

## 4. Phase 0 Verification Snapshot
- **Date:** December 27, 2026
- **Root Test Suite:** `455 pass, 0 fail` across `40` files (`5,567 expect() calls`), `npm run build` (`tsc`) passed
- **Cloud Test Suite:** `16 pass, 0 fail` across `2` files (`155 expect() calls`), `npm run typecheck` (`tsc --noEmit`) passed
- **Seed Dry-Run:** `mode: "dry-run"`, `constitutionBytes: 603`, `nodes: 10`, `edges: 7` (includes `fabric-pipe` → `fabric-os`)
- **Live Cloud Brain Probe:** Skipped — `FABRIC_CLOUD_BRAIN_URL` and `FABRIC_API_SECRET` absent in local environment (`.env`, `.env.local`, `cloud/.dev.vars`, and shell env). See Phase 0 manual command above.
