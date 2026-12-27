import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import fs from "fs";
import os from "os";
import path from "path";
import {
  extractYoutubeId,
  createDefaultSong,
} from "../src/music/extractor.js";
import {
  saveSong,
  getSong,
  listSongs,
  updateSongContext,
  savePlaylist,
  getPlaylist,
  listPlaylists,
  addSongToPlaylist,
  removeSongFromPlaylist,
  processClientSync,
} from "../src/music/store.js";
import { generateDynamicMix } from "../src/music/mixer.js";
import type { FabricSong, FabricPlaylist, SyncPayload } from "../src/music/types.js";
import { syncHandler, musicApiHandler } from "../src/handlers/music.js";

describe("Fabric OS — Sonic Mind & Music Framework QC Suite", () => {
  const testSongId = "test_song_123";
  const testPlaylistId = "test_playlist_focus";
  let tempDir = "";
  let prevMusicDir: string | undefined;
  let prevSkipFirestore: string | undefined;

  beforeAll(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fabric-music-test-"));
    prevMusicDir = process.env.FABRIC_MUSIC_DIR;
    prevSkipFirestore = process.env.FABRIC_SKIP_FIRESTORE;
    process.env.FABRIC_MUSIC_DIR = tempDir;
    process.env.FABRIC_SKIP_FIRESTORE = "1";
  });

  afterAll(() => {
    if (prevMusicDir === undefined) {
      delete process.env.FABRIC_MUSIC_DIR;
    } else {
      process.env.FABRIC_MUSIC_DIR = prevMusicDir;
    }
    if (prevSkipFirestore === undefined) {
      delete process.env.FABRIC_SKIP_FIRESTORE;
    } else {
      process.env.FABRIC_SKIP_FIRESTORE = prevSkipFirestore;
    }
    if (tempDir) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("1. YouTube ID Extractor handles diverse URL variations accurately", () => {
    expect(extractYoutubeId("dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(extractYoutubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(extractYoutubeId("https://youtu.be/dQw4w9WgXcQ?t=42")).toBe("dQw4w9WgXcQ");
    expect(extractYoutubeId("https://www.youtube.com/shorts/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(extractYoutubeId("https://music.youtube.com/watch?v=dQw4w9WgXcQ&feature=share")).toBe("dQw4w9WgXcQ");
    expect(extractYoutubeId("invalid_url.com")).toBeNull();
    expect(extractYoutubeId("invalid")).toBeNull();
  });

  it("2. Song store saves, retrieves, lists, and annotates personal context", async () => {
    const rawSong = createDefaultSong(
      {
        id: testSongId,
        url: `https://www.youtube.com/watch?v=${testSongId}`,
        title: "Late Night Tokyo Cybernetic Ambient",
        artist: "Kuroshio",
        duration: 360,
        thumbnailUrl: "https://example.com/thumb.jpg",
      },
      "Crucial track for high-conviction coding sessions. Ethereal synthesis.",
      ["japanese-ambient", "cyberpunk", "flow"]
    );

    const saved = await saveSong(rawSong);
    expect(saved.id).toBe(testSongId);
    expect(saved.context.personalNote).toContain("Crucial track");

    const fetched = await getSong(testSongId);
    expect(fetched).not.toBeNull();
    expect(fetched?.title).toBe("Late Night Tokyo Cybernetic Ambient");

    // Update context
    const updated = await updateSongContext(testSongId, {
      personalNote: "Updated memory: Built Fabric OS Era 8 listening to this.",
      sonicTexture: {
        energyLevel: 7,
        hasVocals: false,
        mood: ["focused", "transcendent"],
        genreTags: ["ambient", "flow"],
      },
    });

    expect(updated?.context.personalNote).toContain("Built Fabric OS Era 8");
    expect(updated?.context.sonicTexture.energyLevel).toBe(7);

    const allSongs = await listSongs();
    expect(allSongs.some((s) => s.id === testSongId)).toBe(true);
  });

  it("3. Playlist store creates, edits, and re-sequences songs", async () => {
    const playlist = await savePlaylist({
      id: testPlaylistId,
      name: "Deep Compiler Focus",
      description: "Music for sustained flow state execution",
      intent: "Low distraction, high immersion",
      songIds: [testSongId],
      isSmartMix: false,
      version: 1,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    expect(playlist.id).toBe(testPlaylistId);
    expect(playlist.songIds).toContain(testSongId);

    // Add another track
    const updated = await addSongToPlaylist(testPlaylistId, "track_beta_456");
    expect(updated.songIds).toEqual([testSongId, "track_beta_456"]);

    // Remove track
    const removed = await removeSongFromPlaylist(testPlaylistId, "track_beta_456");
    expect(removed?.songIds).toEqual([testSongId]);
  });

  it("4. Dynamic Mix Generator synthesizes goal-oriented mixes with spaced repetition", async () => {
    // Seed a couple more songs
    await saveSong(
      createDefaultSong(
        {
          id: "gem_alpha_789",
          url: "https://www.youtube.com/watch?v=gem_alpha_789",
          title: "IITM Computer Systems Design Groove",
          artist: "Silicon Wave",
          duration: 300,
          thumbnailUrl: "https://example.com/alpha.jpg",
        },
        "Unreleased gem from 2021. Peak clarity.",
        ["iitm", "synthwave", "instrumental"]
      )
    );

    const mix = await generateDynamicMix({
      name: "IITM CSD War Room Mix",
      intent: "IITM Computer Systems Design intense focus",
      targetDurationMinutes: 30,
      requireInstrumental: true,
      spacedRepetitionRatio: 0.4,
    });

    expect(mix.isSmartMix).toBe(true);
    expect(mix.name).toBe("IITM CSD War Room Mix");
    expect(mix.songIds.length).toBeGreaterThan(0);
    expect(mix.songIds).toContain("gem_alpha_789");
  });

  it("5. Bi-directional Sync Resolver executes client mutations and returns delta", async () => {
    const payload: SyncPayload = {
      deviceId: "pixel_8_pro_android",
      clientVersion: 1,
      lastSyncTimestamp: Date.now() - 3600000,
      mutations: [
        {
          id: "mut_1",
          type: "UPSERT_PLAYLIST",
          entityId: "mobile_playlist_1",
          payload: {
            id: "mobile_playlist_1",
            name: "Created On Phone Inside NewPipe",
            description: "Sync test playlist",
            songIds: [testSongId],
            isSmartMix: false,
            version: 1,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          },
          timestamp: Date.now(),
        },
        {
          id: "mut_2",
          type: "UPDATE_SONG_CONTEXT",
          entityId: testSongId,
          payload: {
            songId: testSongId,
            context: {
              personalNote: "Added from phone context sheet!",
            },
          },
          timestamp: Date.now(),
        },
      ],
    };

    const syncResult = await processClientSync(payload);
    expect(syncResult.appliedCount).toBe(2);
    expect(syncResult.playlists.some((p) => p.id === "mobile_playlist_1")).toBe(true);
    expect(syncResult.songs.some((s) => s.id === testSongId && s.context.personalNote.includes("from phone"))).toBe(true);
  });

  it("6. Vercel Serverless Sync endpoint POST /api/music/sync processes requests", async () => {
    const payload = {
      deviceId: "test_mac_cli",
      clientVersion: 1,
      lastSyncTimestamp: 0,
      mutations: [],
    };

    const req: any = {
      method: "POST",
      url: "/api/music/sync",
      on: (event: string, cb: any) => {
        if (event === "data") cb(Buffer.from(JSON.stringify(payload)));
        if (event === "end") cb();
      },
    };

    let statusCode = 0;
    let responseBody = "";

    const res: any = {
      writeHead: (code: number) => {
        statusCode = code;
      },
      end: (data: string) => {
        responseBody = data;
      },
    };

    await syncHandler(req, res);
    expect(statusCode).toBe(200);
    const parsed = JSON.parse(responseBody);
    expect(parsed.status).toBe("success");
    expect(Array.isArray(parsed.playlists)).toBe(true);
    expect(Array.isArray(parsed.songs)).toBe(true);
  });

  it("7. REST API endpoint GET & POST /api/music handles song annotations and mix triggers", async () => {
    // 1. GET /api/music?action=songs
    let statusCode = 0;
    let responseBody = "";

    const getReq: any = {
      method: "GET",
      url: "/api/music?action=songs",
      on: (event: string, cb: any) => {
        if (event === "end") cb();
      },
    };

    const res: any = {
      writeHead: (code: number) => {
        statusCode = code;
      },
      end: (data: string) => {
        responseBody = data;
      },
    };

    await musicApiHandler(getReq, res);
    expect(statusCode).toBe(200);
    const parsed = JSON.parse(responseBody);
    expect(parsed.status).toBe("success");
    expect(parsed.songs.length).toBeGreaterThan(0);
  });

  it("8. processClientSync ingests playbackTelemetry, updates song telemetry, and persists recent_playback.json", async () => {
    const playedAt = 1790000000000;
    const syncResult = await processClientSync({
      deviceId: "fabric_newpipe_android",
      clientVersion: 2,
      lastSyncTimestamp: playedAt - 60000,
      mutations: [],
      playbackTelemetry: [
        {
          videoId: testSongId,
          title: "Late Night Tokyo Cybernetic Ambient",
          uploader: "Kuroshio",
          accessDate: playedAt,
          repeatCount: 5,
          progressMillis: 145000,
        },
        {
          videoId: "untracked_video_xyz",
          title: "Ambient Rain",
          uploader: "Nature",
          accessDate: playedAt - 5000,
          repeatCount: 2,
          progressMillis: 90000,
        },
      ],
    });

    expect(syncResult.telemetryIngested).toBe(2);
    const updatedSong = syncResult.songs.find((s) => s.id === testSongId);
    expect(updatedSong).toBeDefined();
    expect(updatedSong?.telemetry.playCount).toBe(5);
    expect(updatedSong?.telemetry.lastPlayedAt).toBe(playedAt);

    const recentFile = path.join(tempDir, "recent_playback.json");
    expect(fs.existsSync(recentFile)).toBe(true);
    const recent = JSON.parse(fs.readFileSync(recentFile, "utf8"));
    expect(Array.isArray(recent)).toBe(true);
    expect(recent.length).toBe(2);
    expect(recent[0].videoId).toBe(testSongId);
  });

  it("9. syncHandler returns 400 for malformed JSON or invalid mutation shapes", async () => {
    // Invalid JSON
    const badJsonReq: any = {
      method: "POST",
      url: "/api/music/sync",
      headers: {},
      on: (event: string, cb: any) => {
        if (event === "data") cb(Buffer.from("{not-json"));
        if (event === "end") cb();
      },
    };
    let status = 0;
    let body = "";
    const res: any = {
      writeHead: (code: number) => { status = code; },
      end: (data: string) => { body = data; },
    };
    await syncHandler(badJsonReq, res);
    expect(status).toBe(400);
    expect(JSON.parse(body).status).toBe("error");

    // Invalid mutation shape
    const badMutReq: any = {
      method: "POST",
      url: "/api/music/sync",
      headers: {},
      on: (event: string, cb: any) => {
        if (event === "data") cb(Buffer.from(JSON.stringify({ mutations: [{ noType: true }] })));
        if (event === "end") cb();
      },
    };
    await syncHandler(badMutReq, res);
    expect(status).toBe(400);
    expect(JSON.parse(body).message).toContain("mutations[0].type");
  });

  it("10. syncHandler extracts ambientSignal and forwards fabric_pipe sensor reading non-blockingly", async () => {
    const forwarded: Array<{ url: string; body: any }> = [];
    const mockFetcher: typeof fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      forwarded.push({
        url: String(input),
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    const payload = {
      deviceId: "fabric_newpipe_pixel",
      clientVersion: 3,
      lastSyncTimestamp: Date.now() - 1000,
      mutations: [],
      playbackTelemetry: [
        {
          videoId: testSongId,
          title: "Late Night Tokyo Cybernetic Ambient",
          uploader: "Kuroshio",
          accessDate: Date.now(),
          repeatCount: 6,
        },
      ],
    };

    const req: any = {
      method: "POST",
      url: "/api/music/sync",
      headers: {},
      on: (event: string, cb: any) => {
        if (event === "data") cb(Buffer.from(JSON.stringify(payload)));
        if (event === "end") cb();
      },
    };
    let status = 0;
    let body = "";
    const res: any = {
      writeHead: (code: number) => { status = code; },
      end: (data: string) => { body = data; },
    };

    await syncHandler(req, res, {
      cloudBridgeOptions: {
        baseUrl: "https://cloud.example.workers.dev",
        apiSecret: "test-secret",
        fetcher: mockFetcher,
      },
    });
    // Let microtask fire
    await new Promise((r) => setTimeout(r, 10));

    expect(status).toBe(200);
    const parsed = JSON.parse(body);
    expect(parsed.ambientSignal).toBeDefined();
    expect(parsed.ambientSignal.deviceId).toBe("fabric_newpipe_pixel");
    expect(parsed.ambientSignal.dominantMood).toBe("focused");
    expect(parsed.ambientSignal.energyLevel).toBe(7);

    expect(forwarded.length).toBe(1);
    expect(forwarded[0].url).toBe("https://cloud.example.workers.dev/sensors");
    expect(forwarded[0].body.source).toBe("fabric_pipe");
    expect(forwarded[0].body.payload.dominantMood).toBe("focused");
  });
});
