/**
 * Dynamic Workers Code Mode Sandbox (`worker_loaders`).
 * Executes short ESM JavaScript snippets in isolated Worker isolates with
 * `globalOutbound: null` by default (zero network egress).
 */

export interface DynamicWorkerStub {
  getEntrypoint(): {
    fetch(request: Request | string): Promise<Response>;
  };
}

export interface DynamicWorkerLoaderLike {
  load(config: {
    compatibilityDate: string;
    mainModule: string;
    modules: Record<string, string>;
    globalOutbound?: null;
  }): DynamicWorkerStub | Promise<DynamicWorkerStub>;
}

export interface CodeExecInput {
  loader?: DynamicWorkerLoaderLike;
  code: string;
  input?: unknown;
  timeoutMs?: number;
  allowOutbound?: boolean;
}

export interface CodeExecResult {
  ok: boolean;
  mode: "dynamic_worker" | "not_configured";
  durationMs: number;
  result?: unknown;
  error?: string;
}

const DEFAULT_TIMEOUT_MS = 5000;
const MAX_CODE_BYTES = 32 * 1024;

function buildSandboxModule(userCode: string): string {
  const trimmed = userCode.trim();
  const isModule = /\bexport\s+(default|async\s+function|function|const)\b/.test(trimmed);

  if (isModule) {
    return `
${trimmed}

export default {
  async fetch(request) {
    try {
      const payload = request.method === "POST" ? await request.json().catch(() => ({})) : {};
      const input = payload && typeof payload === "object" && "input" in payload ? payload.input : undefined;
      const handler = typeof run === "function" ? run : null;
      if (!handler) {
        return new Response(JSON.stringify({ ok: false, error: "Exported module must define async function run(input) or return an expression" }), {
          status: 400,
          headers: { "Content-Type": "application/json" }
        });
      }
      const value = await handler(input);
      return new Response(JSON.stringify({ ok: true, result: value }), {
        headers: { "Content-Type": "application/json" }
      });
    } catch (err) {
      return new Response(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }), {
        status: 500,
        headers: { "Content-Type": "application/json" }
      });
    }
  }
};
`;
  }

  return `
export default {
  async fetch(request) {
    try {
      const payload = request.method === "POST" ? await request.json().catch(() => ({})) : {};
      const input = payload && typeof payload === "object" && "input" in payload ? payload.input : undefined;
      const fn = async (input) => {
        ${trimmed}
      };
      const value = await fn(input);
      return new Response(JSON.stringify({ ok: true, result: value }), {
        headers: { "Content-Type": "application/json" }
      });
    } catch (err) {
      return new Response(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }), {
        status: 500,
        headers: { "Content-Type": "application/json" }
      });
    }
  }
};
`;
}

export async function executeSandboxedCode(
  params: CodeExecInput
): Promise<CodeExecResult> {
  const startedAt = Date.now();
  const code = params.code ?? "";

  if (!code.trim()) {
    return {
      ok: false,
      mode: params.loader ? "dynamic_worker" : "not_configured",
      durationMs: Date.now() - startedAt,
      error: "Field 'code' must be a non-empty string",
    };
  }

  const bytes = new TextEncoder().encode(code).byteLength;
  if (bytes > MAX_CODE_BYTES) {
    return {
      ok: false,
      mode: params.loader ? "dynamic_worker" : "not_configured",
      durationMs: Date.now() - startedAt,
      error: `Code size (${bytes} bytes) exceeds limit (${MAX_CODE_BYTES} bytes)`,
    };
  }

  if (!params.loader) {
    return {
      ok: false,
      mode: "not_configured",
      durationMs: Date.now() - startedAt,
      error:
        "Dynamic Worker LOADER binding is not configured. Bind 'worker_loaders' to enable Code Mode.",
    };
  }

  const timeoutMs = Math.min(Math.max(params.timeoutMs ?? DEFAULT_TIMEOUT_MS, 50), 15_000);
  const mainModule = "sandbox.mjs";
  const wrappedSource = buildSandboxModule(code);

  const loadConfig: {
    compatibilityDate: string;
    mainModule: string;
    modules: Record<string, string>;
    globalOutbound?: null;
  } = {
    compatibilityDate: "2026-12-01",
    mainModule,
    modules: {
      [mainModule]: wrappedSource,
    },
  };

  // Deny all outbound network access by default.
  if (!params.allowOutbound) {
    loadConfig.globalOutbound = null;
  }

  try {
    const worker = await params.loader.load(loadConfig);
    const entrypoint = worker.getEntrypoint();

    const execPromise = entrypoint.fetch(
      new Request("https://sandbox.internal/exec", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input: params.input }),
      })
    );

    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error(`Code execution timed out after ${timeoutMs}ms`)), timeoutMs);
    });

    const resp = await Promise.race([execPromise, timeoutPromise]);
    const data = (await resp.json().catch(() => null)) as {
      ok?: boolean;
      result?: unknown;
      error?: string;
    } | null;

    if (!resp.ok || !data || data.ok === false) {
      return {
        ok: false,
        mode: "dynamic_worker",
        durationMs: Date.now() - startedAt,
        error: data?.error ?? `Sandbox returned HTTP ${resp.status}`,
      };
    }

    return {
      ok: true,
      mode: "dynamic_worker",
      durationMs: Date.now() - startedAt,
      result: data.result,
    };
  } catch (err) {
    return {
      ok: false,
      mode: "dynamic_worker",
      durationMs: Date.now() - startedAt,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
