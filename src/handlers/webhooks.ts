// Consolidated Ingress Webhook Handlers
import type { IncomingMessage, ServerResponse } from "http";
import { Bot } from "grammy";
import { config } from "../config/env.js";
import { ingestBiometricPayload } from "../services/wearables.js";
import { ingestFociTelemetry, getFociBridgeState } from "../integrations/foci/bridge.js";
import { decodeFociPacket } from "../integrations/foci/protocol.js";
import type { FociTelemetryPacket } from "../integrations/foci/types.js";
import { forwardSensorReading } from "../services/cloud-bridge.js";
import { recordHumanSignal } from "../services/copilot.js";

const bot = new Bot(config.telegramToken);

/**
 * Safely parses the HTTP request body whether incoming as pre-parsed or stream.
 */
async function parseBody(req: IncomingMessage): Promise<any> {
  if ((req as any).body) {
    if (typeof (req as any).body === "object") {
      return (req as any).body;
    }
    try {
      return JSON.parse((req as any).body);
    } catch {
      return {};
    }
  }

  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        // Fallback for form-urlencoded payload= format
        try {
          const params = new URLSearchParams(raw);
          const payloadStr = params.get("payload");
          if (payloadStr) {
            return resolve(JSON.parse(payloadStr));
          }
        } catch {}
        resolve({});
      }
    });
    req.on("error", reject);
  });
}

export async function healthHandler(
  req: IncomingMessage & {
    method?: string;
    url?: string;
    headers: Record<string, string | string[] | undefined>;
  },
  res: ServerResponse
) {
  // 1. Health check & setup info for GET requests
  if (req.method === "GET") {
    const fociState = getFociBridgeState();
    res.setHeader("Content-Type", "application/json");
    res.statusCode = 200;
    res.end(
      JSON.stringify({
        status: "ok",
        platform: "The Fabric: 4F Meta-OS",
        service: "Wearables & Biometric Telemetry Ingress Active",
        endpoint: "/api/webhooks/health",
        foci: fociState,
        supportedSources: [
          "FOCI Wearable BLE Bridge (TinyLogics Diaphragmatic Breath & Focus)",
          "Apple Watch (Health Auto Export)",
          "iOS Shortcuts (HealthKit)",
          "Whoop 4.0 Developer API",
          "Garmin Connect / Zepp OS / Amazfit",
          "Oura Ring",
          "Generic JSON biometrics",
        ],
        timestamp: new Date().toISOString(),
      })
    );
    return;
  }

  if (req.method !== "POST") {
    res.statusCode = 405;
    res.end("Method Not Allowed");
    return;
  }

  try {
    const rawUrl = req.url || "";
    const parsedUrl = new URL(rawUrl, "http://localhost");
    const queryUserId = parsedUrl.searchParams.get("userId") || parsedUrl.searchParams.get("user_id");
    const queryToken = parsedUrl.searchParams.get("token");

    const headerToken = (
      req.headers["x-fabric-token"] ||
      (typeof req.headers["authorization"] === "string"
        ? req.headers["authorization"].replace(/^Bearer\s+/i, "")
        : undefined)
    ) as string | undefined;

    const headerUserId = req.headers["x-user-id"] as string | undefined;

    // Optional secret verification if configured
    const expectedSecret = process.env.FABRIC_WEBHOOK_SECRET || process.env.FABRIC_TOKEN;
    if (expectedSecret) {
      const providedToken = headerToken || queryToken;
      if (!providedToken || providedToken !== expectedSecret) {
        res.setHeader("Content-Type", "application/json");
        res.statusCode = 401;
        res.end(JSON.stringify({ status: "error", error: "Unauthorized: Invalid x-fabric-token" }));
        return;
      }
    }

    const payload = await parseBody(req);

    // Resolve target userId
    const targetUserId =
      queryUserId ||
      headerUserId ||
      payload.userId ||
      payload.user_id ||
      config.telegramUserId;

    // Check if source is FOCI Wearable BLE
    const sourceParam = parsedUrl.searchParams.get("source") || payload.source;
    if (sourceParam === "foci" || payload.mentalState || (payload.rawHex && payload.rawHex.length >= 24)) {
      const packet: FociTelemetryPacket = payload.rawHex
        ? decodeFociPacket(payload.rawHex, payload.deviceId || "FOCI-BLE")
        : (payload as FociTelemetryPacket);

      const result = await ingestFociTelemetry(packet, targetUserId);
      forwardSensorReading({
        source: "foci",
        payload: {
          mentalState: packet.mentalState,
          respirationRate: packet.breath?.respirationRate,
          alertTriggered: result.alertTriggered,
          dominantBlockState: result.blockFlushed?.dominantState,
        },
        ttlMinutes: 120,
      }).catch(() => {});

      res.setHeader("Content-Type", "application/json");
      res.statusCode = 200;
      res.end(
        JSON.stringify({
          status: "ok",
          source: "foci",
          ingested: true,
          mentalState: packet.mentalState,
          respirationRate: packet.breath?.respirationRate,
          alertTriggered: result.alertTriggered,
          blockFlushed: !!result.blockFlushed,
          dominantBlockState: result.blockFlushed?.dominantState,
          timestamp: new Date().toISOString(),
        })
      );
      return;
    }

    // Ingest into Biometric Engine
    const snapshot = await ingestBiometricPayload(targetUserId, payload);
    forwardSensorReading({
      source: "biometrics",
      payload: {
        source: snapshot.source,
        recoveryScore: snapshot.recovery?.score,
        sleepHours: snapshot.sleep?.totalHours,
        hrvMs: snapshot.hrv?.value,
        restingHr: snapshot.heartRate?.resting,
        respirationRate: snapshot.respirationRate,
      },
      ttlMinutes: 720,
    }).catch(() => {});

    // Format metrics for notification
    const recoveryScore = snapshot.recovery?.score ?? 70;
    const sleepHours = snapshot.sleep?.totalHours ?? 0;
    const hrvMs = snapshot.hrv?.value ?? 0;

    const recoveryStr = snapshot.recovery?.score !== undefined ? `${snapshot.recovery.score}%` : "N/A";
    const sleepStr = snapshot.sleep?.totalHours !== undefined ? `${snapshot.sleep.totalHours}h` : "N/A";
    const hrvStr = snapshot.hrv?.value !== undefined ? `${snapshot.hrv.value}ms` : "N/A";

    const notification =
      `🧬 *Biometric Sync Captured:* Recovery ${recoveryStr}, Sleep ${sleepStr}, HRV ${hrvStr}\n\n` +
      `• 🔋 *Readiness Score:* ${recoveryScore}% (${snapshot.recovery?.readinessCategory || "tracked"})\n` +
      `• 💤 *Sleep Duration:* ${sleepHours > 0 ? `${sleepHours}h` : "N/A"}` +
      (snapshot.sleep?.efficiencyPercent ? ` (${snapshot.sleep.efficiencyPercent}% efficiency)` : "") +
      (snapshot.sleep?.deepSleepHours || snapshot.sleep?.remSleepHours
        ? `\n  - Deep: ${snapshot.sleep.deepSleepHours || 0}h | REM: ${snapshot.sleep.remSleepHours || 0}h`
        : "") +
      `\n` +
      `• ❤️ *Resting HR:* ${snapshot.heartRate?.resting ? `${snapshot.heartRate.resting} bpm` : "N/A"}\n` +
      `• 🫀 *HRV:* ${hrvMs > 0 ? `${hrvMs}ms` : "N/A"}` +
      (snapshot.hrv?.metric ? ` (${snapshot.hrv.metric})` : "") +
      `\n` +
      (snapshot.respirationRate ? `• 🌬️ *Respiration:* ${snapshot.respirationRate} br/min\n` : "") +
      (snapshot.energy?.activeCalories ? `• ⚡ *Active Energy:* ${snapshot.energy.activeCalories} kcal\n` : "") +
      `• 📱 *Source:* ${snapshot.device?.name || snapshot.source}\n\n` +
      `_Vitality balance updated on Fabric OS._`;

    // Send Telegram alert
    try {
      await bot.api.sendMessage(targetUserId, notification, {
        parse_mode: "Markdown",
      });
    } catch (tgErr) {
      console.error("⚠️ Failed to deliver Telegram biometric notification:", tgErr);
    }

    res.setHeader("Content-Type", "application/json");
    res.statusCode = 200;
    res.end(
      JSON.stringify({
        status: "ok",
        message: "Biometric telemetry successfully ingested",
        snapshot: {
          userId: snapshot.userId,
          date: snapshot.date,
          recovery: snapshot.recovery,
          sleep: snapshot.sleep,
          heartRate: snapshot.heartRate,
          hrv: snapshot.hrv,
          respirationRate: snapshot.respirationRate,
          source: snapshot.source,
        },
      })
    );
  } catch (error) {
    console.error("⚠️ Error processing health webhook:", error);
    res.setHeader("Content-Type", "application/json");
    res.statusCode = 500;
    res.end(
      JSON.stringify({
        status: "error",
        error: error instanceof Error ? error.message : "Internal server error",
      })
    );
  }
}


import { GoogleGenerativeAI } from "@google/generative-ai";
import { db, createTrade } from "../db/firestore.js";
import type { Trade } from "../db/types.js";

const genAI = new GoogleGenerativeAI(config.geminiApiKey);
const model = genAI.getGenerativeModel({ model: config.geminiModel });

/**
 * Estimates focus hours spent based on commit count and timestamp delta.
 */
function calculateEstimatedHours(commits: any[]): number {
  if (commits.length === 0) return 0.5;

  let deltaHours = 0;
  if (commits.length > 1) {
    const timestamps = commits
      .map((c) => (c.timestamp ? new Date(c.timestamp).getTime() : NaN))
      .filter((t) => !isNaN(t))
      .sort((a, b) => a - b);

    if (timestamps.length > 1) {
      const first = timestamps[0];
      const last = timestamps[timestamps.length - 1];
      const diffMs = last - first;
      deltaHours = diffMs / (1000 * 60 * 60);
    }
  }

  // If timestamp delta is between 15m and 8h, use delta + base execution buffer
  if (deltaHours >= 0.25 && deltaHours <= 8) {
    return Math.round((deltaHours + 0.25) * 10) / 10;
  }

  // Fallback heuristic based on commit count:
  // 1 commit = 0.5h, 2 = 0.75h, 3 = 1.0h, etc., capped at 4.0h
  const commitBased = 0.5 + Math.min(3.5, (commits.length - 1) * 0.25);
  return Math.round(commitBased * 10) / 10;
}

/**
 * Finds the primary Telegram user ID from env or Firestore userState.
 */
async function getPrimaryUserId(): Promise<string | null> {
  if (process.env.TELEGRAM_USER_ID) {
    return process.env.TELEGRAM_USER_ID;
  }
  try {
    const snapshot = await db.collection("userState").limit(1).get();
    if (!snapshot.empty) {
      return snapshot.docs[0].id;
    }
  } catch (err) {
    console.error("Error querying userState for primary user:", err);
  }
  return null;
}

export async function githubHandler(
  req: IncomingMessage & { method?: string; headers: Record<string, string | string[] | undefined> },
  res: ServerResponse
) {
  // 1. Health check for GET
  if (req.method === "GET") {
    res.setHeader("Content-Type", "application/json");
    res.statusCode = 200;
    res.end(
      JSON.stringify({
        status: "ok",
        platform: "The Fabric: 4F Meta-OS",
        service: "GitHub Webhook Ingress Active",
        timestamp: new Date().toISOString(),
      })
    );
    return;
  }

  if (req.method !== "POST") {
    res.statusCode = 405;
    res.end("Method Not Allowed");
    return;
  }

  try {
    const payload = await parseBody(req);
    const event = (req.headers["x-github-event"] as string) || "push";

    // Handle Ping event from GitHub Webhook settings
    if (event === "ping") {
      res.setHeader("Content-Type", "application/json");
      res.statusCode = 200;
      res.end(JSON.stringify({ status: "ok", message: "pong" }));
      return;
    }

    const primaryUserId = await getPrimaryUserId();
    const tradeUserId = payload.userId || primaryUserId || "default";

    // Handle Local Git Hook Telemetry
    const isLocalHook =
      payload?.source === "local-git-hook" ||
      req.headers["x-fabric-source"] === "local-git-hook" ||
      Boolean(payload?.commit && !payload?.commits && !payload?.pull_request && !req.headers["x-github-event"]);

    if (isLocalHook) {
      const repoName =
        payload.repository?.name ||
        payload.repository?.full_name ||
        payload.repo ||
        payload.repoName ||
        "Codebase";
      const branch =
        payload.branch ||
        (payload.ref ? payload.ref.replace(/^refs\/heads\//, "") : "main");

      const commit = payload.commit || {};
      const commitHash = commit.id || commit.hash || payload.commitHash || "";
      const commitAuthor =
        commit.author?.name ||
        commit.author?.username ||
        payload.author ||
        "developer";
      const commitMessage =
        commit.message ||
        payload.commitMessage ||
        payload.message ||
        "Commit update";

      const diffStat =
        payload.diff?.stat ||
        payload.diffStat ||
        payload.diff?.shortstat ||
        "Diff stats unavailable";

      let focusHours = 0.5;
      if (typeof payload.focusHours === "number" && !isNaN(payload.focusHours) && payload.focusHours > 0) {
        focusHours = Math.round(payload.focusHours * 10) / 10;
      }

      const prompt = `Analyze this local git commit for repository ${repoName}:
Branch: ${branch}
Author: ${commitAuthor}
Commit: ${commitHash ? commitHash.substring(0, 7) + " - " : ""}${commitMessage}
Diff Summary:
${diffStat}

Summarize: What architectural capability or technical artifact was built? What was learned or solved?
Provide a concise, 1-2 sentence engineering-focused synthesis. No fluff or conversational intro.`;

      let factsYield = "Code implementation and features shipped.";
      try {
        const aiResponse = await model.generateContent(prompt);
        factsYield = aiResponse.response.text().trim().replace(/^["']|["']$/g, "");
      } catch (aiErr) {
        console.error("Gemini local git telemetry analysis error:", aiErr);
        const firstLine = commitMessage.split("\n")[0] || "Updates";
        factsYield = `Shipped commit to ${repoName}: ${firstLine}`;
      }

      const trade: Omit<Trade, "id"> = {
        userId: tradeUserId,
        timestamp: new Date(),
        moduleName: repoName,
        tradeType: "builder",
        focusActualHours: focusHours,
        factsYield,
        fundsCost: 0,
        fundsYield: 0,
        energyDelta: 1,
        tags: ["github", "coding", repoName.toLowerCase()],
        notes: `Local commit ${commitHash ? `(${commitHash.substring(0, 7)})` : ""}: ${(commitMessage.split("\n")[0] || "").slice(0, 100)}`,
      };

      const tradeId = await createTrade(trade);
      recordHumanSignal(tradeUserId, "github_push").catch(() => {});
      forwardSensorReading({
        source: "github",
        payload: {
          event: "local-git-hook",
          repo: repoName,
          branch,
          focusHours,
          factsYield,
        },
        ttlMinutes: 240,
      }).catch(() => {});

      // Notify Telegram
      const targetChatId = payload.userId || primaryUserId;
      if (targetChatId) {
        const cleanMsg = (commitMessage.split("\n")[0] || "").trim();
        const notification = `🐙 Git Telemetry Logged: ${repoName} (${cleanMsg}) (+${focusHours}h Focus | 💡 ${factsYield})`;

        try {
          await bot.api.sendMessage(targetChatId, notification);
        } catch (tgErr) {
          console.error("Failed to deliver Telegram local git telemetry notification:", tgErr);
        }
      }

      res.setHeader("Content-Type", "application/json");
      res.statusCode = 200;
      res.end(
        JSON.stringify({
          status: "ok",
          source: "local-git-hook",
          tradeId,
          repo: repoName,
          branch,
          commitHash,
          focusHours,
          factsYield,
        })
      );
      return;
    }

    // 2. Handle 'push' event
    if (event === "push") {
      const repoName = payload.repository?.name || payload.repository?.full_name || "Codebase";
      const branch = payload.ref ? payload.ref.replace(/^refs\/heads\//, "") : "main";
      const commits = Array.isArray(payload.commits) ? payload.commits : [];

      if (commits.length === 0) {
        res.setHeader("Content-Type", "application/json");
        res.statusCode = 200;
        res.end(
          JSON.stringify({
            status: "ok",
            message: "Push received with no commits to process.",
          })
        );
        return;
      }

      const estimatedHours = calculateEstimatedHours(commits);

      const commitSummary = commits
        .slice(0, 15)
        .map((c: any) => {
          const author = c.author?.name || c.author?.username || "developer";
          const files = [
            ...(c.added || []),
            ...(c.modified || []),
            ...(c.removed || []),
          ].slice(0, 5).join(", ");
          return `- [${author}] ${c.message} (Files: ${files || "unspecified"})`;
        })
        .join("\n");

      const prompt = `Analyze these git commits for repository ${repoName}:
Branch: ${branch}
Commits:
${commitSummary}

Summarize: What architectural capability or technical artifact was built? What was learned or solved?
Provide a concise, 1-2 sentence engineering-focused synthesis. No fluff or conversational intro.`;

      let factsYield = "Code implementation and features shipped.";
      try {
        const aiResponse = await model.generateContent(prompt);
        factsYield = aiResponse.response.text().trim().replace(/^["']|["']$/g, "");
      } catch (aiErr) {
        console.error("Gemini commit analysis error:", aiErr);
        factsYield = `Shipped ${commits.length} commit(s) to ${repoName}: ${commits[0]?.message || "Updates"}`;
      }

      const trade: Omit<Trade, "id"> = {
        userId: tradeUserId,
        timestamp: new Date(),
        moduleName: repoName,
        tradeType: "builder",
        focusActualHours: estimatedHours,
        factsYield,
        fundsCost: 0,
        fundsYield: 0,
        energyDelta: 1, // Sense of completion
        tags: ["github", "coding", repoName.toLowerCase()],
        notes: `Pushed ${commits.length} commit(s) to branch ${branch}`,
      };

      const tradeId = await createTrade(trade);
      recordHumanSignal(tradeUserId, "github_push").catch(() => {});
      forwardSensorReading({
        source: "github",
        payload: {
          event: "push",
          repo: repoName,
          branch,
          commitsProcessed: commits.length,
          focusHours: estimatedHours,
          factsYield,
        },
        ttlMinutes: 240,
      }).catch(() => {});

      // Telegram notification
      if (primaryUserId) {
        const firstMsg = (commits[0]?.message?.split("\n")[0] || "Updates").trim();
        const notification = `🐙 Git Telemetry Logged: ${repoName} (${firstMsg}) (+${estimatedHours}h Focus | 💡 ${factsYield})`;

        try {
          await bot.api.sendMessage(primaryUserId, notification);
        } catch (tgErr) {
          console.error("Failed to deliver Telegram notification:", tgErr);
        }
      }

      res.setHeader("Content-Type", "application/json");
      res.statusCode = 200;
      res.end(
        JSON.stringify({
          status: "ok",
          event: "push",
          tradeId,
          repo: repoName,
          branch,
          commitsProcessed: commits.length,
          focusHours: estimatedHours,
        })
      );
      return;
    }

    // 3. Handle 'pull_request' event
    if (event === "pull_request") {
      const repoName = payload.repository?.name || payload.repository?.full_name || "Codebase";
      const pr = payload.pull_request;
      const action = payload.action;

      if (!pr) {
        res.setHeader("Content-Type", "application/json");
        res.statusCode = 200;
        res.end(JSON.stringify({ status: "ok", message: "PR event received without PR payload." }));
        return;
      }

      const isMerged = action === "closed" && pr.merged;
      const isOpened = action === "opened";

      // Process opened, synchronize, or merged pull requests
      if (!isMerged && !isOpened && action !== "synchronize") {
        res.setHeader("Content-Type", "application/json");
        res.statusCode = 200;
        res.end(JSON.stringify({ status: "ok", message: `PR action '${action}' acknowledged.` }));
        return;
      }

      const branch = `${pr.head?.ref || "feature"} -> ${pr.base?.ref || "main"}`;
      const estimatedHours = Math.max(0.5, Math.min(4.0, Math.round(((pr.commits || 1) * 0.5) * 10) / 10));

      const prompt = `Analyze this Pull Request for repository ${repoName}:
PR #${pr.number}: ${pr.title}
Action: ${isMerged ? "Merged" : action}
Description:
${pr.body || "No description provided."}
Files changed: ${pr.changed_files || "unknown"}

Summarize: What architectural capability or technical artifact was built? What was learned or solved?
Provide a concise, 1-2 sentence engineering-focused synthesis. No fluff.`;

      let factsYield = `PR #${pr.number}: ${pr.title}`;
      try {
        const aiResponse = await model.generateContent(prompt);
        factsYield = aiResponse.response.text().trim().replace(/^["']|["']$/g, "");
      } catch (aiErr) {
        console.error("Gemini PR analysis error:", aiErr);
      }

      const trade: Omit<Trade, "id"> = {
        userId: tradeUserId,
        timestamp: new Date(),
        moduleName: repoName,
        tradeType: "builder",
        focusActualHours: estimatedHours,
        factsYield,
        fundsCost: 0,
        fundsYield: 0,
        energyDelta: 1,
        tags: ["github", "coding", repoName.toLowerCase(), "pull-request"],
        notes: `PR #${pr.number} (${action}) by ${pr.user?.login || "user"}`,
      };

      const tradeId = await createTrade(trade);
      recordHumanSignal(tradeUserId, "github_pr").catch(() => {});
      forwardSensorReading({
        source: "github",
        payload: {
          event: "pull_request",
          repo: repoName,
          prNumber: pr.number,
          action,
          focusHours: estimatedHours,
          factsYield,
        },
        ttlMinutes: 240,
      }).catch(() => {});

      if (primaryUserId) {
        const actionLabel = isMerged ? "Merged" : action;
        const notification = `🐙 Git Telemetry Logged: ${repoName} (PR #${pr.number} [${actionLabel}]: ${pr.title}) (+${estimatedHours}h Focus | 💡 ${factsYield})`;

        try {
          await bot.api.sendMessage(primaryUserId, notification);
        } catch (tgErr) {
          console.error("Failed to deliver Telegram PR notification:", tgErr);
        }
      }

      res.setHeader("Content-Type", "application/json");
      res.statusCode = 200;
      res.end(
        JSON.stringify({
          status: "ok",
          event: "pull_request",
          tradeId,
          repo: repoName,
          prNumber: pr.number,
          action,
        })
      );
      return;
    }

    // Default response for other GitHub events
    res.setHeader("Content-Type", "application/json");
    res.statusCode = 200;
    res.end(
      JSON.stringify({
        status: "ok",
        message: `GitHub event '${event}' received and acknowledged.`,
      })
    );
  } catch (error) {
    console.error("GitHub webhook error:", error);
    res.setHeader("Content-Type", "application/json");
    res.statusCode = 500;
    res.end(
      JSON.stringify({
        status: "error",
        error: error instanceof Error ? error.message : "Unknown error",
      })
    );
  }
}

