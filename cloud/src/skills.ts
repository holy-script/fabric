import type { WorkspaceAdapter } from "./workspace.js";

export type SkillStatus = "experiment" | "proven" | "archived";

export interface SkillFrontmatter {
  slug: string;
  title: string;
  status: SkillStatus;
  triggers: string[];
  uses: number;
  last_used_at: string | null;
  updated_at: string;
}

export interface SkillDocument extends SkillFrontmatter {
  path: string;
  body: string;
  raw: string;
}

export interface UpsertSkillInput {
  slug: string;
  title: string;
  body: string;
  status?: SkillStatus;
  triggers?: string[];
  uses?: number;
  last_used_at?: string | null;
  now?: Date;
}

export interface CuratorReport {
  dryRun: boolean;
  ranAt: string;
  totalSkills: number;
  promoted: Array<{ slug: string; uses: number }>;
  archived: Array<{ slug: string; ageDays: number }>;
  logPath: string;
  logWritten: boolean;
  logMarkdown: string;
}

export const SKILLS_DIR = "/skills";
export const CURATOR_LOG_PATH = "/skills/_curator_log.md";

const STARTER_SKILLS: Array<Omit<UpsertSkillInput, "now">> = [
  {
    slug: "iitm-pyq-drill",
    title: "IITM Past-Year Question Active Recall Drill",
    status: "experiment",
    triggers: ["iitm", "pyq", "exam", "quiz", "revision"],
    uses: 0,
    body: [
      `## Procedure`,
      `1. Pick 1 weak topic from Computer Networks, Computer Systems Design, or BDBN.`,
      `2. Attempt 3 PYQs closed-book with a 12-minute timer.`,
      `3. Record each failure mode in the corresponding graph node.`,
      `4. Write a 2-line minimal intuition cue before moving on.`,
    ].join("\n"),
  },
  {
    slug: "transition-bridge",
    title: "5-Minute Context Transition Bridge",
    status: "experiment",
    triggers: ["transition", "stuck", "switch", "restart", "focus"],
    uses: 0,
    body: [
      `## Procedure`,
      `1. Stand up, exhale slowly twice, and close unrelated tabs.`,
      `2. Name the single next physical 5-minute atom aloud or in chat.`,
      `3. Start the atom immediately without planning the rest of the day.`,
      `4. Log completion via \`cp:done:<node>\` when the atom lands.`,
    ].join("\n"),
  },
];

export function sanitizeSkillSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\.md$/i, "")
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function skillPathForSlug(slug: string): string {
  return `${SKILLS_DIR}/${sanitizeSkillSlug(slug)}.md`;
}

export function parseSkillMarkdown(raw: string, fallbackSlug: string): SkillDocument {
  const normalized = raw.replace(/\r\n/g, "\n");
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  const nowIso = new Date().toISOString();

  if (!match) {
    return {
      slug: sanitizeSkillSlug(fallbackSlug),
      title: fallbackSlug,
      status: "experiment",
      triggers: [],
      uses: 0,
      last_used_at: null,
      updated_at: nowIso,
      path: skillPathForSlug(fallbackSlug),
      body: normalized.trim(),
      raw: normalized,
    };
  }

  const fmRaw = match[1];
  const body = match[2].trim();
  const meta: Record<string, string> = {};

  for (const line of fmRaw.split("\n")) {
    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    meta[key] = val;
  }

  const rawStatus = meta.status;
  const status: SkillStatus =
    rawStatus === "proven" || rawStatus === "archived" || rawStatus === "experiment"
      ? rawStatus
      : "experiment";

  let triggers: string[] = [];
  if (meta.triggers) {
    const stripped = meta.triggers.replace(/^\[|\]$/g, "").trim();
    if (stripped) {
      triggers = stripped
        .split(",")
        .map((t) => t.trim().replace(/^["']|["']$/g, ""))
        .filter(Boolean);
    }
  }

  const uses = Number.parseInt(meta.uses ?? "0", 10);
  const lastUsedRaw = meta.last_used_at;
  const lastUsedAt =
    lastUsedRaw && lastUsedRaw !== "null" && lastUsedRaw !== ""
      ? lastUsedRaw.replace(/^["']|["']$/g, "")
      : null;

  const slug = sanitizeSkillSlug(meta.slug || fallbackSlug);
  return {
    slug,
    title: (meta.title || slug).replace(/^["']|["']$/g, ""),
    status,
    triggers,
    uses: Number.isFinite(uses) && uses >= 0 ? uses : 0,
    last_used_at: lastUsedAt,
    updated_at: (meta.updated_at || nowIso).replace(/^["']|["']$/g, ""),
    path: skillPathForSlug(slug),
    body,
    raw: normalized,
  };
}

export function serializeSkillMarkdown(fm: SkillFrontmatter, body: string): string {
  const triggerList = fm.triggers.map((t) => t.trim()).filter(Boolean).join(", ");
  return [
    `---`,
    `slug: ${fm.slug}`,
    `title: ${fm.title}`,
    `status: ${fm.status}`,
    `triggers: [${triggerList}]`,
    `uses: ${fm.uses}`,
    `last_used_at: ${fm.last_used_at ?? "null"}`,
    `updated_at: ${fm.updated_at}`,
    `---`,
    ``,
    body.trim(),
    ``,
  ].join("\n");
}

export class SkillStore {
  constructor(private readonly workspace: WorkspaceAdapter) {}

  async ensureSeeded(now = new Date()): Promise<void> {
    await this.workspace.mkdir(SKILLS_DIR, { recursive: true });
    for (const starter of STARTER_SKILLS) {
      const path = skillPathForSlug(starter.slug);
      const exists = await this.workspace.fileExists(path);
      if (!exists) {
        await this.upsertSkill({ ...starter, now });
      }
    }
  }

  async listSkills(): Promise<SkillDocument[]> {
    let entries: string[] = [];
    try {
      entries = await this.workspace.ls(SKILLS_DIR);
    } catch {
      return [];
    }

    const skills: SkillDocument[] = [];
    for (const entry of entries) {
      const fileName = entry.split("/").pop() ?? entry;
      if (!fileName.endsWith(".md") || fileName.startsWith("_")) continue;
      const fullPath = entry.startsWith("/") ? entry : `${SKILLS_DIR}/${fileName}`;
      try {
        const raw = await this.workspace.readFile(fullPath);
        skills.push(parseSkillMarkdown(raw, fileName.replace(/\.md$/i, "")));
      } catch {
        // Ignore unreadable entries
      }
    }

    return skills.sort((a, b) => a.slug.localeCompare(b.slug));
  }

  async getSkill(slug: string): Promise<SkillDocument | null> {
    const clean = sanitizeSkillSlug(slug);
    if (!clean) return null;
    try {
      const raw = await this.workspace.readFile(skillPathForSlug(clean));
      return parseSkillMarkdown(raw, clean);
    } catch {
      return null;
    }
  }

  async upsertSkill(input: UpsertSkillInput): Promise<SkillDocument> {
    const slug = sanitizeSkillSlug(input.slug);
    if (!slug) {
      throw new Error("Skill slug must contain alphanumeric characters");
    }

    const existing = await this.getSkill(slug);
    const nowIso = (input.now ?? new Date()).toISOString();
    const fm: SkillFrontmatter = {
      slug,
      title: input.title.trim() || existing?.title || slug,
      status: input.status ?? existing?.status ?? "experiment",
      triggers: input.triggers ?? existing?.triggers ?? [],
      uses: input.uses ?? existing?.uses ?? 0,
      last_used_at:
        input.last_used_at !== undefined
          ? input.last_used_at
          : (existing?.last_used_at ?? null),
      updated_at: nowIso,
    };

    const raw = serializeSkillMarkdown(fm, input.body);
    await this.workspace.writeFile(skillPathForSlug(slug), raw);
    return {
      ...fm,
      path: skillPathForSlug(slug),
      body: input.body.trim(),
      raw,
    };
  }

  async recordSkillUse(slug: string, now = new Date()): Promise<SkillDocument> {
    const existing = await this.getSkill(slug);
    if (!existing) {
      throw new Error(`Skill '${slug}' not found`);
    }
    const nowIso = now.toISOString();
    return await this.upsertSkill({
      slug: existing.slug,
      title: existing.title,
      body: existing.body,
      status: existing.status,
      triggers: existing.triggers,
      uses: existing.uses + 1,
      last_used_at: nowIso,
      now,
    });
  }

  async runCurator(
    options: { now?: Date; dryRun?: boolean; archiveAfterDays?: number; promoteUses?: number } = {}
  ): Promise<CuratorReport> {
    const now = options.now ?? new Date();
    const nowIso = now.toISOString();
    const dryRun = options.dryRun ?? false;
    const archiveAfterDays = options.archiveAfterDays ?? 14;
    const promoteUses = options.promoteUses ?? 3;

    const skills = await this.listSkills();
    const promoted: Array<{ slug: string; uses: number }> = [];
    const archived: Array<{ slug: string; ageDays: number }> = [];

    for (const skill of skills) {
      if (skill.status === "experiment" && skill.uses >= promoteUses) {
        promoted.push({ slug: skill.slug, uses: skill.uses });
        if (!dryRun) {
          await this.upsertSkill({
            slug: skill.slug,
            title: skill.title,
            body: skill.body,
            status: "proven",
            triggers: skill.triggers,
            uses: skill.uses,
            last_used_at: skill.last_used_at,
            now,
          });
        }
        continue;
      }

      if (skill.status === "experiment" && skill.uses === 0) {
        const updatedMs = Date.parse(skill.updated_at);
        if (Number.isFinite(updatedMs)) {
          const ageDays = (now.getTime() - updatedMs) / 86_400_000;
          if (ageDays > archiveAfterDays) {
            archived.push({ slug: skill.slug, ageDays: Math.floor(ageDays) });
            if (!dryRun) {
              await this.upsertSkill({
                slug: skill.slug,
                title: skill.title,
                body: skill.body,
                status: "archived",
                triggers: skill.triggers,
                uses: skill.uses,
                last_used_at: skill.last_used_at,
                now,
              });
            }
          }
        }
      }
    }

    const logMarkdown = [
      `# Skills Curator Audit`,
      ``,
      `- **Ran at:** ${nowIso}`,
      `- **Mode:** ${dryRun ? "dry-run" : "live"}`,
      `- **Total skills scanned:** ${skills.length}`,
      ``,
      `## Promoted (\`experiment\` → \`proven\`)`,
      ...(promoted.length > 0
        ? promoted.map((p) => `- \`${p.slug}\` (${p.uses} uses)`)
        : ["- None"]),
      ``,
      `## Archived (\`experiment\`, 0 uses, > ${archiveAfterDays}d)`,
      ...(archived.length > 0
        ? archived.map((a) => `- \`${a.slug}\` (${a.ageDays}d old)`)
        : ["- None"]),
      ``,
    ].join("\n");

    let logWritten = false;
    if (!dryRun) {
      await this.workspace.writeFile(CURATOR_LOG_PATH, logMarkdown);
      logWritten = true;
    }

    return {
      dryRun,
      ranAt: nowIso,
      totalSkills: skills.length,
      promoted,
      archived,
      logPath: CURATOR_LOG_PATH,
      logWritten,
      logMarkdown,
    };
  }
}
