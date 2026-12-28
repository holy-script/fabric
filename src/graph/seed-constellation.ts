/**
 * Fabric OS — 25-Node Exploratory Skill Tree Constellation
 *
 * Mirrored in `cloud/scripts/seed.ts` (parity asserted by `tests/skill_tree.test.ts`).
 * Organized around the `fabric-os` core trunk into 4 directional branches:
 * - systems:  Systems & Build
 * - academy:  Academy & Mind
 * - vitality: Vitality & Rituals
 * - craft:    Craft, Play & Wonder
 */

export type SkillTreeBranchId = "core" | "systems" | "academy" | "vitality" | "craft";

export interface SkillTreeBranch {
  id: Exclude<SkillTreeBranchId, "core">;
  label: string;
  shortLabel: string;
  description: string;
  azimuthDeg: number;
  elevationDeg: number;
  colorDark: string;
  colorLight: string;
}

export interface SeedNodeSpec {
  id: string;
  title: string;
  branch: SkillTreeBranchId;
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

export const SKILL_TREE_BRANCHES: SkillTreeBranch[] = [
  {
    id: "systems",
    label: "Systems & Build",
    shortLabel: "Systems",
    description: "Agentic AI engineering, shipping craft, web systems, and disciplined leverage.",
    azimuthDeg: 35,
    elevationDeg: 18,
    colorDark: "#EBC86E",
    colorLight: "#704B08",
  },
  {
    id: "academy",
    label: "Academy & Mind",
    shortLabel: "Academy",
    description: "IITM BS computer science, Japanese JLPT N3, philosophy, and deep reading.",
    azimuthDeg: 125,
    elevationDeg: 22,
    colorDark: "#7ED4CA",
    colorLight: "#154E56",
  },
  {
    id: "vitality",
    label: "Vitality & Rituals",
    shortLabel: "Vitality",
    description: "Mobility, kitchen craft, reflex training, voice, and daily grooming rituals.",
    azimuthDeg: 220,
    elevationDeg: -16,
    colorDark: "#5CE0B2",
    colorLight: "#125841",
  },
  {
    id: "craft",
    label: "Craft, Play & Wonder",
    shortLabel: "Craft",
    description: "Music, tactile mechanics, indie game shaders, open roads, and night skies.",
    azimuthDeg: 310,
    elevationDeg: -12,
    colorDark: "#EE8472",
    colorLight: "#942A21",
  },
];

export const SKILL_TREE_SEED_NODES: SeedNodeSpec[] = [
  // Core Trunk (1)
  {
    id: "fabric-os",
    title: "Fabric OS Meta-System",
    branch: "core",
    state: "active",
    level: 3,
    evolution_status: "core",
    what_works: "TDD loops, Upstash QStash crons, and zero-guilt OODA telemetry",
    failure_mode: "Over-tuning dashboards instead of closing real feedback loops",
    next_atom: "Verify 1 live signal or prune 1 noisy cron",
    tags: ["systems", "ai", "deepwork", "core"],
    refs: ["AGENTS.md"],
  },

  // Branch 1 — Systems & Build (6)
  {
    id: "qagent-ai-engineering",
    title: "Agentic AI & Browser QA",
    branch: "systems",
    state: "active",
    level: 3,
    evolution_status: "proven",
    what_works: "Tight spec-to-test loops with headless Playwright verification",
    failure_mode: "Skipping edge-case visual checks after rapid refactors",
    next_atom: "Write 1 deterministic browser assertion for a core flow",
    tags: ["ai", "qa", "playwright", "systems"],
    refs: ["scripts/visual-audit.ts"],
  },
  {
    id: "portfolio-craft",
    title: "Creative Web & Design Craft",
    branch: "systems",
    state: "active",
    level: 2,
    evolution_status: "proven",
    what_works: "Restrained palettes, strong serif display type, and scroll-linked depth",
    failure_mode: "Adding noisy motion that distracts from reading clarity",
    next_atom: "Refine 1 typographic hierarchy or responsive spacing detail",
    tags: ["design", "web", "typography", "craft"],
    refs: ["src/web/ui-styles.ts"],
  },
  {
    id: "nandan-kanan-homestay",
    title: "Nandan Kanan Homestay Website (v1)",
    branch: "systems",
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
    id: "fabric-pipe",
    title: "FabricPipe & Sonic Mind",
    branch: "systems",
    state: "incubating",
    level: 1,
    evolution_status: "experiment",
    what_works: "Lightweight local-first sync contracts paired with personal song context notes",
    failure_mode: "Over-customizing Android UI before locking the sync contract",
    next_atom: "Audit NewPipe sync contract & Android CI workflow",
    tags: ["music", "android", "systems"],
    refs: ["docs/ROADMAP_SYSTEM_OF_SYSTEMS.md"],
  },
  {
    id: "build-in-public",
    title: "Tech Content & Build-in-Public",
    branch: "systems",
    state: "incubating",
    level: 1,
    evolution_status: "experiment",
    what_works: "Short visual before/after clips distilled directly from shipped work",
    failure_mode: "Drafting long threads instead of capturing 1 real artifact",
    next_atom: "Record a 30s walkthrough of the 3D Skill Tree",
    tags: ["content", "leverage", "ship"],
    refs: [],
  },
  {
    id: "smart-investing",
    title: "Gold BeES & Disciplined Investing",
    branch: "systems",
    state: "active",
    level: 2,
    evolution_status: "proven",
    what_works: "Automated monthly allocation into Gold BeES and index anchors",
    failure_mode: "Checking short-term charts instead of trusting the horizon",
    next_atom: "Review monthly savings allocation ratio in 5 mins",
    tags: ["funds", "finance", "discipline"],
    refs: [],
  },

  // Branch 2 — Academy & Mind (5)
  {
    id: "iitm-cn",
    title: "IITM Computer Networks",
    branch: "academy",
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
    branch: "academy",
    state: "active",
    level: 2,
    evolution_status: "proven",
    what_works: "Phase 2 deep walkthrough + PYQ pattern synthesis, pipeline timing diagrams, and cache math",
    failure_mode: "Skipping boundary cases on hazards and virtual memory",
    next_atom: "Jan 10, 2027 End-Term Exam Sprint: trace 1 cache mapping problem on paper",
    tags: ["iitm", "systems", "architecture", "endterm"],
    refs: ["data/iitm_prep/computer_systems_design_quiz1_master.md"],
  },
  {
    id: "iitm-bdbn",
    title: "IITM Big Data & Biological Networks",
    branch: "academy",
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
    id: "jlpt-n3",
    title: "JLPT N3 Japanese",
    branch: "academy",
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
    id: "philosophy-reading",
    title: "Philosophy & Poetry Reading",
    branch: "academy",
    state: "incubating",
    level: 1,
    evolution_status: "experiment",
    what_works: "2 quiet pages before sleep with 1 underlined reflection",
    failure_mode: "Hoarding book summaries without sitting with a single idea",
    next_atom: "Read 1 poem or Aristotelian passage tonight",
    tags: ["reading", "philosophy", "calm"],
    refs: [],
  },

  // Branch 3 — Vitality & Rituals (8)
  {
    id: "home-fitness",
    title: "Home Fitness & Mobility",
    branch: "vitality",
    state: "active",
    level: 2,
    evolution_status: "proven",
    what_works: "Morning mobility + vocal resonance/posture stack and short breath resets",
    failure_mode: "All-or-nothing 60m workouts skipped when busy",
    next_atom: "Do 10 thoracic extensions with posture reset",
    tags: ["bio", "vitality", "mobility"],
    refs: [],
  },
  {
    id: "studio-kitchen",
    title: "Studio Kitchen & Meal Prep",
    branch: "vitality",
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
    id: "kickboxing-drills",
    title: "Kickboxing & Reflex Drills",
    branch: "vitality",
    state: "incubating",
    level: 1,
    evolution_status: "experiment",
    what_works: "Short 3-minute shadowboxing rounds focused on footwork and exhale",
    failure_mode: "Chasing power before relaxing shoulders and rhythm",
    next_atom: "Run 1 crisp 2-minute jab-cross-slip round",
    tags: ["bio", "reflex", "energy"],
    refs: [],
  },
  {
    id: "dance-movement",
    title: "Beginner Dance & Footwork",
    branch: "vitality",
    state: "incubating",
    level: 1,
    evolution_status: "experiment",
    what_works: "One slow 8-count groove looped to a favorite track",
    failure_mode: "Self-consciousness turning joyful rhythm into stiff reps",
    next_atom: "Practice 1 relaxed two-step groove for 1 song",
    tags: ["movement", "play", "rhythm"],
    refs: [],
  },
  {
    id: "vocal-resonance",
    title: "Diaphragmatic Vocal Resonance",
    branch: "vitality",
    state: "active",
    level: 2,
    evolution_status: "experiment",
    what_works: "Low diaphragmatic hum + relaxed jaw before spoken briefings",
    failure_mode: "Speaking fast from the throat during tired evenings",
    next_atom: "Do 60s of gentle lip trills and resonant humming",
    tags: ["voice", "breath", "presence"],
    refs: [],
  },
  {
    id: "skincare-routine",
    title: "Skincare & Barrier Care",
    branch: "vitality",
    state: "active",
    level: 2,
    evolution_status: "proven",
    what_works: "Simple cleanser, moisturizer, and morning sunscreen consistency",
    failure_mode: "Stacking too many actives at once and irritating the barrier",
    next_atom: "Complete evening cleanse and barrier moisturizer",
    tags: ["ritual", "vitality", "care"],
    refs: [],
  },
  {
    id: "haircare-routine",
    title: "Haircare & Scalp Health",
    branch: "vitality",
    state: "active",
    level: 2,
    evolution_status: "proven",
    what_works: "Gentle scalp massage and consistent wash cadence",
    failure_mode: "Skipping scalp care during late-night sprint weeks",
    next_atom: "2-minute scalp massage before tonight's wind-down",
    tags: ["ritual", "vitality", "care"],
    refs: [],
  },
  {
    id: "oral-care-dental",
    title: "Oral Hygiene & Water Flossing",
    branch: "vitality",
    state: "active",
    level: 2,
    evolution_status: "proven",
    what_works: "Evening water flossing stacked immediately after brushing",
    failure_mode: "Skipping floss on late nights when exhausted",
    next_atom: "Water floss right after dinner cleanup",
    tags: ["ritual", "health", "habit"],
    refs: [],
  },

  // Branch 4 — Craft, Play & Wonder (5)
  {
    id: "electric-guitar",
    title: "Electric Guitar",
    branch: "craft",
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
    id: "lock-picking",
    title: "Lock Picking & Tactile Mechanics",
    branch: "craft",
    state: "incubating",
    level: 1,
    evolution_status: "experiment",
    what_works: "Patient tension control with eyes closed feeling each pin bind",
    failure_mode: "Forcing the tension wrench and losing subtle tactile feedback",
    next_atom: "Spend 5 mins single-pin picking a practice padlock",
    tags: ["tactile", "craft", "curiosity"],
    refs: [],
  },
  {
    id: "indie-game-dev",
    title: "Indie Game Dev & 2.5D Shaders",
    branch: "craft",
    state: "incubating",
    level: 1,
    evolution_status: "experiment",
    what_works: "Tiny playable shader/physics sketches over sprawling lore docs",
    failure_mode: "Over-scoping world building before a 10-second loop feels fun",
    next_atom: "Sketch 1 2.5D parallax or rim-light shader experiment",
    tags: ["gamedev", "shaders", "creative"],
    refs: [],
  },
  {
    id: "motorcycling-maintenance",
    title: "Motorcycles & Route Exploration",
    branch: "craft",
    state: "active",
    level: 2,
    evolution_status: "proven",
    what_works: "Pre-ride chain/tire check paired with unhurried dawn loop rides",
    failure_mode: "Delaying small preventative maintenance checks",
    next_atom: "Check tire pressure and map 1 scenic weekend turn",
    tags: ["moto", "exploration", "craft"],
    refs: [],
  },
  {
    id: "stargazing-astronomy",
    title: "Meteor Showers & Stargazing",
    branch: "craft",
    state: "incubating",
    level: 1,
    evolution_status: "experiment",
    what_works: "Stepping outside with dark-adapted eyes for 10 quiet minutes",
    failure_mode: "Checking phone brightness and resetting night vision",
    next_atom: "Check tonight's clear-sky window and moon phase",
    tags: ["astronomy", "wonder", "calm"],
    refs: [],
  },
];

export const SKILL_TREE_SEED_EDGES: SeedEdgeSpec[] = [
  // Core trunk links
  { source_id: "qagent-ai-engineering", target_id: "fabric-os", relation: "branches_from", weight: 0.95 },
  { source_id: "portfolio-craft", target_id: "fabric-os", relation: "branches_from", weight: 0.85 },
  { source_id: "nandan-kanan-homestay", target_id: "fabric-os", relation: "grounds", weight: 0.78 },
  { source_id: "fabric-pipe", target_id: "fabric-os", relation: "extends", weight: 0.85 },
  { source_id: "iitm-bdbn", target_id: "fabric-os", relation: "informs", weight: 0.85 },
  { source_id: "smart-investing", target_id: "fabric-os", relation: "grounds", weight: 0.8 },
  { source_id: "home-fitness", target_id: "fabric-os", relation: "fuels", weight: 0.9 },
  { source_id: "philosophy-reading", target_id: "fabric-os", relation: "inspires", weight: 0.78 },

  // Systems & Build cluster
  { source_id: "qagent-ai-engineering", target_id: "build-in-public", relation: "unlocks", weight: 0.82 },
  { source_id: "portfolio-craft", target_id: "nandan-kanan-homestay", relation: "unlocks", weight: 0.9 },
  { source_id: "portfolio-craft", target_id: "build-in-public", relation: "reinforces", weight: 0.8 },
  { source_id: "portfolio-craft", target_id: "indie-game-dev", relation: "inspires", weight: 0.75 },
  { source_id: "smart-investing", target_id: "nandan-kanan-homestay", relation: "balances", weight: 0.72 },

  // Academy & Mind cluster
  { source_id: "iitm-cn", target_id: "iitm-csd", relation: "reinforces", weight: 0.92 },
  { source_id: "iitm-csd", target_id: "iitm-bdbn", relation: "reinforces", weight: 0.84 },
  { source_id: "iitm-cn", target_id: "qagent-ai-engineering", relation: "informs", weight: 0.74 },
  { source_id: "jlpt-n3", target_id: "philosophy-reading", relation: "extends", weight: 0.72 },
  { source_id: "home-fitness", target_id: "jlpt-n3", relation: "stacks_with", weight: 0.82 },

  // Vitality & Rituals cluster
  { source_id: "home-fitness", target_id: "studio-kitchen", relation: "fuels", weight: 0.84 },
  { source_id: "home-fitness", target_id: "kickboxing-drills", relation: "unlocks", weight: 0.8 },
  { source_id: "kickboxing-drills", target_id: "dance-movement", relation: "stacks_with", weight: 0.74 },
  { source_id: "home-fitness", target_id: "vocal-resonance", relation: "stacks_with", weight: 0.82 },
  { source_id: "skincare-routine", target_id: "haircare-routine", relation: "stacks_with", weight: 0.8 },
  { source_id: "skincare-routine", target_id: "oral-care-dental", relation: "stacks_with", weight: 0.78 },
  { source_id: "oral-care-dental", target_id: "home-fitness", relation: "reinforces", weight: 0.7 },

  // Craft, Play & Wonder cluster
  { source_id: "electric-guitar", target_id: "home-fitness", relation: "balances", weight: 0.72 },
  { source_id: "electric-guitar", target_id: "fabric-pipe", relation: "inspires", weight: 0.78 },
  { source_id: "lock-picking", target_id: "qagent-ai-engineering", relation: "balances", weight: 0.68 },
  { source_id: "motorcycling-maintenance", target_id: "stargazing-astronomy", relation: "unlocks", weight: 0.8 },
  { source_id: "stargazing-astronomy", target_id: "philosophy-reading", relation: "inspires", weight: 0.82 },
];
