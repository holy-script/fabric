import { describe, expect, test } from "bun:test";
import fs from "fs";
import path from "path";
import handler from "../api/dashboard.js";
import { renderMissionControlHtml, renderSignInHtml } from "../src/web/cockpit-ui.js";

function createMockRes() {
  const headers: Record<string, string> = {};
  let body: Buffer | string = "";
  return {
    statusCode: 200,
    setHeader(k: string, v: string) {
      headers[k.toLowerCase()] = String(v);
    },
    getHeader(k: string) {
      return headers[k.toLowerCase()];
    },
    getHeaders() {
      return headers;
    },
    end(chunk?: Buffer | string) {
      if (chunk !== undefined) body = chunk;
    },
    getBody() {
      return body;
    },
  };
}

describe("Track 2 — Fabric HQ PWA Foundation & Report Reader", () => {
  test("GET /api/dashboard?asset=manifest returns valid Web App Manifest with share_target", async () => {
    const res = createMockRes();
    await handler(
      {
        method: "GET",
        url: "/api/dashboard?asset=manifest",
        headers: { host: "fabric-hq.vercel.app" },
      } as any,
      res as any
    );

    expect(res.statusCode).toBe(200);
    expect(res.getHeaders()["content-type"]).toContain("application/manifest+json");
    const manifest = JSON.parse(String(res.getBody()));
    expect(manifest.name).toContain("Fabric HQ");
    expect(manifest.short_name).toBeDefined();
    expect(manifest.display).toBe("standalone");
    expect(manifest.start_url).toBe("/dashboard");
    expect(manifest.theme_color).toBeDefined();
    expect(manifest.background_color).toBeDefined();
    expect(Array.isArray(manifest.icons)).toBe(true);
    expect(manifest.icons.some((i: any) => i.sizes === "192x192")).toBe(true);
    expect(manifest.icons.some((i: any) => i.sizes === "512x512")).toBe(true);
    expect(manifest.share_target).toBeDefined();
    expect(manifest.share_target.action).toBe("/dashboard?share=1");
    expect(manifest.share_target.params).toMatchObject({
      title: "title",
      text: "text",
      url: "url",
    });
  });

  test("GET /api/dashboard?asset=sw returns valid Service Worker script with required headers", async () => {
    const res = createMockRes();
    await handler(
      {
        method: "GET",
        url: "/api/dashboard?asset=sw",
        headers: { host: "fabric-hq.vercel.app" },
      } as any,
      res as any
    );

    expect(res.statusCode).toBe(200);
    expect(res.getHeaders()["content-type"]).toContain("application/javascript");
    expect(res.getHeaders()["service-worker-allowed"]).toBe("/");
    expect(res.getHeaders()["cache-control"]).toContain("no-cache");
    const code = String(res.getBody());
    expect(code).toContain("self.addEventListener");
    expect(code).toContain("caches.open");
    expect(() => new Function(code)).not.toThrow();
  });

  test("GET /api/dashboard?asset=icon-192 and icon-512 return valid PNG bytes", async () => {
    for (const slug of ["icon-192", "icon-512"]) {
      const res = createMockRes();
      await handler(
        {
          method: "GET",
          url: `/api/dashboard?asset=${slug}`,
          headers: { host: "fabric-hq.vercel.app" },
        } as any,
        res as any
      );
      expect(res.statusCode).toBe(200);
      expect(res.getHeaders()["content-type"]).toBe("image/png");
      const buf = res.getBody() as Buffer;
      expect(Buffer.isBuffer(buf)).toBe(true);
      expect(buf.length).toBeGreaterThan(100);
      // PNG magic bytes: 89 50 4E 47
      expect(buf[0]).toBe(0x89);
      expect(buf[1]).toBe(0x50);
      expect(buf[2]).toBe(0x4e);
      expect(buf[3]).toBe(0x47);
    }
  });

  test("renderMissionControlHtml and renderSignInHtml include PWA manifest, meta tags, and SW registration", () => {
    const consoleHtml = renderMissionControlHtml();
    const signinHtml = renderSignInHtml();

    for (const html of [consoleHtml, signinHtml]) {
      expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest"');
      expect(html).toContain('name="theme-color"');
      expect(html).toContain('name="apple-mobile-web-app-capable" content="yes"');
      expect(html).toContain('<link rel="apple-touch-icon"');
      expect(html).toContain("serviceWorker.register('/sw.js'");
    }

    // Install app button, share intake, and Digital Twin Report Reader
    expect(consoleHtml).toContain("btnInstallPwa");
    expect(consoleHtml).toContain("twinReportReader");
    expect(consoleHtml).toContain("beforeinstallprompt");
    expect(consoleHtml).toContain("share");
  });

  test("vercel.json contains PWA rewrites for manifest, sw.js, and icons", () => {
    const vercelPath = path.resolve(process.cwd(), "vercel.json");
    const cfg = JSON.parse(fs.readFileSync(vercelPath, "utf8"));
    const rewrites: Array<{ source: string; destination: string }> = cfg.rewrites || [];
    const map = new Map(rewrites.map((r) => [r.source, r.destination]));
    expect(map.get("/manifest.webmanifest")).toBe("/api/dashboard?asset=manifest");
    expect(map.get("/sw.js")).toBe("/api/dashboard?asset=sw");
    expect(map.get("/icon-192.png")).toBe("/api/dashboard?asset=icon-192");
    expect(map.get("/icon-512.png")).toBe("/api/dashboard?asset=icon-512");
  });
});
