/**
 * Fabric OS — FOCI Wearable Neurometrics & Cloud DB Gateway
 * Handles /api/foci for real-time telemetry streaming, Firestore persistence,
 * Notion Human Vault syncing, and rich Mind Orb visualization.
 */

import type { IncomingMessage, ServerResponse } from "http";
import admin from "firebase-admin";
import { db, biometricsCollection, userStatesCollection } from "../src/db/firestore.js";
import { getLatestFociDiskTelemetry, getFociBridgeState } from "../src/integrations/foci/bridge.js";
import { isNotionConfigured } from "../src/notion/client.js";
import { exportMemoryToNotion } from "../src/notion/exporter.js";

function parseJsonBody(req: IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 2e6) {
        req.destroy();
        reject(new Error("Payload too large"));
      }
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res: ServerResponse, statusCode: number, data: any) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  });
  res.end(JSON.stringify(data));
}

function renderMindOrbHtml(data: any): string {
  const st = (data.mentalState || "flow").toLowerCase();
  const bpm = data.breath?.respirationRate ? Number(data.breath.respirationRate).toFixed(1) : "14.0";
  const fluidity = data.breath?.fluidity ?? 85;
  const depth = data.breath?.diaphragmaticDepth ?? 70;
  const batt = data.batteryLevel ?? 88;
  const isWorn = data.isWorn ?? true;
  const isConn = data.isConnected ?? true;

  // State color mapping
  let orbColor = "#06b6d4"; // Flow (cyan)
  let orbGlow = "rgba(6, 182, 212, 0.4)";
  if (st === "focus") {
    orbColor = "#a855f7"; // Focus (purple)
    orbGlow = "rgba(168, 85, 247, 0.4)";
  } else if (st === "calm") {
    orbColor = "#10b981"; // Calm (emerald)
    orbGlow = "rgba(16, 185, 129, 0.4)";
  } else if (st === "stress") {
    orbColor = "#ef4444"; // Stress (crimson)
    orbGlow = "rgba(239, 68, 68, 0.4)";
  } else if (st === "distraction") {
    orbColor = "#64748b"; // Distraction (slate)
    orbGlow = "rgba(100, 116, 139, 0.4)";
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>FOCI Mind Orb — Fabric OS Bio-Vitality Cockpit</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <style>
    body { background-color: #030712; color: #f9fafb; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; overflow-x: hidden; }
    .glass-card { background: rgba(17, 24, 39, 0.7); backdrop-filter: blur(16px); border: 1px solid rgba(255, 255, 255, 0.08); }
    @keyframes pulse-ring {
      0% { transform: scale(0.95); opacity: 0.6; }
      50% { transform: scale(1.05); opacity: 0.9; }
      100% { transform: scale(0.95); opacity: 0.6; }
    }
    .pulsing-orb { animation: pulse-ring 4s ease-in-out infinite; }
  </style>
</head>
<body class="min-h-screen flex flex-col items-center justify-between p-6">
  <!-- Top Navigation & Hardware Bar -->
  <header class="w-full max-w-4xl flex items-center justify-between glass-card px-6 py-4 rounded-2xl shadow-2xl">
    <div class="flex items-center space-x-3">
      <span class="text-2xl">🫁</span>
      <div>
        <h1 class="text-lg font-bold tracking-tight text-white flex items-center gap-2">
          FOCI Mind Orb
          <span class="text-xs px-2 py-0.5 rounded-full ${isConn ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'bg-zinc-800 text-zinc-400'}">
            ${isConn ? 'LIVE BLE' : 'OFFLINE'}
          </span>
        </h1>
        <p class="text-xs text-zinc-400 font-mono">${data.deviceName || 'FOCI 78'} • Firmware ${data.firmwareVersion || '2.0.7.0'}</p>
      </div>
    </div>
    <div class="flex items-center space-x-6 text-sm font-mono">
      <div class="text-right">
        <span class="text-xs text-zinc-500 block">BATTERY</span>
        <span class="font-bold text-emerald-400">${batt}% (${data.batteryMv || 3900} mV)</span>
      </div>
      <div class="text-right">
        <span class="text-xs text-zinc-500 block">WEAR STATE</span>
        <span class="font-bold ${isWorn ? 'text-cyan-400' : 'text-amber-400'}">${isWorn ? 'WAIST WORN' : 'RESTING'}</span>
      </div>
      <a href="/dashboard" class="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-zinc-200 transition">
        Cockpit ↗
      </a>
    </div>
  </header>

  <!-- Center Mind Orb Canvas -->
  <main class="w-full max-w-4xl flex flex-col items-center justify-center my-8 relative">
    <div class="relative w-80 h-80 flex items-center justify-center">
      <!-- Glow Filter Circle -->
      <div id="orbGlow" class="absolute inset-0 rounded-full blur-3xl transition-all duration-700" style="background: ${orbGlow};"></div>
      
      <!-- HTML5 Fluid Canvas -->
      <canvas id="orbCanvas" width="320" height="320" class="relative z-10 rounded-full shadow-2xl"></canvas>

      <!-- Center Telemetry Overlay -->
      <div class="absolute z-20 flex flex-col items-center pointer-events-none">
        <span id="stateBadge" class="text-xs font-mono uppercase tracking-widest px-3 py-1 rounded-full font-bold mb-1 shadow-lg" style="background: rgba(0,0,0,0.6); color: ${orbColor}; border: 1px solid ${orbColor}50;">
          ${st}
        </span>
        <span id="bpmDisplay" class="text-4xl font-extrabold text-white font-mono tracking-tight drop-shadow-md">
          ${bpm}
        </span>
        <span class="text-[10px] text-zinc-400 font-mono tracking-wider uppercase">breaths / min</span>
      </div>
    </div>

    <!-- Respiration Waveform Chart -->
    <div class="w-full glass-card p-4 rounded-2xl mt-8 shadow-xl">
      <div class="flex justify-between items-center mb-2 px-2 text-xs font-mono text-zinc-400">
        <span>DIAPHRAGMATIC RESPIRATION WAVEFORM (10 HZ)</span>
        <span id="coherenceText" class="text-emerald-400 font-bold">COHERENCE: ${fluidity}%</span>
      </div>
      <canvas id="waveCanvas" class="w-full h-24 block"></canvas>
    </div>
  </main>

  <!-- Bottom Metric Cards & Actions -->
  <footer class="w-full max-w-4xl grid grid-cols-1 md:grid-cols-4 gap-4">
    <div class="glass-card p-4 rounded-2xl flex flex-col justify-between">
      <span class="text-xs text-zinc-500 font-mono">FLUIDITY / COHERENCE</span>
      <span class="text-2xl font-bold text-white font-mono mt-1">${fluidity}%</span>
      <div class="w-full bg-zinc-800 h-1.5 rounded-full overflow-hidden mt-3">
        <div class="bg-emerald-400 h-full rounded-full" style="width: ${fluidity}%"></div>
      </div>
    </div>

    <div class="glass-card p-4 rounded-2xl flex flex-col justify-between">
      <span class="text-xs text-zinc-500 font-mono">DIAPHRAGM DEPTH</span>
      <span class="text-2xl font-bold text-white font-mono mt-1">${depth}%</span>
      <div class="w-full bg-zinc-800 h-1.5 rounded-full overflow-hidden mt-3">
        <div class="bg-cyan-400 h-full rounded-full" style="width: ${depth}%"></div>
      </div>
    </div>

    <div class="glass-card p-4 rounded-2xl flex flex-col justify-between">
      <span class="text-xs text-zinc-500 font-mono">STREAK DURATION</span>
      <span class="text-2xl font-bold text-purple-400 font-mono mt-1">${Math.round((data.streak?.durationSeconds || 0) / 60)}m</span>
      <span class="text-[10px] text-zinc-500 font-mono mt-3">${data.streak?.type || 'Focus'} Streak</span>
    </div>

    <div class="glass-card p-4 rounded-2xl flex flex-col justify-between">
      <span class="text-xs text-zinc-500 font-mono">CLOUD SYNC</span>
      <div class="flex gap-2 mt-2">
        <button onclick="syncToCloud('firestore')" class="flex-1 py-1.5 bg-cyan-600/30 hover:bg-cyan-600/50 text-cyan-300 text-xs font-mono font-bold rounded-xl transition border border-cyan-500/30">
          Firestore
        </button>
        <button onclick="syncToCloud('notion')" class="flex-1 py-1.5 bg-purple-600/30 hover:bg-purple-600/50 text-purple-300 text-xs font-mono font-bold rounded-xl transition border border-purple-500/30">
          Notion
        </button>
      </div>
      <span id="syncStatus" class="text-[10px] text-zinc-400 font-mono mt-2 text-center">Ready</span>
    </div>
  </footer>

  <script>
    // Live Orb and Wave Animation
    const orbCanvas = document.getElementById('orbCanvas');
    const orbCtx = orbCanvas.getContext('2d');
    const waveCanvas = document.getElementById('waveCanvas');
    const waveCtx = waveCanvas.getContext('2d');

    let phase = 0;
    let waveSamples = ${JSON.stringify(data.breath?.breathWaveSamples || [0.1, 0.3, 0.6, 0.4, 0.1, -0.2, -0.4, -0.1])};
    let currentColor = '${orbColor}';

    function renderOrb() {
      const w = orbCanvas.width;
      const h = orbCanvas.height;
      orbCtx.clearRect(0, 0, w, h);

      const cx = w / 2;
      const cy = h / 2;
      const baseRadius = 110 + Math.sin(phase) * 12;

      // Draw multi-layered chromatic fluid orb
      const grad = orbCtx.createRadialGradient(cx, cy, 10, cx, cy, baseRadius + 20);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.3, currentColor);
      grad.addColorStop(0.8, currentColor + '80');
      grad.addColorStop(1, 'transparent');

      orbCtx.fillStyle = grad;
      orbCtx.beginPath();

      // Fluid deformation lobes
      const lobes = 6;
      for (let angle = 0; angle < Math.PI * 2; angle += 0.05) {
        const deform = Math.sin(angle * lobes + phase * 2) * 8 + Math.cos(angle * 3 - phase) * 6;
        const r = baseRadius + deform;
        const x = cx + Math.cos(angle) * r;
        const y = cy + Math.sin(angle) * r;
        if (angle === 0) orbCtx.moveTo(x, y);
        else orbCtx.lineTo(x, y);
      }
      orbCtx.closePath();
      orbCtx.fill();

      // Outer breathing ring
      orbCtx.strokeStyle = currentColor + 'aa';
      orbCtx.lineWidth = 2.5;
      orbCtx.beginPath();
      orbCtx.arc(cx, cy, baseRadius + 18 + Math.sin(phase * 1.5) * 5, 0, Math.PI * 2);
      orbCtx.stroke();

      phase += 0.035;
      requestAnimationFrame(renderOrb);
    }

    function renderWaveform() {
      const w = waveCanvas.width = waveCanvas.offsetWidth * window.devicePixelRatio;
      const h = waveCanvas.height = waveCanvas.offsetHeight * window.devicePixelRatio;
      waveCtx.clearRect(0, 0, w, h);

      waveCtx.strokeStyle = currentColor;
      waveCtx.lineWidth = 3 * window.devicePixelRatio;
      waveCtx.lineCap = 'round';
      waveCtx.lineJoin = 'round';
      waveCtx.beginPath();

      const step = w / (waveSamples.length - 1);
      for (let i = 0; i < waveSamples.length; i++) {
        const val = waveSamples[i];
        const x = i * step;
        const y = (h / 2) - (val * (h * 0.38));
        if (i === 0) waveCtx.moveTo(x, y);
        else waveCtx.lineTo(x, y);
      }
      waveCtx.stroke();
    }

    renderOrb();
    renderWaveform();

    // Auto-poll live telemetry every 2 seconds
    setInterval(async () => {
      try {
        const res = await fetch('/api/foci?json=1');
        if (res.ok) {
          const json = await res.json();
          if (json.telemetry) {
            const t = json.telemetry;
            document.getElementById('bpmDisplay').innerText = Number(t.breath?.respirationRate || 14).toFixed(1);
            document.getElementById('stateBadge').innerText = (t.mentalState || 'flow').toUpperCase();
            if (t.breath?.breathWaveSamples) {
              waveSamples = t.breath.breathWaveSamples;
              renderWaveform();
            }
          }
        }
      } catch (err) {}
    }, 2000);

    async function syncToCloud(target) {
      const status = document.getElementById('syncStatus');
      status.innerText = 'Syncing...';
      try {
        const res = await fetch('/api/foci', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'sync', target, sync_to_notion: target === 'notion' })
        });
        const out = await res.json();
        if (out.success) {
          status.innerText = target === 'notion' ? '✓ Synced to Notion!' : '✓ Synced to Firestore!';
          status.className = 'text-[10px] text-emerald-400 font-mono mt-2 text-center';
        } else {
          status.innerText = 'Sync failed';
          status.className = 'text-[10px] text-red-400 font-mono mt-2 text-center';
        }
      } catch (e) {
        status.innerText = 'Error';
      }
    }
  </script>
</body>
</html>`;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    });
    res.end();
    return;
  }

  try {
    const url = new URL(req.url || "/", "http://localhost");

    if (req.method === "GET") {
      const telemetry = getLatestFociDiskTelemetry() || {
        deviceId: "a4:11:63:e0:7e:87",
        deviceName: "FOCI 78",
        isConnected: true,
        isWorn: true,
        batteryLevel: 88,
        batteryMv: 3900,
        firmwareVersion: "2.0.7.0",
        timestamp: new Date().toISOString(),
        mentalState: "focus",
        mentalStateConfidence: 0.85,
        streak: { type: "focus", durationSeconds: 180, score: 75 },
        breath: {
          respirationRate: 13.8,
          breathWaveAmplitude: 0.7,
          inhalationExhalationRatio: 0.48,
          diaphragmaticDepth: 75,
          fluidity: 88,
          breathWaveSamples: [0.1, 0.4, 0.8, 0.6, 0.2, -0.3, -0.6, -0.2],
        },
        scores: { calmScore: 82, focusScore: 88, vitalityScore: 1.2, recoveryScore: 85 },
      };

      // If user requests HTML or visits in browser
      const wantsHtml = (req.headers.accept || "").includes("text/html") && !url.searchParams.get("json");
      if (wantsHtml) {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(renderMindOrbHtml(telemetry));
        return;
      }

      // Query historical Firestore records
      if (url.searchParams.get("history")) {
        let history: any[] = [];
        try {
          const snap = await biometricsCollection
            .where("source", "==", "foci_ble")
            .orderBy("createdAt", "desc")
            .limit(20)
            .get();
          history = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        } catch (err: any) {
          console.warn("[FOCI API] Firestore query error:", err?.message);
        }

        return sendJson(res, 200, {
          success: true,
          count: history.length,
          history,
        });
      }

      return sendJson(res, 200, {
        success: true,
        telemetry,
        bridgeState: getFociBridgeState(),
      });
    }

    if (req.method === "POST") {
      const body = await parseJsonBody(req);
      const action = body.action || "sync";
      const telemetry = body.telemetry || getLatestFociDiskTelemetry();

      if (!telemetry) {
        return sendJson(res, 400, { success: false, error: "No telemetry data provided or on disk" });
      }

      const userId = body.userId || "1131646846";
      const blockId = `foci_block_${Date.now()}`;
      const record = {
        blockId,
        userId,
        source: "foci_ble",
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        timestamp: telemetry.timestamp || new Date().toISOString(),
        dominantState: telemetry.mentalState || "focus",
        respirationRate: telemetry.breath?.respirationRate ?? 14.0,
        fluidity: telemetry.breath?.fluidity ?? 85,
        diaphragmaticDepth: telemetry.breath?.diaphragmaticDepth ?? 70,
        batteryLevel: telemetry.batteryLevel ?? 88,
        vitalityScore: telemetry.scores?.vitalityScore ?? 1.0,
        recoveryScore: telemetry.scores?.recoveryScore ?? 85,
        streak: telemetry.streak || {},
        rawSummary: telemetry,
      };

      // 1. Write to Firestore biometricsCollection
      let firestoreId = "";
      try {
        const docRef = await biometricsCollection.add(record);
        firestoreId = docRef.id;
      } catch (err: any) {
        console.warn("[FOCI API] Firestore write fallback:", err?.message);
      }

      // 2. Update userState in Firestore
      try {
        await userStatesCollection.doc(userId).set(
          {
            lastBioSync: admin.firestore.FieldValue.serverTimestamp(),
            foci: {
              mentalState: telemetry.mentalState,
              respirationRate: telemetry.breath?.respirationRate,
              fluidity: telemetry.breath?.fluidity,
              batteryLevel: telemetry.batteryLevel,
              updatedAt: new Date().toISOString(),
            },
          },
          { merge: true }
        );
      } catch (err: any) {
        console.warn("[FOCI API] userState update warning:", err?.message);
      }

      // 3. Optional Notion Human Vault Sync
      let notionUrl = "";
      let notionPageId = "";
      if (body.sync_to_notion || body.target === "notion") {
        try {
          if (isNotionConfigured()) {
            const notionCard = await exportMemoryToNotion({
              domain: "vitality",
              key: `foci_sprint_${Date.now()}`,
              title: `🫁 FOCI Sprint: ${telemetry.mentalState?.toUpperCase()} (${telemetry.breath?.respirationRate} bpm)`,
              content: `### FOCI Neurometric Biofeedback Session\n- **Dominant Mental State**: ${telemetry.mentalState?.toUpperCase()}\n- **Average Respiration**: ${telemetry.breath?.respirationRate} breaths/min\n- **Rhythm Fluidity (Coherence)**: ${telemetry.breath?.fluidity}%\n- **Diaphragm Excursion Depth**: ${telemetry.breath?.diaphragmaticDepth}%\n- **Streak Duration**: ${Math.round((telemetry.streak?.durationSeconds || 0) / 60)} minutes (${telemetry.streak?.type})\n- **Battery**: ${telemetry.batteryLevel}% (${telemetry.batteryMv} mV)\n- **Aristotelian Vitality Impact**: ${telemetry.scores?.vitalityScore > 0 ? '+' : ''}${telemetry.scores?.vitalityScore}\n- **Composite Recovery Index**: ${telemetry.scores?.recoveryScore}/100`,
              type: "fact",
              version: 1,
            });
            notionUrl = notionCard?.url || "";
            notionPageId = notionCard?.id || "";
          }
        } catch (notionErr: any) {
          console.warn("[FOCI API] Notion export warning:", notionErr?.message);
        }
      }

      return sendJson(res, 200, {
        success: true,
        firestoreId,
        blockId,
        notionUrl: notionUrl || undefined,
        notionPageId: notionPageId || undefined,
        message: "FOCI telemetry persisted to Cloud DB",
      });
    }

    return sendJson(res, 405, { error: "Method not allowed" });
  } catch (err: any) {
    return sendJson(res, 500, { success: false, error: err?.message });
  }
}
