/**
 * Fabric OS — Dual-Tier Working Memory Subsystem (RAM vs. Disk)
 * 
 * Working State (RAM): Fast, structured, atomic storage in Google Cloud Firestore
 *   (collection: `fabric_memory`) with local JSON disk blackboard fallback (`data/memory/records.json`).
 * Human Vault (Disk): Curated, human-readable Notion pages for deep research and finalized plans.
 * 
 * Deduplication Invariant:
 *   Upserts by (domain + key). Any existing active record for that domain+key is
 *   superseded (isSuperseded: true, supersededAt: now), incrementing the version count.
 *   Prevents duplicate memory-rot bugs.
 */

import fs from "fs";
import path from "path";
import {
  db,
  FIRESTORE_READ_CACHE_TTL_MS,
  shouldSkipFirestoreGlobal,
  tripFirestoreCircuitBreaker,
} from "./firestore.js";
import { isNotionConfigured } from "../notion/client.js";
import { exportMemoryToNotion } from "../notion/exporter.js";
import { syncConstitutionToCloudBrain } from "../services/cloud-bridge.js";

export type MemoryDomain = "ops" | "vitality" | "study" | "business" | "research" | "core" | string;
export type MemoryType = "fact" | "plan" | "research" | "commitment" | string;

export interface MemoryRecord {
  id: string;
  domain: string;
  key: string;
  title: string;
  content: string;
  type: MemoryType;
  version: number;
  isSuperseded: boolean;
  supersededAt?: string;
  isDeleted?: boolean;
  deletedAt?: string;
  sourceUrls?: string[];
  syncToNotion?: boolean;
  notionUrl?: string;
  notionPageId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WriteMemoryParams {
  domain?: string;
  key?: string;
  title?: string;
  content: string;
  type?: MemoryType;
  action?: "write" | "delete" | "archive" | string;
  delete?: boolean;
  sync_to_notion?: boolean;
  source_urls?: string[];
}

export interface ReadMemoryFilter {
  domain?: string;
  key?: string;
  query?: string;
  type?: string;
  limit?: number;
  includeSuperseded?: boolean;
}

export interface MemoryStoreOptions {
  filePath?: string;
  skipFirestore?: boolean;
  skipCloudSync?: boolean;
}

const MEMORY_DIR = process.env.VERCEL
  ? path.resolve("/tmp/fabric_memory")
  : path.resolve(process.cwd(), "data/memory");
const LOCAL_MEMORY_FILE = path.join(MEMORY_DIR, "records.json");
const BUNDLED_MEMORY_FILE = path.resolve(process.cwd(), "data/memory/records.json");
const FIRESTORE_COLLECTION = "fabric_memory";

function resolveMemoryFilePath(options?: MemoryStoreOptions): string {
  if (options?.filePath) return path.resolve(options.filePath);
  if (process.env.FABRIC_MEMORY_FILE) return path.resolve(process.env.FABRIC_MEMORY_FILE);
  return LOCAL_MEMORY_FILE;
}

const memoryReadCache = new Map<string, { docs: MemoryRecord[]; expiresAt: number }>();

export function invalidateMemoryReadCache(): void {
  memoryReadCache.clear();
}

function shouldSkipFirestore(options?: MemoryStoreOptions): boolean {
  return shouldSkipFirestoreGlobal(options?.skipFirestore);
}

function ensureLocalDirExists(targetFile: string): void {
  try {
    const dir = path.dirname(targetFile);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  } catch (err) {
    // Graceful no-op on read-only environments
  }
}

/**
 * Load local file memories.
 */
export async function loadLocalMemories(options?: MemoryStoreOptions): Promise<MemoryRecord[]> {
  try {
    const filePath = resolveMemoryFilePath(options);
    ensureLocalDirExists(filePath);
    if (fs.existsSync(filePath)) {
      const raw = await fs.promises.readFile(filePath, "utf-8");
      return JSON.parse(raw) as MemoryRecord[];
    }
    if (
      process.env.VERCEL &&
      !options?.filePath &&
      !process.env.FABRIC_MEMORY_FILE &&
      fs.existsSync(BUNDLED_MEMORY_FILE)
    ) {
      const raw = await fs.promises.readFile(BUNDLED_MEMORY_FILE, "utf-8");
      return JSON.parse(raw) as MemoryRecord[];
    }
    return [];
  } catch (err) {
    console.warn("[MemoryStore] Could not read local memory file:", err);
    return [];
  }
}

/**
 * Persist records to local JSON file.
 */
export async function saveLocalMemories(
  records: MemoryRecord[],
  options?: MemoryStoreOptions
): Promise<void> {
  try {
    const filePath = resolveMemoryFilePath(options);
    ensureLocalDirExists(filePath);
    await fs.promises.writeFile(filePath, JSON.stringify(records, null, 2), "utf-8");
  } catch (err) {
    console.warn("[MemoryStore] Could not save to local memory file:", err);
  }
}

function normalizeKey(key: string): string {
  return key.toLowerCase().trim().replace(/[^a-z0-9_-]/g, "_");
}

function normalizeDomain(domain: string): string {
  return domain.toLowerCase().trim();
}

/**
 * Upsert a memory record by (domain + key).
 * Automatically marks previous active records for this domain + key as superseded.
 */
export async function writeMemoryRecord(
  params: WriteMemoryParams,
  options?: MemoryStoreOptions
): Promise<{
  record: MemoryRecord;
  supersededPrevious: boolean;
  previousVersion: number;
}> {
  const content = params.content.trim();
  const domain = normalizeDomain(params.domain || "vitality");

  // Auto-generate title if missing
  let title = (params.title || "").trim();
  if (!title) {
    const firstLine = content.split("\n")[0].replace(/^[#*-\s]+/, "").slice(0, 80).trim();
    title = firstLine || `${domain.toUpperCase()} Note`;
  }

  // Auto-generate key if missing
  let key = (params.key || "").trim();
  if (!key) {
    key = title.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 40) || `mem_${Date.now()}`;
  }
  key = normalizeKey(key);

  const type = (params.type || (content.toLowerCase().includes("plan") || content.toLowerCase().includes("prep") ? "plan" : "fact"))
    .toLowerCase()
    .trim() as MemoryType;
  const sourceUrls = params.source_urls || [];
  const syncToNotion = Boolean(params.sync_to_notion);

  const now = new Date().toISOString();

  // 1. Fetch current local memories
  let localRecords = await loadLocalMemories(options);
  
  // Find matching active records
  const existingActive = localRecords.filter(
    (r) => r.domain === domain && r.key === key && !r.isSuperseded
  );

  let previousVersion = 0;
  if (existingActive.length > 0) {
    for (const item of existingActive) {
      if (item.version > previousVersion) {
        previousVersion = item.version;
      }
    }
  }

  // Also query Firestore for existing active records if available
  if (db && !shouldSkipFirestore(options)) {
    try {
      const snap = await db
        .collection(FIRESTORE_COLLECTION)
        .where("domain", "==", domain)
        .where("key", "==", key)
        .where("isSuperseded", "==", false)
        .get();

      if (!snap.empty) {
        snap.forEach((doc) => {
          const data = doc.data() as MemoryRecord;
          if (data.version && data.version > previousVersion) {
            previousVersion = data.version;
          }
        });
      }
    } catch (err: any) {
      tripFirestoreCircuitBreaker(err);
      console.warn("[MemoryStore] Firestore query warning during upsert:", err?.message);
    }
  }

  const newVersion = previousVersion > 0 ? previousVersion + 1 : 1;
  const supersededPrevious = previousVersion > 0;

  // 2. Mark existing active records as superseded locally
  localRecords = localRecords.map((r) => {
    if (r.domain === domain && r.key === key && !r.isSuperseded) {
      return {
        ...r,
        isSuperseded: true,
        supersededAt: now,
        updatedAt: now,
      };
    }
    return r;
  });

  // Mark existing active records in Firestore
  if (db && !shouldSkipFirestore(options)) {
    try {
      const activeSnap = await db
        .collection(FIRESTORE_COLLECTION)
        .where("domain", "==", domain)
        .where("key", "==", key)
        .where("isSuperseded", "==", false)
        .get();

      if (!activeSnap.empty) {
        const batch = db.batch();
        activeSnap.forEach((doc) => {
          batch.update(doc.ref, {
            isSuperseded: true,
            supersededAt: now,
            updatedAt: now,
          });
        });
        await batch.commit();
      }
    } catch (err: any) {
      tripFirestoreCircuitBreaker(err);
      console.warn("[MemoryStore] Firestore batch update warning:", err?.message);
    }
  }

  // 3. Sync to Notion if requested and Notion is configured
  let notionUrl: string | undefined;
  let notionPageId: string | undefined;

  if (syncToNotion && isNotionConfigured()) {
    try {
      const notionResult = await exportMemoryToNotion({
        domain,
        key,
        title,
        content,
        type,
        version: newVersion,
        sourceUrls,
      });
      notionUrl = notionResult.url;
      notionPageId = notionResult.id;
    } catch (notionErr: any) {
      console.warn("[MemoryStore] Notion export failed, proceeding with Firestore record:", notionErr?.message);
    }
  }

  // 4. Create the new active record
  const newRecord: MemoryRecord = {
    id: `mem_${domain}_${key}_v${newVersion}_${Date.now()}`,
    domain,
    key,
    title,
    content,
    type,
    version: newVersion,
    isSuperseded: false,
    sourceUrls: sourceUrls.length > 0 ? sourceUrls : undefined,
    syncToNotion,
    notionUrl,
    notionPageId,
    createdAt: now,
    updatedAt: now,
  };

  // 5. Persist locally
  localRecords.push(newRecord);
  await saveLocalMemories(localRecords, options);
  invalidateMemoryReadCache();

  // 6. Persist to Firestore
  if (db && !shouldSkipFirestore(options)) {
    try {
      await db.collection(FIRESTORE_COLLECTION).doc(newRecord.id).set(newRecord);
    } catch (err: any) {
      tripFirestoreCircuitBreaker(err);
      console.warn("[MemoryStore] Firestore save failed for memory record:", err?.message);
    }
  }

  // 7. Auto-sync Fabric constitution to Cloud Brain workspace (non-blocking)
  if (domain === "core" && key === "fabric_constitution" && !options?.skipCloudSync) {
    void syncConstitutionToCloudBrain(content).catch(() => {});
  }

  return {
    record: newRecord,
    supersededPrevious,
    previousVersion,
  };
}

/**
 * Delete / Archive a memory record by (domain + key).
 * Performs soft delete by default (isDeleted: true, isSuperseded: true)
 * or hard delete if specified.
 */
export async function deleteMemoryRecord(
  params: {
    domain?: string;
    key: string;
    hardDelete?: boolean;
  },
  options?: MemoryStoreOptions
): Promise<{ deleted: boolean; count: number; domain: string; key: string }> {
  const domain = normalizeDomain(params.domain || "vitality");
  const key = normalizeKey(params.key);
  const now = new Date().toISOString();
  let count = 0;

  // 1. Local records update
  let localRecords = await loadLocalMemories(options);
  if (params.hardDelete) {
    const prevLen = localRecords.length;
    localRecords = localRecords.filter((r) => !(r.domain === domain && r.key === key));
    count = prevLen - localRecords.length;
  } else {
    localRecords = localRecords.map((r) => {
      if (r.domain === domain && r.key === key && !r.isDeleted) {
        count++;
        return {
          ...r,
          isDeleted: true,
          isSuperseded: true,
          deletedAt: now,
          updatedAt: now,
        };
      }
      return r;
    });
  }
  await saveLocalMemories(localRecords, options);
  invalidateMemoryReadCache();

  // 2. Firestore records update
  if (db && !shouldSkipFirestore(options)) {
    try {
      const snap = await db
        .collection(FIRESTORE_COLLECTION)
        .where("domain", "==", domain)
        .where("key", "==", key)
        .get();

      if (!snap.empty) {
        const batch = db.batch();
        snap.forEach((doc) => {
          if (params.hardDelete) {
            batch.delete(doc.ref);
          } else {
            batch.update(doc.ref, {
              isDeleted: true,
              isSuperseded: true,
              deletedAt: now,
              updatedAt: now,
            });
          }
        });
        await batch.commit();
      }
    } catch (err: any) {
      tripFirestoreCircuitBreaker(err);
      console.warn("[MemoryStore] Firestore delete error:", err?.message);
    }
  }

  return { deleted: true, count, domain, key };
}

/**
 * Read memory records with optional domain, type, query filtering.
 * Returns only active (non-superseded, non-deleted) records by default.
 */
export async function readMemoryRecords(
  filter: ReadMemoryFilter = {},
  options?: MemoryStoreOptions
): Promise<MemoryRecord[]> {
  const domain = filter.domain ? normalizeDomain(filter.domain) : undefined;
  const targetKey = filter.key ? normalizeKey(filter.key) : undefined;
  const type = filter.type ? (filter.type.toLowerCase().trim() as MemoryType) : undefined;
  const query = filter.query ? filter.query.toLowerCase().trim() : undefined;
  const limit = Math.min(Math.max(filter.limit || 10, 1), 50);
  const includeSuperseded = Boolean(filter.includeSuperseded);

  let records: MemoryRecord[] = [];

  // Try fetching from Firestore first (with 45s TTL cache + quota circuit breaker)
  if (db && !shouldSkipFirestore(options)) {
    const cacheKey = `${includeSuperseded ? "1" : "0"}|${domain ?? ""}|${targetKey ?? ""}|${type ?? ""}|${limit}`;
    const cached = memoryReadCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      records = [...cached.docs];
    } else {
      try {
        let queryRef: FirebaseFirestore.Query = db.collection(FIRESTORE_COLLECTION);
        if (!includeSuperseded) {
          queryRef = queryRef.where("isSuperseded", "==", false);
        }
        if (domain) {
          queryRef = queryRef.where("domain", "==", domain);
        }
        if (targetKey) {
          queryRef = queryRef.where("key", "==", targetKey);
        }
        if (type) {
          queryRef = queryRef.where("type", "==", type);
        }

        const snap = await queryRef.limit(limit * 3).get();
        if (!snap.empty) {
          snap.forEach((doc) => {
            records.push(doc.data() as MemoryRecord);
          });
        }
        memoryReadCache.set(cacheKey, {
          docs: [...records],
          expiresAt: Date.now() + FIRESTORE_READ_CACHE_TTL_MS,
        });
      } catch (err: any) {
        tripFirestoreCircuitBreaker(err);
        console.warn("[MemoryStore] Firestore query failed, falling back to local file:", err?.message);
        records = [];
      }
    }
  }

  // Always load and merge local memory records to ensure local test/offline records are queryable
  const local = await loadLocalMemories(options);
  const seenKeys = new Set(records.map((r) => r.id || `${r.domain}:${r.key}:${r.version}`));
  for (const l of local) {
    const k = l.id || `${l.domain}:${l.key}:${l.version}`;
    if (!seenKeys.has(k)) {
      records.push(l);
      seenKeys.add(k);
    }
  }

  // Apply filters
  let filtered = records.filter((r) => {
    if (r.isDeleted) return false;
    if (!includeSuperseded && r.isSuperseded) return false;
    if (domain && r.domain !== domain) return false;
    if (targetKey && r.key !== targetKey) return false;
    if (type && r.type !== type) return false;
    if (query) {
      const q = query.toLowerCase();
      const inTitle = r.title?.toLowerCase().includes(q);
      const inKey = r.key?.toLowerCase().includes(q);
      const inContent = r.content?.toLowerCase().includes(q);
      const inDomain = r.domain?.toLowerCase().includes(q);
      if (!inTitle && !inKey && !inContent && !inDomain) return false;
    }
    return true;
  });

  // Sort by updatedAt descending
  filtered.sort((a, b) => {
    const timeA = new Date(a.updatedAt || a.createdAt).getTime();
    const timeB = new Date(b.updatedAt || b.createdAt).getTime();
    return timeB - timeA;
  });

  return filtered.slice(0, limit);
}
