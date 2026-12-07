const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { SiteStore } = require("../electron/persistence/site-store");

async function withStore(run) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "site-intelligence-db-"));
  const store = new SiteStore(path.join(directory, "site-intelligence.sqlite"));
  try {
    await run(store);
  } finally {
    store.close();
    await fs.rm(directory, { recursive: true, force: true });
  }
}

function session(siteName = "Test site") {
  return {
    site: { name: siteName, latitude: 13.08, longitude: 80.27, radiusKm: 5 },
    readings: { source: "Test", records: [{ date: "2024-01-01", solar: 5 }] },
    readingSource: "Test",
    history: [{
      timestamp: "2024-01-01T10:00:00.000Z",
      status: "complete",
      site: { name: siteName, latitude: 13.08, longitude: 80.27 },
      errors: []
    }],
    bookmarks: [{
      id: "bookmark-1",
      name: siteName,
      latitude: 13.08,
      longitude: 80.27,
      radiusKm: 5,
      savedAt: "2024-01-01T10:00:00.000Z"
    }],
    agentResults: [{
      id: "climate-summary-agent",
      name: "Climate Summary Agent",
      status: "completed",
      summary: "Calculated from test data.",
      output: [{ recordCount: 1 }]
    }]
  };
}

test("migrates browser session once and restores structured records", async () => {
  await withStore((store) => {
    const legacy = session();
    assert.deepEqual(store.initialize(legacy), legacy);

    const updated = session("Updated site");
    store.saveSession(updated);
    assert.deepEqual(store.initialize(legacy), updated);
  });
});

test("rolls back a workspace update when a structured row is invalid", async () => {
  await withStore((store) => {
    const original = session();
    store.initialize(original);
    assert.throws(() => store.saveSession({
      ...session("Changed site"),
      bookmarks: [{ id: "incomplete" }]
    }));
    assert.deepEqual(store.loadSession(), original);
  });
});

test("keeps agent output attached to its recent run", async () => {
  await withStore((store) => {
    const first = session("First site");
    first.history[0].id = "run-1";
    first.runActivity = { id: "run-1" };
    first.lastRun = { id: "run-1" };
    store.initialize(first);

    const second = session("Second site");
    second.history[0].id = "run-2";
    second.history.unshift(first.history[0]);
    second.runActivity = { id: "run-2" };
    second.lastRun = { id: "run-2" };
    second.agentResults[0].output = [{ recordCount: 2 }];
    store.saveSession(second);

    assert.deepEqual(store.loadSession().agentResults, second.agentResults);
    assert.deepEqual(
      store.database.prepare("SELECT DISTINCT run_id FROM agent_outputs ORDER BY run_id").all().map(({ run_id }) => run_id),
      ["run-1", "run-2"]
    );
  });
});

test("rejects malformed state and data beyond the storage limit", async () => {
  await withStore((store) => {
    assert.throws(() => store.saveSession(null), /must be an object/);
    assert.throws(() => store.saveSession({ bookmarks: {} }), /must be a list/);
    assert.throws(() => store.saveSession({ readings: "x".repeat(32 * 1024 * 1024) }), /32 MB storage limit/);
  });
});
