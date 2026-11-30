import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import vm from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
const routeUrl = new URL("../app/api/code/execute/route.ts", import.meta.url);
const schemaUrl = new URL("../types/index.ts", import.meta.url);

function loadModule(url, dependencies, globals = {}) {
  const source = readFileSync(url, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports,
    require: (name) => dependencies[name] ?? require(name),
    SyntaxError,
    console,
    ...globals,
  }, { filename: url.pathname });
  return exports;
}

const schemas = loadModule(schemaUrl, {});

function createHandler({ userId = "user-1", apiKey = "runner-key", fetch, signal } = {}) {
  return loadModule(routeUrl, {
    "@clerk/nextjs/server": { auth: async () => ({ userId }) },
    "next/server": {
      NextResponse: { json: (body, options = {}) => ({ status: options.status ?? 200, body }) },
    },
    "@/types": schemas,
  }, {
    process: { env: { RAPIDAPI_KEY: apiKey } },
    fetch: fetch ?? (() => { throw new Error("Unexpected provider request"); }),
    AbortSignal: { timeout: (milliseconds) => {
      assert.equal(milliseconds, 15_000);
      return signal ?? AbortSignal.timeout(milliseconds);
    } },
  }).POST;
}

const request = (body = { code: "console.log(42)", language: "javascript" }) => ({
  json: async () => body,
});

test("authentication is required before reading submitted code", async () => {
  const response = await createHandler({ userId: null })({
    json: () => { throw new Error("Body must not be read"); },
  });
  assert.equal(response.status, 401);
});

test("every language fails closed when the runner is unconfigured", async () => {
  for (const language of ["javascript", "typescript", "python", "java", "cpp", "go", "rust"]) {
    const response = await createHandler({ apiKey: " " })(request({
      code: "throw new Error('Submitted code must never run here')", language,
    }));
    assert.equal(response.status, 503);
    assert.ok(response.body.error);
    assert.equal(response.body.output, undefined);
  }
});

test("malformed JSON, unsupported languages and source bounds return 400", async () => {
  const handler = createHandler();
  const malformed = await handler({ json: () => { throw new SyntaxError("Invalid JSON"); } });
  assert.equal(malformed.status, 400);
  for (const body of [
    { code: "", language: "javascript" },
    { code: "x".repeat(50_001), language: "javascript" },
    { code: "42", language: "unknown" },
  ]) {
    assert.equal((await handler(request(body))).status, 400);
  }
});

test("supported languages use the isolated runner with resource limits", async () => {
  const ids = { javascript: 63, typescript: 74, python: 71, java: 62, cpp: 54, go: 60, rust: 73 };
  for (const [language, id] of Object.entries(ids)) {
    const handler = createHandler({ fetch: async (url, options) => {
      assert.match(url, /^https:\/\/judge0-ce\.p\.rapidapi\.com\/submissions\?/);
      assert.equal(options.headers["X-RapidAPI-Key"], "runner-key");
      const body = JSON.parse(options.body);
      assert.equal(body.language_id, id);
      assert.equal(body.cpu_time_limit, 2);
      assert.equal(body.wall_time_limit, 5);
      assert.equal(body.memory_limit, 128_000);
      assert.equal(body.max_file_size, 64);
      assert.equal(body.enable_network, false);
      assert.ok(options.signal);
      return { ok: true, json: async () => ({ status: { id: 3 }, stdout: "42\n", time: "0.1" }) };
    } });
    const response = await handler(request({ code: "42", language }));
    assert.equal(response.status, 200);
    assert.equal(response.body.output, "42\n");
    assert.equal(response.body.time, "0.1");
  }
});

test("provider rejection, transport errors and malformed responses return 502", async () => {
  const providers = [
    async () => ({ ok: false }),
    async () => { throw new Error("Connection failed"); },
    async () => ({ ok: true, json: async () => { throw new SyntaxError("Invalid upstream JSON"); } }),
  ];
  for (const fetch of providers) {
    const response = await createHandler({ fetch })(request());
    assert.equal(response.status, 502);
  }
});

test("runner timeout returns 504", async () => {
  const controller = new AbortController();
  const handler = createHandler({ signal: controller.signal, fetch: async () => {
    controller.abort();
    throw new Error("Timed out");
  } });
  assert.equal((await handler(request())).status, 504);
});

test("compiler diagnostics and empty output keep the editor response format", async () => {
  const responses = [
    [{ status: { id: 6 }, compile_output: "Syntax error" }, "error", "Syntax error"],
    [{ status: { id: 3 }, stdout: "" }, "output", "(no output)"],
    [{ status: { id: 5, description: "Time Limit Exceeded" } }, "error", "Time Limit Exceeded"],
  ];
  for (const [result, field, value] of responses) {
    const response = await createHandler({ fetch: async () => ({ ok: true, json: async () => result }) })(request());
    assert.equal(response.body[field], value);
  }
});
