import type { Context } from "grammy";
import {
  createKnowledgeItem,
  findKnowledgeItemBySourceUrl,
  updateKnowledgeItemNotion,
} from "../../db/firestore.js";
import { isNotionConfigured, syncKnowledgeItemToNotion } from "../../notion/client.js";
import { extractMediaInsight, findMediaUrl } from "../../media/extractor.js";
import { normalizeInstagramReelUrl } from "../../integrations/instagram/saved-poller.js";
import { invalidateRecentKnowledgeCache } from "../../graph/query.js";

/**
 * Handles incoming Instagram Reel / YouTube links sent in chat (including zero-cookie shares from Instagram Lite).
 * Normalizes Instagram URLs, deduplicates against Firestore, digests content using Gemini Flash,
 * catalogues to Firestore, invalidates live knowledge cache, syncs to Notion (if configured),
 * and updates the Telegram message.
 */
export async function handleMediaUrl(ctx: Context, url: string) {
  const userId = ctx.from?.id.toString();
  if (!userId) return;

  const detected = findMediaUrl(url);
  const canonicalUrl =
    detected?.type === "instagram" ? normalizeInstagramReelUrl(url) : url.trim();

  // Check Firestore deduplication before invoking Gemini
  if (detected?.type === "instagram") {
    const existing = await findKnowledgeItemBySourceUrl(canonicalUrl);
    if (existing) {
      const notionPart = existing.notionUrl ? `\n📓 [Open in Notion](${existing.notionUrl})` : "";
      const tagPart =
        Array.isArray(existing.tags) && existing.tags.length > 0
          ? `\n🏷️ ${existing.tags.map((t) => (t.startsWith("#") ? t : `#${t}`)).join(" ")}`
          : "";
      await ctx.reply(
        `♻️ *Already in Knowledge Vault* \`#${(existing.id || "").slice(-6)}\`\n\n` +
          `📌 *Title:* ${existing.title}\n` +
          `🔗 [Source Media](${canonicalUrl})\n\n` +
          (existing.actionableTakeaway
            ? `💡 *Takeaway:* ${existing.actionableTakeaway}`
            : "") +
          tagPart +
          notionPart,
        { parse_mode: "Markdown" }
      );
      return;
    }
  }

  const statusMsg = await ctx.reply("📱 *Digesting media link with Gemini...*", {
    parse_mode: "Markdown",
  });

  try {
    // 1. Extract insights via Gemini Flash & oEmbed/yt-dlp
    const insight = await extractMediaInsight(canonicalUrl, userId);

    // 2. Save KnowledgeItem to Firestore (with canonical sourceUrl) & invalidate live search cache
    const itemId = await createKnowledgeItem({
      ...insight,
      sourceUrl: canonicalUrl,
    });
    invalidateRecentKnowledgeCache();

    // 3. Auto-sync to Notion if configured
    let notionLink = "";
    if (isNotionConfigured()) {
      try {
        const notionRes = await syncKnowledgeItemToNotion({
          ...insight,
          sourceUrl: canonicalUrl,
          id: itemId,
        });
        notionLink = `\n📓 [Open in Notion](${notionRes.url})`;
        await updateKnowledgeItemNotion(itemId, notionRes.url, notionRes.id);
      } catch (err) {
        console.warn("Async Notion sync notice:", err);
      }
    }

    // 4. Construct Telegram Media Card response
    const tagsFormatted = insight.tags.map((t) => (t.startsWith("#") ? t : `#${t}`)).join(" ");
    const insightsFormatted = insight.keyInsights.map((k) => `• ${k}`).join("\n");
    const authorLine = insight.author ? `👤 *Author:* ${insight.author}\n` : "";

    const cardMessage =
      `📱 *Ingested Media Card* \`#${itemId.slice(-6)}\`\n\n` +
      `📌 *Title:* ${insight.title}\n` +
      authorLine +
      `🔗 [Source Media](${canonicalUrl})\n\n` +
      `📝 *Key Insights:*\n${insightsFormatted}\n\n` +
      `💡 *Actionable Takeaway:*\n${insight.actionableTakeaway}\n\n` +
      `🏷️ ${tagsFormatted}` +
      notionLink;

    try {
      await ctx.api.editMessageText(
        ctx.chat!.id,
        statusMsg.message_id,
        cardMessage,
        { parse_mode: "Markdown" }
      );
    } catch (mdErr) {
      // Fallback in case raw characters trigger a markdown parse error
      console.warn("Markdown render error in media card, using plain fallback:", mdErr);
      await ctx.api.editMessageText(
        ctx.chat!.id,
        statusMsg.message_id,
        cardMessage.replace(/[*_`]/g, "")
      );
    }
  } catch (error) {
    console.error("Media digestion error:", error);
    await ctx.api.editMessageText(
      ctx.chat!.id,
      statusMsg.message_id,
      `❌ *Failed to digest media:*\n${
        error instanceof Error ? error.message : "Unknown error"
      }`
    );
  }
}
