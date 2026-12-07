const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { loadEnvFile, parseEnv } = require("../config/env");

test("parses dotenv assignments, quotes, comments, and exports", () => {
  assert.deepEqual(parseEnv("\uFEFF" + [
    "# app configuration",
    "GEMINI_MODEL=gemini-3.8-flash # selected model",
    'GEMINI_API_KEY="test-value"',
    "APP_LABEL='Site Intelligence'",
    "export DB_URL=sqlite:///workspace.db",
    "PROMPT=first\\nsecond"
  ].join("\n")), {
    GEMINI_MODEL: "gemini-3.8-flash",
    GEMINI_API_KEY: "test-value",
    APP_LABEL: "Site Intelligence",
    DB_URL: "sqlite:///workspace.db",
    PROMPT: "first\\nsecond"
  });
});

test("rejects malformed or unclosed dotenv values", () => {
  assert.throws(() => parseEnv("not a variable"), /line 1/);
  assert.throws(() => parseEnv('GEMINI_API_KEY="unfinished'), /Unclosed quoted value/);
});

test("parses dotenv files with classic Mac line endings", () => {
  assert.deepEqual(parseEnv("GEMINI_API_KEY=local-key\rGEMINI_MODEL=gemini-3.5-flash-lite"), {
    GEMINI_API_KEY: "local-key",
    GEMINI_MODEL: "gemini-3.5-flash-lite"
  });
});

test("loads dotenv values without replacing inherited environment variables", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "site-intelligence-env-"));
  const envFile = path.join(directory, ".env");
  try {
    await fs.writeFile(envFile, "GEMINI_API_KEY=file-key\nGEMINI_MODEL=gemini-3.8-flash\n", "utf8");
    const environment = { GEMINI_API_KEY: "inherited-key" };
    assert.equal(await loadEnvFile(envFile, environment), true);
    assert.equal(environment.GEMINI_API_KEY, "inherited-key");
    assert.equal(environment.GEMINI_MODEL, "gemini-3.8-flash");
    assert.equal(await loadEnvFile(path.join(directory, "missing.env"), environment), false);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});
