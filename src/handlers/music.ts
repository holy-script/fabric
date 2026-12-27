import type { IncomingMessage, ServerResponse } from "http";
import {
  listPlaylists,
  getPlaylist,
  savePlaylist,
  listSongs,
  getSong,
  saveSong,
  updateSongContext,
  addSongToPlaylist,
  removeSongFromPlaylist,
  processClientSync,
} from "../music/store.js";
import { generateDynamicMix } from "../music/mixer.js";
import { extractMetadata, createDefaultSong } from "../music/extractor.js";
import { forwardSensorReading, type CloudBridgeOptions } from "../services/cloud-bridge.js";
import type {
  FabricPipeAmbientSignal,
  FabricSong,
  MixGenerationOptions,
  PlaybackTelemetryEntry,
  SongContext,
  SyncMutation,
  SyncPayload,
} from "../music/types.js";

function parseJsonBody(req: IncomingMessage): Promise<any> {
  if ((req as any).body && typeof (req as any).body === "object") {
    return Promise.resolve((req as any).body);
  }
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 10 * 1024 * 1024) reject(new Error("Payload too large"));
    });
    req.on("end", () => {
      if (!body.trim()) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        const err = new Error("Invalid JSON body");
        (err as any).statusCode = 400;
        reject(err);
      }
    });
    req.on("error", (err) => reject(err));
  });
}

function sendJson(res: ServerResponse, statusCode: number, data: any): void {
  const jsonStr = JSON.stringify(data);
  res.writeHead(statusCode, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Fabric-Secret, X-Client-Version, X-Device-Id",
    "Content-Length": Buffer.byteLength(jsonStr),
  });
  res.end(jsonStr);
}

function isMusicSyncAuthorized(req: IncomingMessage): boolean {
  if (process.env.FABRIC_MUSIC_REQUIRE_AUTH !== "true") return true;
  const expected = (process.env.FABRIC_API_SECRET || "").trim();
  if (!expected) return false;
  const headers = req.headers || {};
  const auth = headers["authorization"] || headers["Authorization"];
  if (typeof auth === "string" && auth.startsWith("Bearer ")) {
    if (auth.slice(7).trim() === expected) return true;
  }
  const secretHdr = headers["x-fabric-secret"] || headers["X-Fabric-Secret"];
  if (typeof secretHdr === "string" && secretHdr.trim() === expected) return true;
  return false;
}

export function validateAndNormalizeSyncPayload(
  raw: unknown
): { ok: true; payload: SyncPayload } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Sync payload must be a JSON object" };
  }
  const obj = raw as Record<string, unknown>;

  if (obj.mutations !== undefined && !Array.isArray(obj.mutations)) {
    return { ok: false, error: "'mutations' must be an array" };
  }

  const normalizedMutations: SyncMutation[] = [];
  for (let i = 0; i < ((obj.mutations as unknown[]) || []).length; i++) {
    const m = (obj.mutations as unknown[])[i];
    if (!m || typeof m !== "object" || Array.isArray(m)) {
      return { ok: false, error: `mutations[${i}] must be an object` };
    }
    const mut = m as Record<string, unknown>;
    if (typeof mut.type !== "string" || !mut.type.trim()) {
      return { ok: false, error: `mutations[${i}].type must be a non-empty string` };
    }
    normalizedMutations.push({
      id: typeof mut.id === "string" && mut.id.trim() ? mut.id.trim() : `mut_${i}`,
      type: mut.type.trim() as SyncMutation["type"],
      entityId: typeof mut.entityId === "string" ? mut.entityId : "",
      payload: mut.payload ?? {},
      timestamp: typeof mut.timestamp === "number" && Number.isFinite(mut.timestamp)
        ? mut.timestamp
        : Date.now(),
    });
  }

  if (obj.playbackTelemetry !== undefined && !Array.isArray(obj.playbackTelemetry)) {
    return { ok: false, error: "'playbackTelemetry' must be an array" };
  }

  let playbackTelemetry: PlaybackTelemetryEntry[] | undefined;
  if (Array.isArray(obj.playbackTelemetry)) {
    playbackTelemetry = [];
    for (let i = 0; i < obj.playbackTelemetry.length; i++) {
      const entry = obj.playbackTelemetry[i];
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        return { ok: false, error: `playbackTelemetry[${i}] must be an object` };
      }
      const e = entry as Record<string, unknown>;
      if (typeof e.videoId !== "string" || !e.videoId.trim()) {
        return { ok: false, error: `playbackTelemetry[${i}].videoId must be a non-empty string` };
      }
      playbackTelemetry.push({
        videoId: e.videoId.trim(),
        title: typeof e.title === "string" ? e.title.trim() : undefined,
        uploader: typeof e.uploader === "string" ? e.uploader.trim() : undefined,
        accessDate: typeof e.accessDate === "number" && Number.isFinite(e.accessDate)
          ? e.accessDate
          : undefined,
        repeatCount: typeof e.repeatCount === "number" && Number.isFinite(e.repeatCount)
          ? e.repeatCount
          : undefined,
        progressMillis: typeof e.progressMillis === "number" && Number.isFinite(e.progressMillis)
          ? e.progressMillis
          : undefined,
      });
    }
  }

  const deviceId =
    typeof obj.deviceId === "string" && obj.deviceId.trim()
      ? obj.deviceId.trim()
      : "unknown_device";
  const clientVersion =
    typeof obj.clientVersion === "number" && Number.isFinite(obj.clientVersion)
      ? obj.clientVersion
      : Number(obj.clientVersion) || 1;
  const lastSyncTimestamp =
    typeof obj.lastSyncTimestamp === "number" && Number.isFinite(obj.lastSyncTimestamp)
      ? obj.lastSyncTimestamp
      : Number(obj.lastSyncTimestamp) || 0;

  return {
    ok: true,
    payload: {
      deviceId,
      clientVersion,
      lastSyncTimestamp,
      mutations: normalizedMutations,
      playbackTelemetry,
    },
  };
}

export function extractAmbientSignal(
  payload: SyncPayload,
  songs: FabricSong[]
): FabricPipeAmbientSignal | null {
  const telemetry = payload.playbackTelemetry || [];
  const playbackMutations = payload.mutations.filter((m) => m.type === "LOG_PLAYBACK_EVENT");
  if (telemetry.length === 0 && playbackMutations.length === 0) return null;

  const songById = new Map<string, FabricSong>();
  for (const s of songs) {
    if (s?.id) songById.set(s.id, s);
  }

  const sortedTelemetry = [...telemetry].sort(
    (a, b) => (b.accessDate || 0) - (a.accessDate || 0)
  );
  const topEntry = sortedTelemetry[0];
  const topSong = topEntry
    ? songById.get(topEntry.videoId)
    : playbackMutations[0]?.payload?.songId
    ? songById.get(String(playbackMutations[0].payload.songId))
    : undefined;

  const moodCounts = new Map<string, number>();
  let energySum = 0;
  let energyCount = 0;

  for (const item of sortedTelemetry) {
    const song = songById.get(item.videoId);
    if (!song) continue;
    for (const mood of song.context?.sonicTexture?.mood || []) {
      const m = mood.trim().toLowerCase();
      if (m) moodCounts.set(m, (moodCounts.get(m) || 0) + 1);
    }
    if (typeof song.context?.sonicTexture?.energyLevel === "number") {
      energySum += song.context.sonicTexture.energyLevel;
      energyCount++;
    }
  }

  let dominantMood: string | null = null;
  let bestCount = 0;
  for (const [mood, count] of moodCounts.entries()) {
    if (count > bestCount) {
      dominantMood = mood;
      bestCount = count;
    }
  }

  if (!dominantMood && topSong?.context?.sonicTexture?.mood?.length) {
    dominantMood = topSong.context.sonicTexture.mood[0];
  }

  const energyLevel =
    energyCount > 0
      ? Math.round((energySum / energyCount) * 10) / 10
      : typeof topSong?.context?.sonicTexture?.energyLevel === "number"
      ? topSong.context.sonicTexture.energyLevel
      : null;

  return {
    activeTrack: topEntry?.title || topSong?.title || topEntry?.videoId || null,
    dominantMood,
    energyLevel,
    recentPlayCount: telemetry.length + playbackMutations.length,
    deviceId: payload.deviceId,
    syncedAt: new Date().toISOString(),
  };
}

export interface SyncHandlerOptions {
  cloudBridgeOptions?: CloudBridgeOptions;
}

export async function syncHandler(
  req: IncomingMessage,
  res: ServerResponse,
  options: SyncHandlerOptions = {}
): Promise<void> {
  if (req.method === "OPTIONS") {
    res.writeHead(200, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Fabric-Secret, X-Client-Version, X-Device-Id",
    });
    res.end();
    return;
  }

  if (req.method !== "POST") {
    sendJson(res, 405, { error: "Method not allowed. Use POST." });
    return;
  }

  if (!isMusicSyncAuthorized(req)) {
    sendJson(res, 401, { status: "error", message: "Unauthorized FabricPipe sync request." });
    return;
  }

  try {
    const rawBody = await parseJsonBody(req);
    const validated = validateAndNormalizeSyncPayload(rawBody);
    if (!validated.ok) {
      sendJson(res, 400, { status: "error", message: validated.error });
      return;
    }

    const result = await processClientSync(validated.payload);
    const ambientSignal = extractAmbientSignal(validated.payload, result.songs);

    if (ambientSignal) {
      // Non-blocking forward into Cloud Brain sensor bus (1500ms timeout, zero throw)
      void forwardSensorReading(
        {
          source: "fabric_pipe",
          available: true,
          stale_after_minutes: 90,
          payload: ambientSignal as unknown as Record<string, unknown>,
        },
        options.cloudBridgeOptions
      ).catch(() => {});
    }

    sendJson(res, 200, {
      status: "success",
      ...result,
      ambientSignal,
    });
  } catch (err: any) {
    const status = err?.statusCode === 400 ? 400 : 500;
    if (status === 500) {
      console.error("[api/music/sync] Error during sync:", err);
    }
    sendJson(res, status, {
      status: "error",
      message: err?.message || "Internal server error during music sync",
    });
  }
}

export async function musicApiHandler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method === "OPTIONS") {
    res.writeHead(200, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    });
    res.end();
    return;
  }

  const url = new URL(req.url || "/", "http://localhost");
  const action = url.searchParams.get("action") || "";

  try {
    // 1. GET requests
    if (req.method === "GET") {
      if (action === "songs") {
        const songs = await listSongs();
        sendJson(res, 200, { status: "success", count: songs.length, songs });
        return;
      }

      if (action === "song") {
        const id = url.searchParams.get("id");
        if (!id) return sendJson(res, 400, { error: "Missing 'id' parameter" });
        const song = await getSong(id);
        if (!song) return sendJson(res, 404, { error: "Song not found" });
        sendJson(res, 200, { status: "success", song });
        return;
      }

      if (action === "playlist") {
        const id = url.searchParams.get("id");
        if (!id) return sendJson(res, 400, { error: "Missing 'id' parameter" });
        const playlist = await getPlaylist(id);
        if (!playlist) return sendJson(res, 404, { error: "Playlist not found" });
        sendJson(res, 200, { status: "success", playlist });
        return;
      }

      // Default GET: list all playlists
      const playlists = await listPlaylists();
      sendJson(res, 200, { status: "success", count: playlists.length, playlists });
      return;
    }

    // 2. POST requests
    if (req.method === "POST") {
      const body = await parseJsonBody(req);

      // Action: Add / Ingest Song with Context
      if (action === "add_song" || body.action === "add_song") {
        const urlOrId = body.url || body.id;
        if (!urlOrId) return sendJson(res, 400, { error: "Missing url or id" });

        const meta = await extractMetadata(urlOrId);
        const userNote = body.personalNote || body.note || "";
        const tags = Array.isArray(body.tags) ? body.tags : [];
        const song = createDefaultSong(meta, userNote, tags);

        if (body.context) {
          song.context = { ...song.context, ...body.context };
        }

        await saveSong(song);

        // Optionally add to playlist
        if (body.playlistId) {
          await addSongToPlaylist(body.playlistId, song.id);
        }

        sendJson(res, 201, { status: "success", song });
        return;
      }

      // Action: Update Song Context ("Why it matters", notes, tags, energy)
      if (action === "annotate_song" || body.action === "annotate_song") {
        const songId = body.id || body.songId;
        if (!songId) return sendJson(res, 400, { error: "Missing songId" });
        const contextPatch: Partial<SongContext> = body.context || body;
        const updated = await updateSongContext(songId, contextPatch);
        if (!updated) return sendJson(res, 404, { error: "Song not found" });
        sendJson(res, 200, { status: "success", song: updated });
        return;
      }

      // Action: Generate Dynamic Mix
      if (action === "mix" || body.action === "mix") {
        const mixOptions: MixGenerationOptions = {
          name: body.name || `Mix: ${body.intent || "Deep Focus"}`,
          intent: body.intent || "Focus flow and clarity",
          targetDurationMinutes: Number(body.duration) || Number(body.targetDurationMinutes) || 60,
          energyRange: Array.isArray(body.energyRange) ? body.energyRange : undefined,
          requireInstrumental: Boolean(body.requireInstrumental),
          tags: Array.isArray(body.tags) ? body.tags : undefined,
          activity: body.activity,
          spacedRepetitionRatio: typeof body.spacedRepetitionRatio === "number" ? body.spacedRepetitionRatio : 0.3,
          currentFocusScore: typeof body.focusScore === "number" ? body.focusScore : undefined,
        };

        const playlist = await generateDynamicMix(mixOptions);
        sendJson(res, 201, { status: "success", playlist });
        return;
      }

      // Action: Create or Update Playlist
      if (body.id && body.name) {
        const playlist = await savePlaylist({
          id: body.id,
          name: body.name,
          description: body.description || "",
          intent: body.intent || "",
          songIds: Array.isArray(body.songIds) ? body.songIds : [],
          isSmartMix: Boolean(body.isSmartMix),
          version: Number(body.version) || 1,
          createdAt: Number(body.createdAt) || Date.now(),
          updatedAt: Date.now(),
        });
        sendJson(res, 200, { status: "success", playlist });
        return;
      }

      sendJson(res, 400, { error: "Unknown action or invalid body parameters" });
      return;
    }

    sendJson(res, 405, { error: "Method not allowed" });
  } catch (err: any) {
    console.error("[api/music] Request error:", err);
    sendJson(res, 500, { error: err?.message || "Internal server error" });
  }
}
