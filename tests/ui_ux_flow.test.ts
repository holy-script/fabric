/**
 * Fabric OS - Automated End-to-End Headless UI/UX Flow & Leakage Testing Suite
 *
 * Exercises:
 *  - Flow 1: Mission Control SPA (/dashboard) — 5 Bento panels, theme toggle, drawers & modals
 *  - Flow 2: Dynamic Island HUD (/island) Responsive States (Compact -> Expanded, Waveform Canvas)
 *  - Flow 3: Leakage & Resilience Checks (0 unhandled JS/console errors, 0 layout overflows)
 */

import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import type { Page } from "puppeteer-core";
import dashboardHandler from "../api/dashboard.js";
import islandHandler from "../api/island.js";
import { BrowserDriver } from "../src/browser/driver.js";

describe("Fabric OS Headless UI/UX Flow & Leakage Regression Suite", () => {
  let server: http.Server;
  let serverPort: number;
  let driver: BrowserDriver;
  let page: Page;
  let testProfileDir: string;

  const capturedPageErrors: Error[] = [];
  const capturedConsoleErrors: string[] = [];

  beforeAll(async () => {
    testProfileDir = path.join(os.tmpdir(), `fabric-uiux-test-${Date.now()}`);

    server = http.createServer(async (req, res) => {
      const url = req.url || "/";
      try {
        if (url.startsWith("/dashboard") || url.startsWith("/api/dashboard")) {
          await dashboardHandler(req as any, res as any);
        } else if (url.startsWith("/island") || url.startsWith("/api/island")) {
          if (
            url.includes("stream=1") ||
            (req.headers.accept && req.headers.accept.includes("text/event-stream"))
          ) {
            res.writeHead(200, {
              "Content-Type": "text/event-stream; charset=utf-8",
              "Cache-Control": "no-cache",
              "Access-Control-Allow-Origin": "*",
            });
            res.write("event: telemetry\ndata: {}\n\n");
            res.end();
            return;
          }
          await islandHandler(req as any, res as any);
        } else if (url.startsWith("/favicon.ico")) {
          res.statusCode = 204;
          res.end();
        } else {
          res.statusCode = 404;
          res.end("Not Found");
        }
      } catch (err: any) {
        res.statusCode = 500;
        res.end(err?.message || "Server Error");
      }
    });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        if (addr && typeof addr === "object") {
          serverPort = addr.port;
        }
        resolve();
      });
    });

    driver = new BrowserDriver({
      headless: true,
      userDataDir: testProfileDir,
      debuggingPort: 9444,
      defaultTimeout: 15000,
      viewport: { width: 1280, height: 900 },
    });

    page = await driver.getPage();

    page.on("pageerror", (err) => {
      capturedPageErrors.push(err);
    });

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        capturedConsoleErrors.push(msg.text());
      }
    });
  });

  afterAll(async () => {
    try {
      if (driver) await driver.close();
    } catch {
      // Cleanup
    }
    if (server) {
      await new Promise<void>((resolve) => {
        if ("closeAllConnections" in server && typeof (server as any).closeAllConnections === "function") {
          (server as any).closeAllConnections();
        }
        server.close(() => resolve());
      });
    }
    if (testProfileDir && fs.existsSync(testProfileDir)) {
      try {
        fs.rmSync(testProfileDir, { recursive: true, force: true });
      } catch {
        // Cleanup
      }
    }
  });

  describe("Flow 1: Mission Control SPA (/dashboard)", () => {
    test("loads Mission Control SPA with all 5 Bento panels", async () => {
      await page.goto(`http://127.0.0.1:${serverPort}/dashboard`, {
        waitUntil: "domcontentloaded",
      });
      await page.waitForSelector("#panelCortex", { visible: true });

      const title = await page.title();
      expect(title).toContain("Mission Control");

      for (const sel of [
        "#panelCortex",
        "#panelQuests",
        "#panelApprovals",
        "#panelGraphSkills",
        "#panelGateway",
      ]) {
        const el = await page.$(sel);
        expect(el).not.toBeNull();
      }
    });

    test("toggles dark amber-wood and mellow cream light themes cleanly", async () => {
      const before = await page.evaluate(() =>
        document.documentElement.getAttribute("data-theme")
      );
      expect(before).toBe("dark");

      await page.click("#btnTheme");
      const after = await page.evaluate(() =>
        document.documentElement.getAttribute("data-theme")
      );
      expect(after).toBe("light");

      await page.click("#btnTheme");
      const restored = await page.evaluate(() =>
        document.documentElement.getAttribute("data-theme")
      );
      expect(restored).toBe("dark");
    });

    test("opens and closes New Quest drawer and Auth modal", async () => {
      await page.click("#btnToggleNewQuest");
      const drawerOpen = await page.evaluate(() =>
        document.getElementById("newQuestDrawer")?.classList.contains("open")
      );
      expect(drawerOpen).toBe(true);
      await page.click("#btnCancelQuest");

      await page.click("#btnAuth");
      const authOpen = await page.evaluate(() =>
        document.getElementById("authModal")?.classList.contains("open")
      );
      expect(authOpen).toBe(true);
      await page.click("#btnCloseAuth");
    });
  });

  describe("Flow 2: Dynamic Island HUD (/island) Responsive States", () => {
    test("renders /island in compact mode with mini respiration wave canvas", async () => {
      await page.setViewport({ width: 430, height: 120 });
      await page.goto(`http://127.0.0.1:${serverPort}/island`, {
        waitUntil: "domcontentloaded",
      });
      await page.waitForSelector("#dynamicIsland", { visible: true });

      const compactState = await page.evaluate(() => {
        const island = document.getElementById("dynamicIsland");
        const compactView = document.getElementById("compactView");
        const expandedView = document.getElementById("expandedView");
        const miniCanvas = document.getElementById("compactWaveCanvas") as HTMLCanvasElement | null;
        return {
          isExpanded: island?.classList.contains("expanded") || false,
          compactDisplay: compactView ? window.getComputedStyle(compactView).display : "none",
          expandedDisplay: expandedView ? window.getComputedStyle(expandedView).display : "none",
          hasMiniCanvas: !!miniCanvas,
          canvasWidth: miniCanvas?.width || 0,
          canvasHeight: miniCanvas?.height || 0,
        };
      });

      expect(compactState.isExpanded).toBe(false);
      expect(compactState.compactDisplay).toBe("flex");
      expect(compactState.expandedDisplay).toBe("none");
      expect(compactState.hasMiniCanvas).toBe(true);
      expect(compactState.canvasWidth).toBe(44);
      expect(compactState.canvasHeight).toBe(20);
    });

    test("clicking Dynamic Island expands HUD with full breathing waveform canvas", async () => {
      await page.setViewport({ width: 430, height: 844 });
      await page.click("#dynamicIsland");
      await new Promise((r) => setTimeout(r, 200));

      const expandedState = await page.evaluate(() => {
        const island = document.getElementById("dynamicIsland");
        const compactView = document.getElementById("compactView");
        const expandedView = document.getElementById("expandedView");
        const breathingCanvas = document.getElementById("breathingCanvas") as HTMLCanvasElement | null;
        return {
          isExpanded: island?.classList.contains("expanded") || false,
          compactDisplay: compactView ? window.getComputedStyle(compactView).display : "none",
          expandedDisplay: expandedView ? window.getComputedStyle(expandedView).display : "none",
          hasBreathingCanvas: !!breathingCanvas,
          canvasWidth: breathingCanvas?.width || 0,
          canvasHeight: breathingCanvas?.height || 0,
        };
      });

      expect(expandedState.isExpanded).toBe(true);
      expect(expandedState.compactDisplay).toBe("none");
      expect(expandedState.expandedDisplay).toBe("flex");
      expect(expandedState.hasBreathingCanvas).toBe(true);
      expect(expandedState.canvasWidth).toBe(260);
      expect(expandedState.canvasHeight).toBe(38);
    });
  });

  describe("Flow 3: Leakage & Resilience Checks", () => {
    test("verifies ZERO uncaught page errors or unhandled console errors", () => {
      expect(capturedPageErrors).toHaveLength(0);
      expect(capturedConsoleErrors).toHaveLength(0);
    });

    test("verifies ZERO horizontal layout overflow on Mission Control (mobile, tablet, desktop)", async () => {
      await page.setViewport({ width: 1280, height: 900 });
      await page.goto(`http://127.0.0.1:${serverPort}/dashboard`, {
        waitUntil: "domcontentloaded",
      });

      for (const vp of [
        { width: 390, height: 844 },
        { width: 768, height: 1024 },
        { width: 1280, height: 900 },
      ]) {
        await page.setViewport(vp);
        await new Promise((r) => setTimeout(r, 80));
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth
        );
        expect(overflow).toBe(false);
      }
    });
  });
});
