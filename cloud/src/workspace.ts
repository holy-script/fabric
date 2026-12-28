import type { Workspace } from "@cloudflare/computer";

export const R2_SPILLOVER_THRESHOLD_BYTES = 64 * 1024;
export const R2_SPILLOVER_PREFIX = "/artifacts/";

const ALLOWED_WORKSPACE_READ_PREFIXES = [
  "/constitution.md",
  "/sops/",
  "/memory/",
  "/skills/",
  "/quests/",
];

const ALLOWED_WORKSPACE_WRITE_PREFIXES = [
  "/constitution.md",
  "/sops/",
  "/memory/",
  "/skills/",
];

export function isAllowedWorkspacePath(
  rawPath: string,
  mode: "read" | "write" = "write"
): boolean {
  const p = String(rawPath || "").trim();
  if (!p.startsWith("/") || p.includes("..") || p.includes("\\") || p.includes("\0")) {
    return false;
  }
  const prefixes =
    mode === "read"
      ? ALLOWED_WORKSPACE_READ_PREFIXES
      : ALLOWED_WORKSPACE_WRITE_PREFIXES;
  return prefixes.some((prefix) =>
    prefix.endsWith("/") ? p.startsWith(prefix) : p === prefix
  );
}

export interface R2Pointer {
  __r2_ref: string;
  bytes: number;
  updatedAt: string;
}

export interface WorkspaceStat {
  path: string;
  size: number;
  isDirectory?: boolean;
  isR2Backed?: boolean;
}

export interface WorkspaceGrepHit {
  path: string;
  line?: number;
  content: string;
}

export interface WorkspaceAdapter {
  readFile(path: string): Promise<string>;
  writeFile(path: string, content: string): Promise<{ storedIn: "sqlite" | "r2"; bytes: number; r2Key?: string }>;
  ls(prefix?: string): Promise<string[]>;
  stat(path: string): Promise<WorkspaceStat>;
  deleteFile(path: string): Promise<void>;
  mkdir(path: string, options?: { recursive?: boolean }): Promise<void>;
  searchFiles(pattern: string, prefix?: string): Promise<WorkspaceGrepHit[]>;
  recoverRuntime(): Promise<void>;
  fileExists(path: string): Promise<boolean>;
}

/**
 * Minimal structural subset of R2Bucket we rely on (keeps unit tests trivial).
 */
export interface R2BucketLike {
  get(key: string): Promise<{ text(): Promise<string> } | null>;
  put(key: string, value: string): Promise<unknown>;
  delete(key: string): Promise<void>;
}

/**
 * Minimal structural subset of @cloudflare/computer's Workspace.
 */
export interface ComputerWorkspaceLike {
  fs: {
    readFile(path: string, encoding: "utf8"): Promise<string>;
    writeFile(path: string, content: string): Promise<void>;
    ls(prefix?: string): Promise<string[]>;
    stat(path: string): Promise<{ size?: number; isDirectory?: boolean; type?: string }>;
    rm?(path: string, options?: { recursive?: boolean; force?: boolean }): Promise<void>;
    mkdir(path: string, options?: { recursive?: boolean }): Promise<void>;
    grep?(pattern: string, options?: { path?: string }): Promise<Array<{ path: string; line?: number; text?: string; match?: string }>>;
  };
  runtime?: {
    recover?(): Promise<void>;
  };
}

function normalizePath(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "/";
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

function isR2Pointer(value: unknown): value is R2Pointer {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.__r2_ref === "string" &&
    v.__r2_ref.length > 0 &&
    typeof v.bytes === "number"
  );
}

function tryParseR2Pointer(raw: string): R2Pointer | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{") || !trimmed.includes('"__r2_ref"')) {
    return null;
  }
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    return isR2Pointer(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function buildR2Key(path: string, keyPrefix = "workspace"): string {
  const normalized = normalizePath(path).replace(/^\/+/, "");
  return `${keyPrefix}/${normalized}`;
}

export class CloudflareWorkspaceAdapter implements WorkspaceAdapter {
  private readonly workspace: ComputerWorkspaceLike;
  private readonly r2?: R2BucketLike;
  private readonly thresholdBytes: number;
  private readonly r2KeyPrefix: string;
  private readonly now: () => Date;

  constructor(options: {
    workspace: Workspace | ComputerWorkspaceLike;
    r2?: R2BucketLike;
    thresholdBytes?: number;
    r2KeyPrefix?: string;
    now?: () => Date;
  }) {
    this.workspace = options.workspace as ComputerWorkspaceLike;
    this.r2 = options.r2;
    this.thresholdBytes = options.thresholdBytes ?? R2_SPILLOVER_THRESHOLD_BYTES;
    this.r2KeyPrefix = options.r2KeyPrefix ?? "workspace";
    this.now = options.now ?? (() => new Date());
  }

  private shouldSpillToR2(path: string, bytes: number): boolean {
    if (!this.r2) return false;
    return bytes > this.thresholdBytes || path.startsWith(R2_SPILLOVER_PREFIX);
  }

  async mkdir(path: string, options: { recursive?: boolean } = { recursive: true }): Promise<void> {
    await this.workspace.fs.mkdir(normalizePath(path), options);
  }

  private async ensureParentDir(path: string): Promise<void> {
    const normalized = normalizePath(path);
    const slashIdx = normalized.lastIndexOf("/");
    if (slashIdx > 0) {
      await this.workspace.fs.mkdir(normalized.slice(0, slashIdx), { recursive: true });
    }
  }

  async writeFile(
    path: string,
    content: string
  ): Promise<{ storedIn: "sqlite" | "r2"; bytes: number; r2Key?: string }> {
    const normalized = normalizePath(path);
    const bytes = utf8ByteLength(content);
    await this.ensureParentDir(normalized);

    if (this.shouldSpillToR2(normalized, bytes) && this.r2) {
      const r2Key = buildR2Key(normalized, this.r2KeyPrefix);
      await this.r2.put(r2Key, content);
      const pointer: R2Pointer = {
        __r2_ref: r2Key,
        bytes,
        updatedAt: this.now().toISOString(),
      };
      await this.workspace.fs.writeFile(normalized, JSON.stringify(pointer));
      return { storedIn: "r2", bytes, r2Key };
    }

    // If a file previously spilled to R2 and is now small outside /artifacts/, clean up old R2 object best-effort.
    if (this.r2) {
      try {
        const existingRaw = await this.workspace.fs.readFile(normalized, "utf8");
        const ptr = tryParseR2Pointer(existingRaw);
        if (ptr) {
          await this.r2.delete(ptr.__r2_ref).catch(() => {});
        }
      } catch {
        // File did not exist yet
      }
    }

    await this.workspace.fs.writeFile(normalized, content);
    return { storedIn: "sqlite", bytes };
  }

  async readFile(path: string): Promise<string> {
    const normalized = normalizePath(path);
    const raw = await this.workspace.fs.readFile(normalized, "utf8");
    const pointer = tryParseR2Pointer(raw);
    if (!pointer) return raw;

    if (!this.r2) {
      throw new Error(
        `File '${normalized}' references R2 object '${pointer.__r2_ref}', but FABRIC_ARTIFACTS R2 binding is unavailable.`
      );
    }
    const obj = await this.r2.get(pointer.__r2_ref);
    if (!obj) {
      throw new Error(
        `R2 object '${pointer.__r2_ref}' referenced by '${normalized}' was not found.`
      );
    }
    return await obj.text();
  }

  async ls(prefix = "/"): Promise<string[]> {
    return await this.workspace.fs.ls(normalizePath(prefix));
  }

  async stat(path: string): Promise<WorkspaceStat> {
    const normalized = normalizePath(path);
    const s = await this.workspace.fs.stat(normalized);
    const isDir = s.isDirectory ?? s.type === "directory";
    if (!isDir) {
      try {
        const raw = await this.workspace.fs.readFile(normalized, "utf8");
        const ptr = tryParseR2Pointer(raw);
        if (ptr) {
          return {
            path: normalized,
            size: ptr.bytes,
            isDirectory: false,
            isR2Backed: true,
          };
        }
      } catch {
        // Ignore read error during stat metadata check
      }
    }
    return {
      path: normalized,
      size: typeof s.size === "number" ? s.size : 0,
      isDirectory: isDir,
      isR2Backed: false,
    };
  }

  async fileExists(path: string): Promise<boolean> {
    try {
      await this.workspace.fs.stat(normalizePath(path));
      return true;
    } catch {
      return false;
    }
  }

  async deleteFile(path: string): Promise<void> {
    const normalized = normalizePath(path);
    if (this.r2) {
      try {
        const raw = await this.workspace.fs.readFile(normalized, "utf8");
        const ptr = tryParseR2Pointer(raw);
        if (ptr) {
          await this.r2.delete(ptr.__r2_ref).catch(() => {});
        }
      } catch {
        // Ignore missing file
      }
    }
    if (typeof this.workspace.fs.rm === "function") {
      await this.workspace.fs.rm(normalized, { force: true });
    }
  }

  async searchFiles(pattern: string, prefix = "/"): Promise<WorkspaceGrepHit[]> {
    const normalizedPrefix = normalizePath(prefix);
    const q = pattern.trim();
    if (!q) return [];

    if (typeof this.workspace.fs.grep === "function") {
      try {
        const hits = await this.workspace.fs.grep(q, { path: normalizedPrefix });
        return hits.map((h) => ({
          path: h.path,
          line: h.line,
          content: h.text ?? h.match ?? "",
        }));
      } catch {
        // Fall through to linear scan fallback
      }
    }

    const needle = q.toLowerCase();
    const files = await this.ls(normalizedPrefix);
    const results: WorkspaceGrepHit[] = [];
    for (const filePath of files) {
      if (filePath.endsWith("/")) continue;
      try {
        const content = await this.readFile(filePath);
        const lines = content.split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].toLowerCase().includes(needle)) {
            results.push({ path: filePath, line: i + 1, content: lines[i] });
          }
        }
      } catch {
        // Skip unreadable or directory entries
      }
    }
    return results;
  }

  async recoverRuntime(): Promise<void> {
    if (typeof this.workspace.runtime?.recover === "function") {
      await this.workspace.runtime.recover();
    }
  }
}
