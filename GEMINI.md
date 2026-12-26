# Fabric OS — Gemini Workspace & MCP Configuration

This file provides context and MCP server configuration for Google Gemini CLI, Gemini Code Assist, and Gemini agent extensions.

## 🌟 Overview
**Fabric OS** is an Aristotelian human-agent symbiotic operating system built with Bun, TypeScript, and Firestore. It optimizes personal bio-vitality (FOCI BLE respiration), ambient context, and multi-domain intelligence across the **4F Vector**:
- **Focus ($F_{\text{focus}}$)**: Deep work sprints vs. cognitive fragmentation
- **Facts ($F_{\text{facts}}$)**: Grounded first-principles vs. intellectual gluttony
- **Funds ($F_{\text{funds}}$)**: Biological energy & asymmetric leverage vs. burnout
- **Feedback ($F_{\text{feedback}}$)**: Socratic calibration vs. neurotic isolation

## 🔌 Model Context Protocol (MCP) Server
Fabric OS includes an official Model Context Protocol server exposing the Knowledge Graph, 4F Telemetry, Council Deliberation, and Google Calendar / Notion sync.

### Remote MCP Server (Gemini Web App / Cloud)
Fabric OS exposes a production HTTPS Streamable HTTP & SSE MCP server ready to connect directly in the Google Gemini web application (Connected Apps / Custom MCP Server):

- **MCP Server URL**: `https://fabric-one-sage.vercel.app/mcp`
- **OAuth Client ID**: `fabric-gemini`
- **OAuth Client Secret**: `fabric_mcp_sec_99a8b7c6`
- **Direct Auth URL (Without OAuth)**: `https://fabric-one-sage.vercel.app/mcp?key=fabric_mcp_sec_99a8b7c6`

### Local MCP Server (Gemini CLI / Stdio)
To connect Gemini CLI or any MCP-compatible client to Fabric OS, add the following to your MCP settings (e.g. `~/.gemini/mcp.json` or `.gemini/settings.json`):

```json
{
  "mcpServers": {
    "fabric": {
      "command": "bun",
      "args": ["run", "/Users/holyscript/Desktop/projects/fabric/src/mcp/server.ts"],
      "env": {
        "TELEGRAM_BOT_TOKEN": "${TELEGRAM_BOT_TOKEN}",
        "GEMINI_API_KEY": "${GEMINI_API_KEY}",
        "FIREBASE_PROJECT_ID": "${FIREBASE_PROJECT_ID}",
        "NOTION_API_KEY": "${NOTION_API_KEY}",
        "NOTION_DATABASE_ID": "${NOTION_DATABASE_ID}"
      }
    }
  }
}
```

### Active Fabric MCP Tools (5 Kernel Tools)
- `fabric_search_knowledge(query, limit?, category?)`: Read-only search across 3,840+ curated Knowledge items and 97-node Graph Constellation.
- `fabric_memory_read(domain?, query?, type?, limit?)`: Read active state, atomic facts, plans, commitments, and research briefs from Firestore RAM storage.
- `fabric_memory_write(domain, key, title, content, type, sync_to_notion?, source_urls?)`: Save or update an atomic memory record. Upserts by `(domain, key)`: automatically supersedes older versions to prevent memory rot, and optionally syncs deep research briefs or finalized plans to the Notion Human Vault.
- `fabric_cron_read(id?, key?, query?, enabled?, job_type?, schedule_type?, include_history?, limit?)`: Read-only lookup of scheduled Fabric OS cron jobs, intervals, and on-demand reminders (including recent execution history).
- `fabric_cron_write(action?, id?, key?, title?, message?, schedule?, interval?, run_at?, duration?, timezone?, active_window?, quiet_hours?, expires_at?, job_type?, channel?, context_sources?, condition?, webhook_url?, enabled?)`: Create, update, snooze, pause, resume, delete, or trigger recurring crons, windowed intervals, context-aware AI prompts, webhooks, and one-shot Telegram/SMS reminders (backed by Upstash QStash exact-second wakeups).

*(Note: Other specialist tools such as `fabric_get_telemetry`, `fabric_convene_council`, and `fabric_calendar_*` are currently quarantined under testing).*

## ⏱️ Cron Scheduling Policy (Upstash QStash Only — No Vercel Crons)
All scheduled Fabric OS jobs, reminders, and Co-Pilot prompts MUST run exclusively via Upstash QStash (`src/services/crons/qstash.ts` -> `/api/cron?job=dispatch`), with optional Cloudflare Durable Object OODA/watchdog support. Do NOT add `"crons"` to `vercel.json` and do NOT schedule `morning_briefing` or `weekly_sentinel` via Vercel.

## 🗺️ Dual-Brain Architecture & Active Roadmap (Dec 27, 2026)
- **Canonical Roadmap:** [docs/ROADMAP_SYSTEM_OF_SYSTEMS.md](docs/ROADMAP_SYSTEM_OF_SYSTEMS.md) (Phase 0 complete → next: Phase 1)
- **Cloudflare Cloud Brain (`cloud/` — `fabric-cloud-brain`):** Always-on Cortex & Agent Runtime (`@cloudflare/computer` Workspace, embedded SQLite `PropertyGraph`, 15m OODA alarm, Google Calendar `.ics` polling, Telegram HTML cards, passive cron watchdog).
- **Vercel / Firestore (root):** Gateway, Ledger & 5-Tool MCP Hub (**12/12 Vercel Hobby serverless functions** — do NOT add new `api/*.ts` files; use `vercel.json` rewrites to existing handlers).
- **Seed Script:** `bun run cloud/scripts/seed.ts --dry-run` (use `--apply` with `FABRIC_CLOUD_BRAIN_URL` and `FABRIC_API_SECRET` set).

## 💎 Using with Gemini Gems (Gemini Advanced / Pro)
- **Instructions**: Refer to `data/gemini/fabric_gem_instructions.md`
- **Knowledge Upload**: Upload `data/gemini/fabric_knowledge_gemini_brief.md` directly into your Gem
- **Manifest**: See `data/gemini/gemini_gem_fabric_os.json`

