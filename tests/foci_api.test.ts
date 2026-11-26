import { describe, it, expect } from "bun:test";
import handler from "../api/foci.js";

function createMockRes() {
  const res: any = {
    statusCode: 200,
    headers: {},
    body: "",
    writeHead(code: number, headers: any) {
      res.statusCode = code;
      res.headers = headers;
    },
    end(data: string) {
      res.body = data;
    },
  };
  return res;
}

describe("Fabric OS — FOCI Neurometrics & Cloud DB API QC Suite", () => {
  it("1. GET /api/foci?json=1 returns valid telemetry snapshot and bridge state", async () => {
    const req: any = {
      method: "GET",
      url: "/api/foci?json=1",
      headers: { accept: "application/json" },
    };
    const res = createMockRes();

    await handler(req, res);
    expect(res.statusCode).toBe(200);
    const json = JSON.parse(res.body);
    expect(json.success).toBe(true);
    expect(json.telemetry).toBeDefined();
    expect(json.telemetry.deviceId).toBeDefined();
    expect(json.telemetry.breath).toBeDefined();
    expect(typeof json.telemetry.breath.respirationRate).toBe("number");
  });

  it("2. GET /api/foci (HTML accept) renders the Mind Orb interactive cockpit", async () => {
    const req: any = {
      method: "GET",
      url: "/api/foci",
      headers: { accept: "text/html" },
    };
    const res = createMockRes();

    await handler(req, res);
    expect(res.statusCode).toBe(200);
    expect(res.headers["Content-Type"]).toContain("text/html");
    expect(res.body).toContain("FOCI Mind Orb");
    expect(res.body).toContain("orbCanvas");
    expect(res.body).toContain("waveCanvas");
    expect(res.body).toContain("DIAPHRAGMATIC RESPIRATION WAVEFORM");
  });

  it("3. POST /api/foci persists telemetry to Cloud DB structure", async () => {
    const payload = {
      action: "sync",
      telemetry: {
        deviceId: "a4:11:63:e0:7e:87",
        deviceName: "FOCI 78",
        mentalState: "focus",
        batteryLevel: 90,
        breath: {
          respirationRate: 12.5,
          fluidity: 92,
          diaphragmaticDepth: 80,
          breathWaveSamples: [0.2, 0.4, 0.7, 0.3, -0.2],
        },
        scores: {
          vitalityScore: 1.5,
          recoveryScore: 88,
        },
      },
    };

    const req: any = {
      method: "POST",
      url: "/api/foci",
      headers: { "content-type": "application/json" },
      on(event: string, cb: any) {
        if (event === "data") cb(Buffer.from(JSON.stringify(payload)));
        if (event === "end") cb();
      },
    };
    const res = createMockRes();

    await handler(req, res);
    expect(res.statusCode).toBe(200);
    const json = JSON.parse(res.body);
    expect(json.success).toBe(true);
    expect(json.blockId).toBeDefined();
    expect(json.message).toContain("Cloud DB");
  });
});
