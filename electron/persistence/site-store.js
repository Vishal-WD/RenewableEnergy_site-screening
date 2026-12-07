const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const WORKSPACE_FIELDS = [
  "site",
  "readings",
  "readingSource",
  "powerReadings",
  "era5Readings",
  "librarySource",
  "powerMeta",
  "era5Meta",
  "terrain",
  "terrainMeta",
  "lastRun",
  "runActivity"
];
const MAX_SNAPSHOT_BYTES = 32 * 1024 * 1024;

class SiteStore {
  constructor(databasePath) {
    fs.mkdirSync(path.dirname(databasePath), { recursive: true });
    this.databasePath = databasePath;
    this.database = new DatabaseSync(databasePath);
    this.database.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      CREATE TABLE IF NOT EXISTS metadata (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS workspace_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        payload_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS bookmarks (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        latitude REAL NOT NULL,
        longitude REAL NOT NULL,
        radius_km REAL NOT NULL,
        saved_at TEXT NOT NULL,
        sort_order INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS run_history (
        id TEXT PRIMARY KEY,
        timestamp TEXT NOT NULL,
        latitude REAL,
        longitude REAL,
        status TEXT,
        sort_order INTEGER NOT NULL,
        payload_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS agent_outputs (
        run_id TEXT NOT NULL,
        id TEXT NOT NULL,
        name TEXT NOT NULL,
        status TEXT NOT NULL,
        summary TEXT NOT NULL,
        sort_order INTEGER NOT NULL,
        payload_json TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (run_id, id)
      );
    `);
    this.closed = false;
  }

  initialize(legacySession) {
    const initialized = this.database.prepare("SELECT value FROM metadata WHERE key = ?").get("initialized");
    if (initialized) return this.loadSession();

    this.withTransaction(() => {
      if (legacySession) this.replaceSession(legacySession);
      this.database.prepare("INSERT INTO metadata (key, value) VALUES (?, ?)").run("initialized", "1");
    });
    return this.loadSession();
  }

  loadSession() {
    this.assertOpen();
    const workspace = this.database.prepare("SELECT payload_json FROM workspace_state WHERE id = 1").get();
    const savedWorkspace = workspace ? JSON.parse(workspace.payload_json) : {};
    const bookmarks = this.database.prepare(
      "SELECT id, name, latitude, longitude, radius_km AS radiusKm, saved_at AS savedAt FROM bookmarks ORDER BY sort_order, id"
    ).all().map((row) => ({
      id: row.id,
      name: row.name,
      latitude: row.latitude,
      longitude: row.longitude,
      radiusKm: row.radiusKm,
      savedAt: row.savedAt
    }));
    const history = this.database.prepare(
      "SELECT payload_json FROM run_history ORDER BY sort_order, id"
    ).all().map(({ payload_json }) => JSON.parse(payload_json));
    const activeRunId = savedWorkspace.runActivity?.id || savedWorkspace.lastRun?.id;
    const latestRun = activeRunId
      ? { run_id: activeRunId }
      : this.database.prepare("SELECT run_id FROM agent_outputs ORDER BY updated_at DESC LIMIT 1").get();
    const agentResults = latestRun
      ? this.database.prepare(
        "SELECT payload_json FROM agent_outputs WHERE run_id = ? ORDER BY sort_order, id"
      ).all(latestRun.run_id).map(({ payload_json }) => JSON.parse(payload_json))
      : [];
    return {
      ...savedWorkspace,
      bookmarks,
      history,
      agentResults
    };
  }

  saveSession(snapshot) {
    this.assertOpen();
    this.validateSnapshot(snapshot);
    this.withTransaction(() => this.replaceSession(snapshot));
  }

  replaceSession(snapshot) {
    const workspace = Object.fromEntries(
      WORKSPACE_FIELDS
        .filter((field) => Object.hasOwn(snapshot, field))
        .map((field) => [field, snapshot[field]])
    );
    const serializedWorkspace = JSON.stringify(workspace);
    this.database.prepare(`
      INSERT INTO workspace_state (id, payload_json, updated_at) VALUES (1, ?, ?)
      ON CONFLICT(id) DO UPDATE SET payload_json = excluded.payload_json, updated_at = excluded.updated_at
    `).run(serializedWorkspace, new Date().toISOString());

    this.database.exec("DELETE FROM bookmarks; DELETE FROM run_history;");
    const insertBookmark = this.database.prepare(`
      INSERT INTO bookmarks (id, name, latitude, longitude, radius_km, saved_at, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const [index, bookmark] of (snapshot.bookmarks || []).entries()) {
      insertBookmark.run(
        bookmark.id,
        bookmark.name,
        bookmark.latitude,
        bookmark.longitude,
        bookmark.radiusKm,
        bookmark.savedAt,
        index
      );
    }

    const insertRun = this.database.prepare(`
      INSERT INTO run_history (id, timestamp, latitude, longitude, status, sort_order, payload_json)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const [index, run] of (snapshot.history || []).entries()) {
      const site = run.site || {};
      const runId = run.id || `${index}:${run.timestamp || "unknown"}:${site.latitude ?? ""}:${site.longitude ?? ""}`;
      insertRun.run(
        runId,
        run.timestamp || "",
        Number.isFinite(site.latitude) ? site.latitude : null,
        Number.isFinite(site.longitude) ? site.longitude : null,
        run.status || "",
        index,
        JSON.stringify(run)
      );
    }

    const activeRunId = snapshot.runActivity?.id || snapshot.lastRun?.id || "legacy";
    const saveAgent = this.database.prepare(`
      INSERT INTO agent_outputs (run_id, id, name, status, summary, sort_order, payload_json, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(run_id, id) DO UPDATE SET
        name = excluded.name,
        status = excluded.status,
        summary = excluded.summary,
        sort_order = excluded.sort_order,
        payload_json = excluded.payload_json,
        updated_at = excluded.updated_at
    `);
    for (const [index, agent] of (snapshot.agentResults || []).entries()) {
      saveAgent.run(
        activeRunId,
        agent.id,
        agent.name,
        agent.status,
        agent.summary,
        index,
        JSON.stringify(agent),
        new Date().toISOString()
      );
    }

    const retainedRunIds = new Set([
      ...(snapshot.history || []).map((run, index) =>
        run.id || `${index}:${run.timestamp || "unknown"}:${run.site?.latitude ?? ""}:${run.site?.longitude ?? ""}`
      ),
      activeRunId
    ]);
    const existingAgentRuns = this.database.prepare("SELECT DISTINCT run_id FROM agent_outputs").all();
    const deleteAgentRun = this.database.prepare("DELETE FROM agent_outputs WHERE run_id = ?");
    for (const { run_id: runId } of existingAgentRuns) {
      if (!retainedRunIds.has(runId)) deleteAgentRun.run(runId);
    }
  }

  validateSnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
      throw new TypeError("The saved workspace must be an object.");
    }
    for (const field of ["bookmarks", "history", "agentResults"]) {
      if (snapshot[field] !== undefined && !Array.isArray(snapshot[field])) {
        throw new TypeError(`The saved ${field} must be a list.`);
      }
    }
    const serialized = JSON.stringify(snapshot);
    if (Buffer.byteLength(serialized, "utf8") > MAX_SNAPSHOT_BYTES) {
      throw new RangeError("The saved workspace exceeds the 32 MB storage limit.");
    }
  }

  withTransaction(operation) {
    this.assertOpen();
    this.database.exec("BEGIN IMMEDIATE");
    try {
      operation();
      this.database.exec("COMMIT");
    } catch (error) {
      try {
        this.database.exec("ROLLBACK");
      } catch (rollbackError) {
        error.message = `${error.message} (Database rollback also failed: ${rollbackError.message})`;
      }
      throw error;
    }
  }

  assertOpen() {
    if (this.closed) throw new Error("The local site database is closed.");
  }

  close() {
    if (this.closed) return;
    this.database.close();
    this.closed = true;
  }
}

module.exports = { SiteStore };
