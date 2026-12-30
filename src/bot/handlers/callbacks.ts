import type { Context } from "grammy";
import { InlineKeyboard, InputFile } from "grammy";
import { exportClusterToNotebookLM, exportMasterHeuristicsToNotebookLM, getIITMGrokkingBundles } from "../../integrations/notebooklm/exporter.js";
import { getOrLoadGraph } from "../../graph/query.js";
import {
  loadQuestionBank,
  formatQuestionCard,
  handlePrep,
  recordPrepAnswer,
  getUserScore,
  resetUserScore,
  formatScoreMessage,
  handlePrepNotebookLMUpload,
  checkAnswer,
  getSubjectAlias,
  getDeckDisplayTitle,
} from "../commands/prep.js";
import { defaultStudyDeckRegistry } from "../../modules/study-decks/registry.js";
import { handleBalance } from "../commands/balance.js";
import { handleSettle } from "../commands/settle.js";
import { handlePlugins } from "../commands/plugins.js";
import { handleBriefing } from "../commands/briefing.js";
import { handleConsolidate } from "../commands/consolidation.js";
import { executeSimulation } from "../commands/simulate.js";
import { handleSentinel } from "../commands/sentinel.js";
import { handleDsa } from "../commands/dsa.js";
import { handleSidequest } from "../commands/sidequest.js";
import {
  handlePhone,
  formatPhoneCard,
  formatDisconnectedMessage,
} from "../commands/phone.js";
import {
  getActiveDevice,
  getDeviceStatsSummary,
  triggerDnd,
} from "../../services/telemetry-adb.js";
import { swapDomain } from "../../domains/manager.js";
import { installPlugin, uninstallPlugin, swapPlugin } from "../../plugins/manager.js";
import { unlockGoal, getUserState, findKnowledgeItem } from "../../db/firestore.js";
import { setActiveReflectionSession, handleReflexion } from "../commands/reflect.js";
import { exportPortfolioToNotion, isNotionConfigured } from "../../notion/exporter.js";
import { handleHeartbeat } from "../commands/heartbeat.js";
import { handleGold } from "../commands/gold.js";
import { handleDomain } from "../commands/domain.js";
import { getLatestCouncilSession } from "../commands/council.js";
import { handleHealth, formatBiometricCard, formatSetupGuide } from "../commands/health.js";
import {
  handleFociStatus,
  handleFociTest,
  handleFociReset,
  handleFociScan,
} from "../commands/foci.js";
import { muteFociAlerts } from "../../integrations/foci/bridge.js";
import { getLatestBiometrics } from "../../services/wearables.js";
import { generateSocraticChallenge } from "../../ai/challenger.js";
import { startSession } from "../../db/firestore.js";
import {
  sendDawnBriefing,
  sendMiddayReset,
  sendTwilightSettle,
  setHeartbeatEnabled,
} from "../../services/heartbeat.js";
import {
  recordHumanSignal,
  setBusyUntil,
  appendDailyBetLog,
  generateCoPilotSwap,
  pickCoPilotWildcard,
  pickDriftingResetTrack,
} from "../../services/copilot.js";

export async function handleCallbackQuery(ctx: Context) {
  const data = ctx.callbackQuery?.data;
  const userId = ctx.from?.id.toString();
  if (!data || !userId) return;

  await ctx.answerCallbackQuery();

  if (data.startsWith("reflect:") || data.startsWith("defend:")) {
    const isDefend = data.startsWith("defend:");
    const itemId = data.replace(/^(reflect|defend):/, "");
    try {
      const item = await findKnowledgeItem(userId, itemId);
      if (item && item.id) {
        setActiveReflectionSession(userId, {
          itemId: item.id,
          title: item.title,
          notionUrl: item.notionUrl,
          takeaway: item.actionableTakeaway || item.content,
        });

        if (isDefend) {
          await ctx.reply(
            `⚔️ *Socratic Defense Session Locked:*\n` +
              `*${item.title}*\n\n` +
              (item.userConclusions ? `🧠 *Previous Verdict:*\n_"${item.userConclusions}"_\n\n` : "") +
              `Send a **voice memo** or **text message** now to defend your verdict, identify boundary conditions, or counter the challenger!`,
            { parse_mode: "Markdown" }
          );
        } else {
          await ctx.reply(
            `🎙️ *Active Reflection Locked:*\n` +
              `*${item.title}*\n\n` +
              `💡 _Takeaway:_ ${item.actionableTakeaway || item.content}\n\n` +
              `Send a **voice memo** or **text message** now to attach your personal conclusion!`,
            { parse_mode: "Markdown" }
          );
        }
      } else {
        await ctx.reply("⚠️ Could not find card for reflection.");
      }
    } catch (err: any) {
      await ctx.reply(`⚠️ Error locking reflection: ${err.message}`);
    }
    return;
  }

  if (data === "council:challenge") {
    const session = getLatestCouncilSession(userId);
    if (!session) {
      await ctx.reply(
        "⚠️ No recent Council deliberation found to challenge. Run `/council <dilemma>` first.",
        { parse_mode: "Markdown" }
      );
      return;
    }

    const waitMsg = await ctx.reply(
      "⚔️ *Unleashing Socratic Challenger against Council Verdict...*",
      { parse_mode: "Markdown" }
    );

    try {
      const v = session.report.verdict;
      const challenge = await generateSocraticChallenge(
        session.report.problem,
        v.action,
        `Trade Type: ${v.tradeType}, Focus: ${v.focusHours}h, Expected Facts: ${v.expectedFacts}, Rationale: ${v.rationale}`
      );

      const challengeText = [
        `⚔️ *SOCRATIC STRESS-TEST: COUNCIL VERDICT UNDER FIRE*`,
        `━━━━━━━━━━━━━━━━━━━━━━━━━━`,
        `🎯 *Council Verdict:*`,
        `_"${v.action}"_`,
        ``,
        `🗡️ *Blindspot & Fragility:*`,
        `"${challenge.challenge}"`,
        ``,
        `❓ *Provocative Question:*`,
        `"${challenge.provocativeQuestion}"`,
        ``,
        `🔄 *Via Negativa Counter-Perspective:*`,
        `"${challenge.counterPerspective}"`,
      ].join("\n");

      const followUpKeyboard = new InlineKeyboard()
        .text("⚡ Spark Action Anyway", "council:spark")
        .text("📊 Balance", "action:balance");

      await ctx.api.editMessageText(
        ctx.chat!.id,
        waitMsg.message_id,
        challengeText,
        {
          parse_mode: "Markdown",
          reply_markup: followUpKeyboard,
        }
      );
    } catch (err: any) {
      console.error("Council challenge error:", err);
      await ctx.reply(`⚠️ Failed to generate challenge: ${err.message}`);
    }
    return;
  }

  if (data === "council:spark") {
    const session = getLatestCouncilSession(userId);
    if (!session) {
      await ctx.reply(
        `⚡ *Spark a Session:*\nSend \`/spark <task> [duration]\` or send a voice memo saying what you are starting!`,
        { parse_mode: "Markdown" }
      );
      return;
    }

    const v = session.report.verdict;
    try {
      await startSession({
        userId,
        taskDescription: `[Council Trade] ${v.action}`,
        focusExpectedHours: v.focusHours || 1.0,
        tags: ["council", v.tradeType],
        startedAt: new Date(),
      });

      const sparkMsg = [
        `⚡ *COUNCIL ACTION SPARKED INTO ACTIVE FLOW!*`,
        `━━━━━━━━━━━━━━━━━━━━━━━━━━`,
        `🎯 *Active Objective:*`,
        `*${v.action}*`,
        ``,
        `⏳ *Focus Commitment:* ${v.focusHours}h (\`${v.tradeType}\`)`,
        `💡 *Target Facts:* ${v.expectedFacts}`,
        `⚡ *Projected Energy Delta:* ${v.expectedEnergyDelta > 0 ? "+" : ""}${v.expectedEnergyDelta} / 5.0`,
        ``,
        `_Focus lock engaged. Execute without friction. Send \`/settle\` when complete to lock in your 4F trade._`,
      ].join("\n");

      const activeKeyboard = new InlineKeyboard()
        .text("🏁 Settle Session", "action:settle")
        .text("📊 Balance", "action:balance");

      await ctx.reply(sparkMsg, {
        parse_mode: "Markdown",
        reply_markup: activeKeyboard,
      });
    } catch (err: any) {
      console.error("Council spark error:", err);
      await ctx.reply(`⚠️ Could not spark session: ${err.message}`);
    }
    return;
  }

  if (data === "action:balance") {
    await handleBalance(ctx);
  } else if (data === "action:sentinel") {
    await handleSentinel(ctx);
  } else if (data === "action:reflexion") {
    await handleReflexion(ctx);
  } else if (data === "action:briefing") {
    await handleBriefing(ctx);
  } else if (data === "action:consolidate" || data === "action:consolidate_rerun") {
    await handleConsolidate(ctx);
  } else if (data === "action:settle") {
    await handleSettle(ctx);
  } else if (data === "action:plugins") {
    await handlePlugins(ctx);
  } else if (data === "action:spark_prompt") {
    await ctx.reply(
      `⚡ *Spark a Session:*\nSend \`/spark <task> [duration]\` or send a voice memo saying what you are starting!`,
      { parse_mode: "Markdown" }
    );
  } else if (data === "action:win_prompt") {
    await ctx.reply(
      `🏆 *Bank a Win:*\nSend \`/win <breakthrough>\` or voice-record your milestone!`,
      { parse_mode: "Markdown" }
    );
  } else if (data === "action:ask_prompt") {
    await ctx.reply(
      `❓ *Ask the Advisor:*\nSend \`/ask <question>\` or send a voice note asking for advice on trade-offs!`,
      { parse_mode: "Markdown" }
    );
  } else if (data === "action:dsa_roll") {
    await handleDsa(ctx);
  } else if (data === "action:sidequest_roll") {
    await handleSidequest(ctx);
  } else if (data === "action:meal_prompt") {
    await ctx.reply(
      `🥗 *Log a Clean Meal:*\nSend \`/meal <what you ate>\` (e.g. \`/meal 3 eggs, sourdough toast, black coffee\`)!`,
      { parse_mode: "Markdown" }
    );
  } else if (data === "action:spark_kinetic") {
    await ctx.reply(
      `⚡ *Kinetic Session Initiated:*\nSend \`/spark 15m plyometrics and dancercise\` to lock into flow!`,
      { parse_mode: "Markdown" }
    );
  } else if (data === "action:grooming_guide") {
    await ctx.reply(
      `🧴 *Somatic Grooming Protocol:*\n\n` +
        `• *AM:* Cold splash $\\rightarrow$ Cleanser $\\rightarrow$ Vitamin C $\\rightarrow$ Moisturizer $\\rightarrow$ SPF 50.\n` +
        `• *Beard:* Boar-bristle brush downward $\\rightarrow$ 4 drops jojoba/argan oil $\\rightarrow$ Check neckline symmetry.\n` +
        `• *Scent:* 2 sprays signature fragrance on pulse points (wrist + neck side).\n` +
        `• *PM:* Gentle foaming cleanser $\\rightarrow$ Barrier repair cream.\n\n` +
        `_Aesthetic self-respect builds an indomitable mindset._`,
      { parse_mode: "Markdown" }
    );
  } else if (data === "action:domain_swap_kinetic") {
    const res = await swapDomain(userId, "somatic-grooming", "kinetic-cns");
    await ctx.reply(res.message, { parse_mode: "Markdown" });
  } else if (data === "action:domain_add_prompt") {
    await ctx.reply(
      `✨ *Create a Custom Domain:*\n\n` +
        `Send: \`/domain add <Name> | <Pillar> | <Description>\`\n\n` +
        `_Example: \`/domain add Bouldering | Vitality | Finger tendon conditioning and problem-solving\`_`,
      { parse_mode: "Markdown" }
    );
  } else if (data === "action:portfolio_export") {
    if (!isNotionConfigured()) {
      await ctx.reply(
        `❌ *Notion is not configured.*\nPlease set \`NOTION_API_KEY\` and \`NOTION_DATABASE_ID\` in environment variables.`,
        { parse_mode: "Markdown" }
      );
      return;
    }

    const waitMsg = await ctx.reply("⏳ *Exporting Compounding Portfolio to Notion...*", {
      parse_mode: "Markdown",
    });

    try {
      let summaryText = ctx.callbackQuery.message?.text || "";
      if (!summaryText || summaryText.length < 30) {
        const state = await getUserState(userId);
        summaryText = `Compounding Portfolio for user ${userId}. Focus: ${state.totalFocusHours}h, Facts: ${state.totalFactsAcquired}.`;
      }

      const notionRes = await exportPortfolioToNotion(userId, summaryText);
      const keyboard = new InlineKeyboard().url("📓 Open Live Portfolio in Notion", notionRes.url);

      await ctx.api.editMessageText(
        ctx.chat!.id,
        waitMsg.message_id,
        `🏛️ *Compounding Portfolio Exported to Notion!*\n\n` +
          `Your 5-dimension compounding capabilities, personal telemetry, and executive synthesis are now published under \`Fabric OS\`.\n\n` +
          `📓 [Open Live Portfolio in Notion](${notionRes.url})`,
        {
          parse_mode: "Markdown",
          reply_markup: keyboard,
        }
      );
    } catch (error) {
      console.error("Callback portfolio export error:", error);
      await ctx.api.editMessageText(
        ctx.chat!.id,
        waitMsg.message_id,
        `❌ Failed to export portfolio to Notion: ${
          error instanceof Error ? error.message : "Unknown error"
        }`
      );
    }
  } else if (data.startsWith("sim:run:")) {
    const framework = data.replace("sim:run:", "");
    await executeSimulation(ctx, framework);
  } else if (data.startsWith("sim:pilot:")) {
    const pilotSlug = data.replace("sim:pilot:", "");
    await ctx.reply(
      `🧪 *7-Day Pilot Protocol Activated!*\n\n` +
        `Your micro-dose experiment for \`#pilot-${pilotSlug}\` is registered.\n\n` +
        `• *Execute:* Log your execution blocks with \`/spark\` or \`/log\` adding tag \`#pilot-${pilotSlug}\`.\n` +
        `• *Evaluate:* Run \`/balance\` every 48 hours to check for Aristotelian drift.\n` +
        `• *Abort Gate:* If your Energy Delta drops negative for 2 consecutive sessions, drop the pilot immediately.\n\n` +
        `_No permanent architecture modifications have been committed._`,
      { parse_mode: "Markdown" }
    );
  } else if (data === "sim:discard") {
    await ctx.reply(
      `🗑️ *Simulation Discarded.*\n` +
        `Methodology rejected before writing a single line of integration code. Your baseline 4F telemetry remains intact.`,
      { parse_mode: "Markdown" }
    );
  } else if (data.startsWith("plugin:install:")) {
    const pluginId = data.replace("plugin:install:", "");
    const res = await installPlugin(userId, pluginId);
    await ctx.reply(res.message, { parse_mode: "Markdown" });
    await handlePlugins(ctx);
  } else if (data.startsWith("plugin:uninstall:")) {
    const pluginId = data.replace("plugin:uninstall:", "");
    const res = await uninstallPlugin(userId, pluginId);
    await ctx.reply(res.message, { parse_mode: "Markdown" });
    await handlePlugins(ctx);
  } else if (data.startsWith("goal:claim:")) {
    const goalId = data.replace("goal:claim:", "");
    await unlockGoal(goalId);
    await ctx.reply(
      `🎉 *VALIDATION GATE CLEARED!*\nReward unlocked in your Reward Bank! Enjoy your guilt-free payoff.`,
      { parse_mode: "Markdown" }
    );
  } else if (data.startsWith("swap_plugin:")) {
    const targetPluginId = data.replace("swap_plugin:", "");
    const state = await getUserState(userId);
    const oldId = state.activePlugins?.[0] || "monotropic-flow";
    const res = await swapPlugin(userId, oldId, targetPluginId);

    const keyboard = new InlineKeyboard()
      .text("🛡️ Re-Run Sentinel Recon", "action:sentinel")
      .text("🧩 View Plugins", "action:plugins");

    await ctx.reply(
      `⚡ *WAY OF WORKING CALIBRATION COMPLETE*\n\n` +
        `${res.message}\n\n` +
        `_The Sentinel Agent has updated your operational driver._`,
      {
        parse_mode: "Markdown",
        reply_markup: keyboard,
      }
    );
  } else if (data === "action:phone_refresh") {
    const { device, status } = await getActiveDevice();
    if (status !== "connected" || !device) {
      if (ctx.callbackQuery?.message) {
        await ctx.api.editMessageText(
          ctx.chat!.id,
          ctx.callbackQuery.message.message_id,
          formatDisconnectedMessage(status, device?.id),
          { parse_mode: "Markdown" }
        );
      } else {
        await ctx.reply(formatDisconnectedMessage(status, device?.id), {
          parse_mode: "Markdown",
        });
      }
      return;
    }

    try {
      const summary = await getDeviceStatsSummary(device.id);
      const { text: cardText, keyboard } = formatPhoneCard(summary);
      if (ctx.callbackQuery?.message) {
        await ctx.api.editMessageText(
          ctx.chat!.id,
          ctx.callbackQuery.message.message_id,
          cardText,
          {
            parse_mode: "Markdown",
            reply_markup: keyboard,
          }
        );
      } else {
        await ctx.reply(cardText, {
          parse_mode: "Markdown",
          reply_markup: keyboard,
        });
      }
    } catch (err: any) {
      await ctx.reply(`⚠️ Telemetry refresh error: ${err.message}`);
    }
  } else if (data === "action:phone_dnd_on" || data === "action:phone_dnd_off") {
    const enable = data === "action:phone_dnd_on";
    const { device, status } = await getActiveDevice();
    if (status !== "connected" || !device) {
      await ctx.reply(formatDisconnectedMessage(status, device?.id), {
        parse_mode: "Markdown",
      });
      return;
    }

    try {
      await triggerDnd(enable, device.id);
      const summary = await getDeviceStatsSummary(device.id);
      const { text: cardText, keyboard } = formatPhoneCard(summary);
      if (ctx.callbackQuery?.message) {
        await ctx.api.editMessageText(
          ctx.chat!.id,
          ctx.callbackQuery.message.message_id,
          cardText,
          {
            parse_mode: "Markdown",
            reply_markup: keyboard,
          }
        );
      } else {
        await ctx.reply(cardText, {
          parse_mode: "Markdown",
          reply_markup: keyboard,
        });
      }
    } catch (err: any) {
      await ctx.reply(`⚠️ Failed to toggle DND: ${err.message}`);
    }
  } else if (data === "action:heartbeat_status") {
    await handleHeartbeat(ctx);
  } else if (data === "action:heartbeat_on") {
    await setHeartbeatEnabled(userId, true);
    await ctx.reply("🟢 *Chronos Heartbeat Proactive Loop Activated!*", { parse_mode: "Markdown" });
    await handleHeartbeat(ctx);
  } else if (data === "action:heartbeat_off") {
    await setHeartbeatEnabled(userId, false);
    await ctx.reply("🔴 *Chronos Heartbeat Proactive Loop Muted.*", { parse_mode: "Markdown" });
    await handleHeartbeat(ctx);
  } else if (data === "action:heartbeat_test_dawn") {
    await sendDawnBriefing(ctx.api as any, userId);
  } else if (data === "action:heartbeat_test_midday") {
    await sendMiddayReset(ctx.api as any, userId);
  } else if (data === "action:heartbeat_test_twilight") {
    await sendTwilightSettle(ctx.api as any, userId);
  } else if (data === "action:gold_analysis") {
    await handleGold(ctx);
  } else if (data === "action:domain_menu") {
    await handleDomain(ctx);
  } else if (data === "action:health_card") {
    await handleHealth(ctx);
  } else if (data === "action:health_guide") {
    const keyboard = new InlineKeyboard()
      .text("🔄 Check Again", "action:refresh_health")
      .text("🧬 Wearables HUD", "action:health_card");
    await ctx.reply(formatSetupGuide(userId), {
      parse_mode: "Markdown",
      reply_markup: keyboard,
    });
  } else if (data === "action:refresh_health") {
    const snapshot = await getLatestBiometrics(userId);
    if (snapshot) {
      const keyboard = new InlineKeyboard()
        .text("🔄 Refresh", "action:refresh_health")
        .text("⚙️ Setup Guide", "action:health_guide")
        .row()
        .text("🥗 Vitality Protocol", "action:vitality")
        .text("📊 Balance Radar", "action:balance");
      try {
        await ctx.editMessageText(formatBiometricCard(snapshot), {
          parse_mode: "Markdown",
          reply_markup: keyboard,
        });
      } catch {
        await ctx.reply(formatBiometricCard(snapshot), {
          parse_mode: "Markdown",
          reply_markup: keyboard,
        });
      }
    } else {
      const keyboard = new InlineKeyboard()
        .text("🔄 Check Again", "action:refresh_health")
        .text("🥗 Vitality Protocol", "action:vitality");
      try {
        await ctx.editMessageText(formatSetupGuide(userId), {
          parse_mode: "Markdown",
          reply_markup: keyboard,
        });
      } catch {
        await ctx.reply(formatSetupGuide(userId), {
          parse_mode: "Markdown",
          reply_markup: keyboard,
        });
      }
    }
  } else if (data === "action:reflect_prompt") {
    await ctx.reply(
      `🪞 *Reflect on Knowledge:*\nSend \`/reflect <topic or keyword>\` (e.g., \`/reflect squat\` or \`/reflect trading\`) to layer your conclusions!`,
      { parse_mode: "Markdown" }
    );
  } else if (data === "action:foci_status") {
    await handleFociStatus(ctx);
  } else if (data === "action:foci_test") {
    await handleFociTest(ctx);
  } else if (data === "action:foci_reset") {
    await handleFociReset(ctx);
  } else if (data === "action:foci_scan") {
    await handleFociScan(ctx);
  } else if (data === "action:foci_mute_30") {
    muteFociAlerts(userId, 30);
    await ctx.reply("🔕 *FOCI Alerts Muted:* Prolonged stress biofeedback alerts paused for 30 minutes.", {
      parse_mode: "Markdown",
    });
  } else if (data.startsWith("nlm:export:")) {
    const target = data.replace("nlm:export:", "");
    const iitmBundles = getIITMGrokkingBundles();

    if (target === "heuristics") {
      const bundle = await exportMasterHeuristicsToNotebookLM();
      await ctx.replyWithDocument(new InputFile(bundle.filePath, bundle.fileName), {
        caption: `📚 *NotebookLM Source Bundle:* Master Heuristics & Axioms\n\nContains **${bundle.itemCount}** synthesized principles ready for grounding in NotebookLM.`,
        parse_mode: "Markdown",
      });
    } else if (target === "iitm" || target === "iitm_all") {
      await ctx.reply("⏳ _Sending all 3 IITM BS End-Term (Weeks 1–12) Grokking Notebooks..._", { parse_mode: "Markdown" });
      for (const b of iitmBundles) {
        await ctx.replyWithDocument(new InputFile(b.filePath, b.fileName), {
          caption: `🎓 *${b.title}*\n\nContains **${b.questionCount}** real exam questions, master formulas, and audio prompt for NotebookLM!`,
          parse_mode: "Markdown",
        });
      }
    } else if (iitmBundles.some((x) => x.subject === target)) {
      const b = iitmBundles.find((x) => x.subject === target);
      if (b) {
        await ctx.replyWithDocument(new InputFile(b.filePath, b.fileName), {
          caption:
            `🎓 *IITM BS End-Term (Weeks 1–12) Source Bundle: ${b.title}*\n\n` +
            `• **Exam Questions:** \`${b.questionCount}\` verified PYQs\n` +
            `• **File:** \`${b.fileName}\`\n\n` +
            `Upload to NotebookLM to generate grounded practice answers and an **Audio Overview (Podcast)**!`,
          parse_mode: "Markdown",
          reply_markup: new InlineKeyboard().url("🎙️ Open Google NotebookLM", "https://notebooklm.google.com"),
        });
      }
    } else {
      const bundle = await exportClusterToNotebookLM(target);
      if (bundle) {
        await ctx.replyWithDocument(new InputFile(bundle.filePath, bundle.fileName), {
          caption:
            `🎙️ *NotebookLM Source Document Generated!*\n\n` +
            `• **Cluster:** *${bundle.clusterLabel}*\n` +
            `• **Sources Included:** \`${bundle.itemCount}\` curated items\n` +
            `• **File:** \`${bundle.fileName}\`\n\n` +
            `Upload this document to NotebookLM to generate an **Audio Overview (Podcast)** or grounded study guide!`,
          parse_mode: "Markdown",
          reply_markup: new InlineKeyboard().url("🌐 Open Google NotebookLM", "https://notebooklm.google.com"),
        });
      } else {
        await ctx.reply(`⚠️ Could not find cluster: ${target}`);
      }
    }
  } else if (data === "nlm:list") {
    const graph = await getOrLoadGraph();
    const iitmBundles = getIITMGrokkingBundles();
    let list = `📚 *Available Clusters for NotebookLM Export:*\n\n`;
    for (const b of iitmBundles) {
      list += `• \`/nlm export ${b.subject}\` — ${b.title}\n`;
    }
    list += `• \`/nlm export heuristics\` — Master Heuristics & Axioms\n`;
    list += `• \`/nlm export all\` — Export all 14 clusters\n\n`;
    for (const c of graph.clusters) {
      list += `• \`/nlm export ${c.id}\` — *${c.label}* (${c.nodeIds.length} sources)\n`;
    }
    await ctx.reply(list, { parse_mode: "Markdown" });
  } else if (data === "prep:menu") {
    await handlePrep(ctx);
  } else if (data === "prep:score") {
    const userId = ctx.from?.id ? String(ctx.from.id) : "operator";
    const scoreMsg = formatScoreMessage(userId);
    const keyboard = new InlineKeyboard();
    for (const deck of defaultStudyDeckRegistry.listDecks()) {
      keyboard.text(getDeckDisplayTitle(deck.bankKey), `prep:q:${deck.bankKey}:random`).row();
    }
    keyboard
      .text("🔄 Reset Score", "prep:reset")
      .text("🏠 Academic Hub", "prep:menu");
    await ctx.reply(scoreMsg, { parse_mode: "Markdown", reply_markup: keyboard });
  } else if (data === "prep:reset") {
    const userId = ctx.from?.id ? String(ctx.from.id) : "operator";
    resetUserScore(userId);
    await ctx.reply("🔄 *Quiz Score Reset!* Your session performance has been cleared.", {
      parse_mode: "Markdown",
      reply_markup: new InlineKeyboard().text("🎯 Start Fresh Quiz", "prep:menu"),
    });
  } else if (data.startsWith("prep:nlm:")) {
    const alias = data.replace("prep:nlm:", "");
    await handlePrepNotebookLMUpload(ctx, alias);
  } else if (data === "prep:export_menu") {
    const bundles = getIITMGrokkingBundles();
    const keyboard = new InlineKeyboard();
    for (const b of bundles) {
      const deck = defaultStudyDeckRegistry.resolveDeck(b.subject);
      const label = deck ? getDeckDisplayTitle(deck.bankKey) : b.title;
      keyboard.text(`Export ${label}`, `nlm:export:${b.subject}`).row();
    }
    keyboard
      .text(`🎓 Export All ${bundles.length} (Study Pack)`, "nlm:export:iitm")
      .row()
      .text("🏠 Back to Hub", "prep:menu");

    await ctx.reply(
      `🎙️ *Study Deck Source Bundles for Google NotebookLM*\n\n` +
        `Select a deck below to immediately receive its compiled Markdown study guide file.\n` +
        `You can then upload it to NotebookLM to generate high-yield active recall quizzes and dual-host audio overviews!`,
      { parse_mode: "Markdown", reply_markup: keyboard }
    );
  } else if (data.startsWith("prep:q:")) {
    // format: prep:q:<subjectKey>:<qIdx>
    const parts = data.split(":");
    let subjectKey = parts[2];
    const requestedIdx = parts[3];
    const userId = ctx.from?.id ? String(ctx.from.id) : "operator";

    const bank = loadQuestionBank();
    const subjectKeys = Object.keys(bank);

    if (subjectKey === "random" || !bank[subjectKey]) {
      subjectKey = subjectKeys[Math.floor(Math.random() * subjectKeys.length)];
    }

    const list = bank[subjectKey]?.questions || [];
    if (list.length === 0) {
      await ctx.reply("⚠️ No questions found for this subject.");
      return;
    }

    const qIdx =
      requestedIdx === "random" || isNaN(Number(requestedIdx))
        ? Math.floor(Math.random() * list.length)
        : Number(requestedIdx) % list.length;

    const q = list[qIdx];
    const { text: msg, keyboard } = formatQuestionCard(subjectKey, qIdx, q, userId);
    await ctx.reply(msg, { parse_mode: "Markdown", reply_markup: keyboard });
  } else if (data.startsWith("prep_ans:")) {
    // format: prep_ans:<subjectKey>:<qIdx>:<optIdx>
    const [, , subjectKey, qIdxStr, optIdxStr] = data.split(":");
    const bank = loadQuestionBank();
    const qList = bank[subjectKey]?.questions || [];
    const qIdx = Number(qIdxStr);
    const optIdx = Number(optIdxStr);
    const q = qList[qIdx];
    const userId = ctx.from?.id ? String(ctx.from.id) : "operator";

    if (!q) {
      await ctx.reply("⚠️ Question no longer available.");
      return;
    }

    const { isCorrect, chosenOptionText, correctOptionText } = checkAnswer(q, optIdx);
    const marks = Number(q.marks) || 1;
    const score = recordPrepAnswer(userId, subjectKey, isCorrect, marks);
    const acc = score.total > 0 ? Math.round((score.correct / score.total) * 100) : 0;

    let reply = "";
    if (isCorrect) {
      reply += `🎯 *CORRECT! (+${marks} Marks)*\n`;
      reply += `🔥 *Streak: ${score.streak}* | 🏆 *Score: ${score.correct}/${score.total} (${acc}%)*\n\n`;
    } else {
      reply += `❌ *INCORRECT*\n`;
      reply += `🏆 *Score: ${score.correct}/${score.total} (${acc}%)*\n\n`;
      reply += `• Your choice: *${chosenOptionText}*\n`;
      reply += `• Verified Answer: *${correctOptionText}*\n\n`;
    }

    reply += `🧠 *Grokking First-Principles & Invariants:*\n`;
    reply += `• *Paper Source:* \`${q.source_paper}\`\n`;
    reply += `• *Exam Rule:* High-pressure 45-min IITM quizzes test edge conditions and unit conversions (e.g. bits vs bytes, propagation vs transmission delay, radix digit bounds).\n`;

    const keyboard = new InlineKeyboard()
      .text("➡️ Next Question", `prep:q:${subjectKey}:random`)
      .row()
      .text("💡 Reveal Solution", `prep_sol:${subjectKey}:${qIdx}`)
      .text("🎲 Mix Subject", "prep:q:random:random")
      .row()
      .text("🏆 My Score", "prep:score")
      .text("🏠 Academic Hub", "prep:menu");

    await ctx.reply(reply, { parse_mode: "Markdown", reply_markup: keyboard });
  } else if (data.startsWith("prep_sol:")) {
    // format: prep_sol:<subjectKey>:<qIdx>
    const [, , subjectKey, qIdxStr] = data.split(":");
    const bank = loadQuestionBank();
    const q = bank[subjectKey]?.questions[Number(qIdxStr)];

    if (!q) {
      await ctx.reply("⚠️ Question not found.");
      return;
    }

    let reply = `💡 *Official Solution & Verification:*\n`;
    reply += `*Paper:* \`${q.source_paper}\` | *Value:* \`${q.marks} Marks\`\n\n`;
    reply += `❓ *Question:*\n${q.text}\n\n`;

    if (q.options && q.options.length > 0) {
      reply += `*All Options:*\n`;
      for (const opt of q.options) {
        const isTrue = opt.includes("✓ Correct");
        const clean = opt.replace("✓ Correct", "").trim();
        reply += `${isTrue ? "✅ **" + clean + "** *(Correct)*" : "▫️ " + clean}\n`;
      }
      reply += `\n`;
    }

    if (q.answer) {
      reply += `*Exact Evaluated Value:* \`${q.answer}\`\n\n`;
    }

    reply += `📐 *Grokking Mental Model:*\n`;
    reply += `Check the corresponding master formula in your NotebookLM guide (\`/nlm export ${getSubjectAlias(subjectKey)}\`).`;

    const keyboard = new InlineKeyboard()
      .text("➡️ Next Question", `prep:q:${subjectKey}:random`)
      .row()
      .text("🏠 Academic Hub", "prep:menu");

    await ctx.reply(reply, { parse_mode: "Markdown", reply_markup: keyboard });
  } else if (data.startsWith("music:energy:")) {
    // format: music:energy:<songId>:<energyLevel>
    const [, , songId, energyStr] = data.split(":");
    const energyLevel = parseInt(energyStr, 10);
    const { updateSongContext } = await import("../../music/store.js");
    await updateSongContext(songId, {
      sonicTexture: {
        energyLevel,
        hasVocals: false,
        mood: energyLevel >= 7 ? ["high-energy", "driving"] : energyLevel <= 3 ? ["ambient", "restorative"] : ["flow", "focus"],
        genreTags: [],
      },
    });
    await ctx.reply(`⚡ *Calibrated energy for track* \`${songId}\` *to* \`${energyLevel}/10\`!`, {
      parse_mode: "Markdown",
    });
  } else if (data.startsWith("music:addto:")) {
    // format: music:addto:<songId>
    const [, , songId] = data.split(":");
    const { listPlaylists, addSongToPlaylist } = await import("../../music/store.js");
    const playlists = await listPlaylists();
    if (playlists.length === 0) {
      await addSongToPlaylist("favorites", songId);
      await ctx.reply(`➕ Added track \`${songId}\` to default *Favorites* playlist!`, {
        parse_mode: "Markdown",
      });
    } else {
      // Add to latest active playlist
      const target = playlists[0];
      await addSongToPlaylist(target.id, songId);
      await ctx.reply(`➕ Added track \`${songId}\` to *${target.name}*!`, {
        parse_mode: "Markdown",
      });
    }
  } else if (data === "cron:list") {
    const { listCronJobs } = await import("../../db/crons.js");
    const { buildCronListPayload } = await import("../commands/cron.js");
    const jobs = await listCronJobs({ limit: 20 });
    const { text, keyboard } = buildCronListPayload(jobs);
    await ctx.reply(text, { parse_mode: "Markdown", reply_markup: keyboard });
  } else if (data.startsWith("cron:t:")) {
    const key = data.slice("cron:t:".length);
    const { getCronJob, updateCronJob } = await import("../../db/crons.js");
    const existing = await getCronJob(key);
    if (!existing) {
      await ctx.reply(`❌ Cron job \`${key}\` not found.`, { parse_mode: "Markdown" });
    } else {
      const updated = await updateCronJob(existing.id, { enabled: !existing.enabled });
      await ctx.reply(
        `${updated.enabled ? "▶️ Resumed" : "⏸️ Paused"} *${updated.title}* (\`${updated.key}\`).`,
        { parse_mode: "Markdown" }
      );
    }
  } else if (data.startsWith("cron:done:")) {
    const key = data.slice("cron:done:".length);
    const { getCronJob, updateCronJob } = await import("../../db/crons.js");
    const existing = await getCronJob(key);
    await recordHumanSignal(userId, `cron:done:${key}`);
    await appendDailyBetLog(
      `Done: ${existing ? `${existing.title} (${existing.key})` : key}`
    ).catch(() => {});
    if (!existing) {
      await ctx.reply(`✅ Logged completion for \`${key}\`.`, { parse_mode: "Markdown" });
    } else if (existing.scheduleType === "once") {
      await updateCronJob(existing.id, { enabled: false });
      await ctx.reply(`✅ Completed reminder *${existing.title}* (\`${existing.key}\`).`, {
        parse_mode: "Markdown",
      });
    } else {
      await ctx.reply(
        `✅ Logged completion for *${existing.title}* (\`${existing.key}\`). Next run remains scheduled.`,
        { parse_mode: "Markdown" }
      );
    }
  } else if (data.startsWith("cp:approve:")) {
    const approvalId = data.slice("cp:approve:".length).trim();
    const { decideCloudApproval } = await import("../../services/cloud-bridge.js");
    const res = await decideCloudApproval(approvalId, "approve", { decidedBy: userId });
    await recordHumanSignal(userId, `cp:approve:${approvalId}`).catch(() => {});
    const statusText = res.sent
      ? `✅ *Approved & Executed* (\`${approvalId}\`)`
      : `⚠️ *Approval forward failed* (\`${approvalId}\`): ${res.error ?? res.reason ?? "unknown"}`;
    await ctx.reply(statusText, { parse_mode: "Markdown" });
  } else if (data.startsWith("cp:reject:")) {
    const approvalId = data.slice("cp:reject:".length).trim();
    const { decideCloudApproval } = await import("../../services/cloud-bridge.js");
    const res = await decideCloudApproval(approvalId, "reject", { decidedBy: userId });
    await recordHumanSignal(userId, `cp:reject:${approvalId}`).catch(() => {});
    const statusText = res.sent
      ? `❌ *Rejected* (\`${approvalId}\`)`
      : `⚠️ *Rejection forward failed* (\`${approvalId}\`): ${res.error ?? res.reason ?? "unknown"}`;
    await ctx.reply(statusText, { parse_mode: "Markdown" });
  } else if (
    data.startsWith("cp:quest:push:") ||
    data.startsWith("cp:quest:next:") ||
    data.startsWith("cp:quest:pause:")
  ) {
    const parts = data.split(":");
    const action = parts[2] as "push" | "next" | "pause";
    const slug = parts.slice(3).join(":").trim();
    const { steerCloudQuest } = await import("../../services/cloud-bridge.js");
    const res = await steerCloudQuest(action, slug);
    await recordHumanSignal(userId, `cp:quest:${action}:${slug}`).catch(() => {});
    const label =
      action === "push"
        ? `🚀 *Quest Boosted:* \`${slug}\` priority raised & set active.`
        : action === "next"
          ? `🔀 *Rotated Quest:* moved on from \`${slug}\` to next queued quest.`
          : `⏸️ *Quest Paused:* \`${slug}\` held until resumed.`;
    const statusText = res.sent
      ? label
      : `⚠️ *Quest steering failed* (\`${slug}\`): ${res.error ?? res.reason ?? "unknown"}`;
    await ctx.reply(statusText, { parse_mode: "Markdown" });
  } else if (data.startsWith("cp:done:")) {
    const key = data.slice("cp:done:".length);
    const { getCronJob, updateCronJob } = await import("../../db/crons.js");
    const existing = await getCronJob(key);
    await recordHumanSignal(userId, `cp:done:${key}`);
    await appendDailyBetLog(
      `Co-Pilot Done: ${existing ? `${existing.title} (${existing.key})` : key}`
    ).catch(() => {});
    if (existing && existing.scheduleType === "once") {
      await updateCronJob(existing.id, { enabled: false });
    }
    await ctx.reply(
      `✅ Logged *Done* for \`${key}\` in \`ops/daily_bet_log_active\`. Momentum preserved.`,
      { parse_mode: "Markdown" }
    );
  } else if (data.startsWith("cp:coast:")) {
    const key = data.slice("cp:coast:".length);
    await recordHumanSignal(userId, `cp:coast:${key}`);
    await appendDailyBetLog(`Co-Pilot Coast mode (${key})`).catch(() => {});
    await ctx.reply(
      `🌊 *Coast Mode Activated* (\`${key}\`)\n\nMinimum Viable Floor only today — hydrate, protect sleep, zero guilt.`,
      { parse_mode: "Markdown" }
    );
  } else if (data.startsWith("cp:swap:")) {
    const key = data.slice("cp:swap:".length);
    await recordHumanSignal(userId, `cp:swap:${key}`);
    const swapText = await generateCoPilotSwap(userId, key);
    await appendDailyBetLog(`Co-Pilot Swap requested (${key})`).catch(() => {});
    await ctx.reply(swapText, { parse_mode: "Markdown" });
  } else if (data.startsWith("cp:wild:")) {
    const key = data.slice("cp:wild:".length);
    await recordHumanSignal(userId, `cp:wild:${key}`);
    const wildText = await pickCoPilotWildcard();
    await appendDailyBetLog(`Co-Pilot Wildcard triggered (${key})`).catch(() => {});
    await ctx.reply(wildText, { parse_mode: "Markdown", link_preview_options: { is_disabled: true } });
  } else if (data.startsWith("cp:busy:")) {
    const rest = data.slice("cp:busy:".length);
    const colonIdx = rest.indexOf(":");
    const durRaw = colonIdx > 0 ? rest.slice(0, colonIdx) : "2h";
    const key = colonIdx > 0 ? rest.slice(colonIdx + 1) : rest;
    const mins = durRaw.endsWith("m")
      ? Math.max(5, parseInt(durRaw, 10) || 30)
      : Math.max(15, (parseFloat(durRaw) || 2) * 60);
    const untilIso = await setBusyUntil(userId, mins);
    await ctx.reply(
      `🤫 *Quiet Window Engaged (${durRaw})* for \`${key}\`.\nNon-urgent pings suppressed until \`${untilIso}\`.`,
      { parse_mode: "Markdown" }
    );
  } else if (data.startsWith("probe:")) {
    const probeState = data.slice("probe:".length);
    if (probeState === "locked_in") {
      const untilIso = await setBusyUntil(userId, 120);
      await appendDailyBetLog("State Probe: Locked In (2h quiet)").catch(() => {});
      await ctx.reply(
        `⚡ *Locked In* — Non-urgent pings muted for 2h (until \`${untilIso}\`). Protect the flow.`,
        { parse_mode: "Markdown" }
      );
    } else if (probeState === "drained") {
      await recordHumanSignal(userId, "probe:drained");
      await appendDailyBetLog("State Probe: Drained -> Minimum Viable Floor").catch(() => {});
      await ctx.reply(
        `😮‍💨 *Shifted to Minimum Viable Floor.*\nDrink water, eat protein, and drop everything non-essential today.`,
        { parse_mode: "Markdown" }
      );
    } else if (probeState === "drifting") {
      await recordHumanSignal(userId, "probe:drifting");
      const track = await pickDriftingResetTrack();
      await appendDailyBetLog("State Probe: Drifting -> 5m reset").catch(() => {});
      await ctx.reply(
        `🌀 *5-Minute State Reset*\n\n` +
          `1. Stand up, 10 slow breaths (4s in / 7s out), 20 squats.\n` +
          `2. Put on: *${track.title}* — ${track.artist}${track.url ? `\n🔗 ${track.url}` : ""}`,
        { parse_mode: "Markdown", link_preview_options: { is_disabled: true } }
      );
    } else if (probeState === "offline") {
      const untilIso = await setBusyUntil(userId, 180);
      await appendDailyBetLog("State Probe: Offline (3h quiet)").catch(() => {});
      await ctx.reply(
        `🛵 *Offline Mode Engaged* — Pings suppressed for 3h (until \`${untilIso}\`).`,
        { parse_mode: "Markdown" }
      );
    }
  } else if (data.startsWith("cron:snz:")) {
    const rest = data.slice("cron:snz:".length);
    const colonIdx = rest.indexOf(":");
    const durationRaw = colonIdx > 0 ? rest.slice(0, colonIdx) : "15m";
    const key = colonIdx > 0 ? rest.slice(colonIdx + 1) : rest;
    const { snoozeCronJob } = await import("../../db/crons.js");
    const { formatLocalDateTime } = await import("../../services/crons/parser.js");
    try {
      const duration = durationRaw.startsWith("+") ? durationRaw : `+${durationRaw}`;
      const snz = await snoozeCronJob(key, duration);
      await ctx.reply(
        `⏰ *Snoozed ${durationRaw}:* *${snz.job.title}* (\`${snz.job.key}\`)\nNext fire: ${formatLocalDateTime(snz.job.nextRunAt, snz.job.timezone)}`,
        { parse_mode: "Markdown" }
      );
    } catch (err: any) {
      await ctx.reply(`❌ Snooze failed: ${err?.message || String(err)}`);
    }
  } else if (data.startsWith("console:auth:approve:") || data.startsWith("console:auth:deny:")) {
    const isApprove = data.startsWith("console:auth:approve:");
    const challengeId = data.slice(isApprove ? "console:auth:approve:".length : "console:auth:deny:".length).trim();
    const { decideTelegramAuthChallenge } = await import("../../web/cockpit-auth.js");
    const res = await decideTelegramAuthChallenge(
      challengeId,
      isApprove ? "approved" : "denied",
      userId
    );
    if (!res.ok) {
      await ctx.reply(`⚠️ Console login ${isApprove ? "approval" : "denial"} failed: ${res.error ?? "unknown"}`);
      return;
    }
    await ctx.reply(
      isApprove
        ? `✅ *Fabric HQ Login Approved* (\`${challengeId}\`)\nYour browser tab will sign in automatically.`
        : `🚫 *Fabric HQ Login Denied* (\`${challengeId}\`).`,
      { parse_mode: "Markdown" }
    );
  } else if (data === "twin:night:approve" || data === "twin:night:swap" || data === "twin:night:rest" || data === "twin:night:custom") {
    const action = data.split(":")[2] as "approve" | "swap" | "rest" | "custom";
    if (action === "custom") {
      const { setPendingTwinCustomTask } = await import("./message.js");
      await setPendingTwinCustomTask(userId, true);
      await ctx.reply(
        `✍️ *Custom Overnight Task*\n\nSend a short text message with the task or research goal you want your Digital Twin to execute tonight.`,
        { parse_mode: "Markdown" }
      );
      return;
    }
    const { sendTwinNightShiftAction } = await import("../../services/cloud-bridge.js");
    const res = await sendTwinNightShiftAction({ action });
    if (!res.sent) {
      await ctx.reply(
        `⚠️ *Night-Shift update failed:* ${res.error ?? res.reason ?? "Cloud Brain unreachable"}`,
        { parse_mode: "Markdown" }
      );
      return;
    }
    const msgMap = {
      approve: "✅ *Night Shift Approved.* Your Digital Twin will run autonomous steps overnight and debrief you at 08:00 IST.",
      swap: "🔄 *Primary Quest Swapped.* Tonight's focus rotated to the next queued quest.",
      rest: "🌙 *Rest Mode Active.* Your Digital Twin will stand down until 07:30 IST.",
    };
    await ctx.reply(msgMap[action], { parse_mode: "Markdown" });
  } else if (data.startsWith("twin:fb:")) {
    const parts = data.split(":");
    const rating = parts[2] as "useful" | "deeper" | "pivot";
    const questSlug = parts.slice(3).join(":").trim() || undefined;
    const { sendTwinFeedback } = await import("../../services/cloud-bridge.js");
    const res = await sendTwinFeedback({ rating, questSlug });
    if (!res.sent) {
      await ctx.reply(
        `⚠️ *Twin feedback failed:* ${res.error ?? res.reason ?? "Cloud Brain unreachable"}`,
        { parse_mode: "Markdown" }
      );
      return;
    }
    const labelMap: Record<string, string> = {
      useful: "👍 Logged *Useful* feedback for your Digital Twin.",
      deeper: `🔍 *Go Deeper* queued${questSlug ? ` for \`${questSlug}\`` : ""} (priority boosted).`,
      pivot: `↪️ *Pivot* recorded${questSlug ? ` from \`${questSlug}\`` : ""} (rotated to next quest).`,
    };
    await ctx.reply(labelMap[rating] || "✅ Feedback recorded.", { parse_mode: "Markdown" });
  } else if (data === "twin:run:now") {
    const { triggerTwinQuestStep } = await import("../../services/cloud-bridge.js");
    await ctx.reply("⚡ *Running 1 Digital Twin step now...*", { parse_mode: "Markdown" });
    const res = await triggerTwinQuestStep({ force: true });
    if (!res.sent) {
      await ctx.reply(
        `⚠️ *Run failed:* ${res.error ?? res.reason ?? "Cloud Brain unreachable"}`,
        { parse_mode: "Markdown" }
      );
      return;
    }
    const summary = String((res.data as any)?.summary ?? (res.data as any)?.reason ?? "Step completed.");
    const questTitle = String((res.data as any)?.quest?.title ?? "Autonomous Quest");
    await ctx.reply(
      `✅ *Digital Twin Step Complete:* *${questTitle}*\n\n_${summary.slice(0, 320)}_`,
      { parse_mode: "Markdown" }
    );
  } else if (data.startsWith("cron:r:")) {
    const key = data.slice("cron:r:".length);
    const { triggerCronJobNow } = await import("../../services/crons/scheduler.js");
    try {
      const result = await triggerCronJobNow(key, { bot: { api: ctx.api } });
      if (result.status === "error") {
        await ctx.reply(`❌ Trigger failed for \`${key}\`: ${result.error}`, { parse_mode: "Markdown" });
      } else {
        await ctx.reply(`⚡ Triggered *${result.title}* (\`${result.key}\`).`, { parse_mode: "Markdown" });
      }
    } catch (err: any) {
      await ctx.reply(`❌ Trigger error: ${err?.message || String(err)}`);
    }
  }
}
