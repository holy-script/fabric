/**
 * Fabric OS Cloud Brain — Idempotent Graph & Constitution Seed Script
 *
 * Usage:
 *   bun run cloud/scripts/seed.ts --dry-run   (default)
 *   bun run cloud/scripts/seed.ts --apply
 */

export const FABRIC_CONSTITUTION_V1 = `# Fabric OS Behavioral Constitution v1

- Zero fixed buckets: model active threads via freeform tags and behavioral edges.
- Protect quiet hours (23:00-08:00 IST), busy windows, and >= 90m interjection cooldowns.
- Under prolonged silence (>= 24h), cut nudge frequency (>= 360m cooldown) and surface 1 nourishing atom with zero guilt.
- Favor 3-second State Probes and concrete 5-minute next atoms over lectures or dashboards.
- Suppress nudges automatically when a live calendar event is in progress.
- Never fabricate sensor readings: skip offline devices silently instead of mentioning missing logs.
`;

export interface SeedNodeSpec {
  id: string;
  title: string;
  state: "active" | "incubating" | "archived";
  level: number;
  evolution_status: "experiment" | "proven" | "core";
  what_works: string;
  failure_mode: string;
  next_atom: string;
  tags: string[];
  refs: string[];
}

export interface SeedEdgeSpec {
  source_id: string;
  target_id: string;
  relation: string;
  weight: number;
}

export const SEED_NODES: SeedNodeSpec[] = [
  {
    id: "iitm-cn",
    title: "IITM Computer Networks",
    state: "active",
    level: 2,
    evolution_status: "proven",
    what_works: "Phase 2 deep walkthrough + PYQ pattern synthesis and packet-trace diagrams",
    failure_mode: "Passive RFC reading without sketching state machines",
    next_atom: "Jan 10, 2027 End-Term Exam Sprint: solve 1 subnetting or TCP congestion PYQ",
    tags: ["iitm", "systems", "deepwork", "endterm"],
    refs: ["data/iitm_prep/computer_networks_quiz1_master.md"],
  },
  {
    id: "iitm-csd",
    title: "IITM Computer Systems Design",
    state: "active",
    level: 2,
    evolution_status: "proven",
    what_works: "Phase 2 deep walkthrough + PYQ pattern synthesis, pipeline timing diagrams, and cache hit/miss math",
    failure_mode: "Skipping boundary cases on hazards and virtual memory",
    next_atom: "Jan 10, 2027 End-Term Exam Sprint: trace 1 cache mapping problem on paper",
    tags: ["iitm", "systems", "architecture", "endterm"],
    refs: ["data/iitm_prep/computer_systems_design_quiz1_master.md"],
  },
  {
    id: "iitm-bdbn",
    title: "IITM Big Data & Biological Networks",
    state: "active",
    level: 2,
    evolution_status: "proven",
    what_works: "Phase 2 deep walkthrough + PYQ pattern synthesis and graph centrality worked examples",
    failure_mode: "Memorizing formulas without checking degree distributions",
    next_atom: "Jan 10, 2027 End-Term Exam Sprint: compute 1 small network motif or centrality step",
    tags: ["iitm", "graphs", "data", "endterm"],
    refs: ["data/iitm_prep/big_data_biological_networks_quiz1_master.md"],
  },
  {
    id: "nandan-kanan-homestay",
    title: "Nandan Kanan Homestay Website (v1)",
    state: "active",
    level: 2,
    evolution_status: "experiment",
    what_works: "Focused shipping batches on responsive promotional site sections",
    failure_mode: "Polishing minor CSS details instead of sharing for review",
    next_atom: "Polish responsive promotional site draft for Niraj Dangwal review",
    tags: ["business", "web", "ship"],
    refs: [],
  },
  {
    id: "jlpt-n3",
    title: "JLPT N3 Japanese",
    state: "active",
    level: 2,
    evolution_status: "proven",
    what_works: "Pre-lunch walk stacked with listening and 10 flashcards",
    failure_mode: "Long grammar cramming blocks that cause burnout",
    next_atom: "Do 5 mins of listening shadowing or Anki",
    tags: ["language", "habit", "walk"],
    refs: [],
  },
  {
    id: "home-fitness",
    title: "Home Fitness & Mobility",
    state: "active",
    level: 2,
    evolution_status: "proven",
    what_works: "Morning mobility + vocal resonance/posture stack and short breath resets",
    failure_mode: "All-or-nothing 60m workouts skipped when busy",
    next_atom: "Do 10 thoracic extensions with vocal resonance/posture reset",
    tags: ["bio", "vitality", "mobility"],
    refs: [],
  },
  {
    id: "studio-kitchen",
    title: "Studio Kitchen",
    state: "incubating",
    level: 1,
    evolution_status: "experiment",
    what_works: "One repeatable high-protein prep template",
    failure_mode: "Over-engineering recipes on high-cognitive days",
    next_atom: "Prep 1 simple whole-food snack or spice mix",
    tags: ["bio", "craft", "rest"],
    refs: [],
  },
  {
    id: "electric-guitar",
    title: "Electric Guitar",
    state: "incubating",
    level: 1,
    evolution_status: "experiment",
    what_works: "10-minute noodle or single riff loop at dusk",
    failure_mode: "Treating practice like a rigid exam syllabus",
    next_atom: "Plug in for 5 mins and play 1 favorite riff",
    tags: ["music", "craft", "play"],
    refs: [],
  },
  {
    id: "fabric-os",
    title: "Fabric OS Meta-System",
    state: "active",
    level: 3,
    evolution_status: "core",
    what_works: "TDD loops, Upstash QStash crons, and zero-guilt OODA",
    failure_mode: "Over-tuning dashboards instead of closing feedback loops",
    next_atom: "Verify 1 live signal or prune 1 noisy cron",
    tags: ["systems", "ai", "deepwork"],
    refs: ["AGENTS.md"],
  },
  {
    id: "fabric-pipe",
    title: "FabricPipe & Sonic Mind",
    state: "incubating",
    level: 1,
    evolution_status: "experiment",
    what_works: "Lightweight local-first sync contracts paired with personal song context notes",
    failure_mode: "Over-customizing Android UI before locking the sync contract",
    next_atom: "Audit NewPipe sync contract & Android CI workflow",
    tags: ["music", "android", "systems"],
    refs: ["docs/ROADMAP_SYSTEM_OF_SYSTEMS.md"],
  },
];

export const SEED_EDGES: SeedEdgeSpec[] = [
  { source_id: "iitm-cn", target_id: "iitm-csd", relation: "reinforces", weight: 0.9 },
  { source_id: "iitm-bdbn", target_id: "fabric-os", relation: "informs", weight: 0.85 },
  { source_id: "home-fitness", target_id: "jlpt-n3", relation: "stacks_with", weight: 0.8 },
  { source_id: "home-fitness", target_id: "studio-kitchen", relation: "fuels", weight: 0.8 },
  { source_id: "electric-guitar", target_id: "home-fitness", relation: "balances", weight: 0.7 },
  { source_id: "nandan-kanan-homestay", target_id: "fabric-os", relation: "grounds", weight: 0.75 },
  { source_id: "fabric-pipe", target_id: "fabric-os", relation: "extends", weight: 0.85 },
];

export function buildSeedPayload() {
  return {
    constitution: FABRIC_CONSTITUTION_V1,
    nodes: SEED_NODES.map((n) => ({
      ...n,
      recordHumanSignal: false,
    })),
    edges: SEED_EDGES.map((e) => ({ ...e })),
  };
}

async function runCli() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const payload = buildSeedPayload();

  if (!apply) {
    console.log(
      JSON.stringify(
        {
          mode: "dry-run",
          constitutionBytes: payload.constitution.length,
          nodes: payload.nodes.length,
          edges: payload.edges.length,
          nodeIds: payload.nodes.map((n) => n.id),
        },
        null,
        2
      )
    );
    return;
  }

  const baseUrl = (process.env.FABRIC_CLOUD_BRAIN_URL || "").trim().replace(/\/+$/, "");
  const secret = (process.env.FABRIC_API_SECRET || "").trim();
  if (!baseUrl || !secret) {
    throw new Error("FABRIC_CLOUD_BRAIN_URL and FABRIC_API_SECRET are required for --apply");
  }

  const headers = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${secret}`,
  };

  // 1. Sync /constitution.md
  const constResp = await fetch(`${baseUrl}/workspace/file`, {
    method: "PUT",
    headers,
    body: JSON.stringify({
      path: "/constitution.md",
      content: payload.constitution,
    }),
  });
  if (!constResp.ok) {
    throw new Error(`Constitution sync failed: HTTP ${constResp.status}`);
  }

  // 2. Idempotently upsert all nodes (recordHumanSignal: false)
  for (const node of payload.nodes) {
    const resp = await fetch(`${baseUrl}/graph/node`, {
      method: "POST",
      headers,
      body: JSON.stringify(node),
    });
    if (!resp.ok) {
      throw new Error(`Node upsert failed for ${node.id}: HTTP ${resp.status}`);
    }
  }

  // 3. Idempotently link all edges
  for (const edge of payload.edges) {
    const resp = await fetch(`${baseUrl}/graph/edge`, {
      method: "POST",
      headers,
      body: JSON.stringify(edge),
    });
    if (!resp.ok) {
      throw new Error(`Edge upsert failed (${edge.source_id}->${edge.target_id}): HTTP ${resp.status}`);
    }
  }

  // 4. Record 1 baseline human signal
  const sigResp = await fetch(`${baseUrl}/signal`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      kind: "human_signal",
      detail: "stage2b_seed_baseline",
    }),
  });
  if (!sigResp.ok) {
    throw new Error(`Baseline signal failed: HTTP ${sigResp.status}`);
  }

  console.log(
    JSON.stringify(
      {
        mode: "apply",
        ok: true,
        constitutionSynced: true,
        nodesUpserted: payload.nodes.length,
        edgesLinked: payload.edges.length,
        baselineSignalRecorded: true,
      },
      null,
      2
    )
  );
}

if (import.meta.main) {
  runCli().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
