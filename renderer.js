const DATASETS = [
  ["OpenStreetMap", "Interactive roads, places and land context map", "Live map tiles"],
  ["NASA POWER", "Satellite-based solar radiation with daily meteorology", "Daily, 5 complete years"],
  ["Open-Meteo ERA5", "ECMWF historical reanalysis climate series", "Daily, 5 complete years"],
  ["SRTM 90 m DEM", "Shuttle Radar Topography Mission elevation samples", "9 by 9 points, about 10 km area"]
];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DEFAULT_SITE = { name: "Srivilliputhur", latitude: 9.51272, longitude: 77.63369, radiusKm: 5 };
const saved = loadLegacySession();
const state = {
  page: "overview",
  site: saved?.site || { ...DEFAULT_SITE },
  readings: saved?.readings || null,
  readingSource: saved?.readingSource || "NASA POWER",
  powerReadings: saved?.powerReadings || null,
  era5Readings: saved?.era5Readings || null,
  powerMeta: saved?.powerMeta || null,
  era5Meta: saved?.era5Meta || null,
  terrain: saved?.terrain || null,
  terrainMeta: saved?.terrainMeta || null,
  lastRun: saved?.lastRun || null,
  history: saved?.history || [],
  bookmarks: Array.isArray(saved?.bookmarks) ? saved.bookmarks : [],
  runActivity: restoreRunActivity(saved?.runActivity),
  agentResults: Array.isArray(saved?.agentResults) ? saved.agentResults : [],
  chat: [],
  aiReport: null,
  pythonBusyTask: null,
  chatBusy: false,
  libraryPage: 0,
  librarySearch: "",
  librarySource: saved?.librarySource || "NASA POWER",
  map: null,
  marker: null,
  areaCircle: null,
  mapElement: null,
  terrainRotation: -0.5,
  terrainExaggeration: 1.8
};

const view = document.querySelector("#view");
const sectionLabel = document.querySelector("#current-section");

document.querySelectorAll("[data-page]").forEach((item) => {
  item.addEventListener("click", (event) => {
    event.preventDefault();
    navigate(item.dataset.page);
  });
});

function loadLegacySession() {
  try {
    const raw = localStorage.getItem("site-intelligence-session");
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    console.error("Could not restore the saved site session.", error);
    return null;
  }
}

function restoreRunActivity(activity) {
  if (!activity || activity.status !== "running") return activity || null;
  const finishedAt = new Date().toISOString();
  return {
    ...activity,
    status: "failed",
    finishedAt,
    stages: Array.isArray(activity.stages) ? activity.stages.map((stage) => {
      if (stage.status !== "running" && stage.status !== "pending") return stage;
      return {
        ...stage,
        status: "failed",
        finishedAt,
        message: "The application closed before this step completed."
      };
    }) : []
  };
}

function saveSession() {
  const snapshot = {
    site: state.site,
    readings: state.readings,
    readingSource: state.readingSource,
    powerReadings: state.powerReadings,
    era5Readings: state.era5Readings,
    librarySource: state.librarySource,
    powerMeta: state.powerMeta,
    era5Meta: state.era5Meta,
    terrain: state.terrain,
    terrainMeta: state.terrainMeta,
    lastRun: state.lastRun,
    history: state.history.slice(0, 20),
    bookmarks: state.bookmarks.slice(0, 100),
    runActivity: state.runActivity,
    agentResults: state.agentResults
  };
  if (window.siteIntel?.saveSession) {
    window.siteIntel.saveSession(snapshot).catch((error) => {
      console.error("Could not save this site session to SQLite.", error);
      showToast(`Could not save local data: ${error.message}`);
    });
    return;
  }
  try {
    localStorage.setItem("site-intelligence-session", JSON.stringify(snapshot));
  } catch (error) {
    console.error("Could not save this site session locally.", error);
    showToast("The browser could not save this session locally.");
  }
}

function restoreSession(sessionData) {
  if (!sessionData || typeof sessionData !== "object") return;
  for (const field of [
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
    "lastRun"
  ]) {
    if (Object.hasOwn(sessionData, field)) state[field] = sessionData[field];
  }
  state.history = Array.isArray(sessionData.history) ? sessionData.history : [];
  state.bookmarks = Array.isArray(sessionData.bookmarks) ? sessionData.bookmarks : [];
  state.runActivity = restoreRunActivity(sessionData.runActivity);
  state.agentResults = Array.isArray(sessionData.agentResults) ? sessionData.agentResults : [];
}

async function initializeSession() {
  if (window.siteIntel?.loadSession) {
    try {
      const sessionData = await window.siteIntel.loadSession(saved);
      restoreSession(sessionData);
      if (sessionData.runActivity?.status === "running") saveSession();
    } catch (error) {
      console.error("Could not load the SQLite site session.", error);
      showToast(`Could not load saved data from SQLite: ${error.message}`);
    }
  }
  render();
}

function navigate(page) {
  state.page = page;
  document.querySelectorAll(".nav-item").forEach((item) => {
    const active = item.dataset.page === page;
    item.classList.toggle("active", active);
    if (active) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  });
  const names = {
    overview: "Evidence overview",
    "site-explorer": "Field analysis",
    "run-activity": "Agent operations",
    results: "Evidence record",
    bookmarks: "Locations",
    "candidate-zones": "Constraint review",
    "data-library": "Measurement library",
    assistant: "Research analyst",
    "data-sources": "Provenance",
    history: "Audit log",
    settings: "System"
  };
  sectionLabel.textContent = names[page] || "Overview";
  render();
}

function siteKey(site) {
  return `${Number(site.latitude).toFixed(5)},${Number(site.longitude).toFixed(5)}`;
}

function isSiteBookmarked(site = state.site) {
  const key = siteKey(site);
  return state.bookmarks.some((bookmark) => siteKey(bookmark) === key);
}

function toggleSiteBookmark() {
  const key = siteKey(state.site);
  const existing = state.bookmarks.findIndex((bookmark) => siteKey(bookmark) === key);
  if (existing >= 0) {
    state.bookmarks.splice(existing, 1);
    showToast("Site removed from bookmarks. Run history is unchanged.");
  } else {
    state.bookmarks.unshift({
      id: `${Date.now()}-${state.site.latitude.toFixed(5)}-${state.site.longitude.toFixed(5)}`,
      name: state.site.name.trim() || "Selected site",
      latitude: state.site.latitude,
      longitude: state.site.longitude,
      radiusKm: state.site.radiusKm,
      savedAt: new Date().toISOString()
    });
    state.bookmarks = state.bookmarks.slice(0, 100);
    showToast("Site bookmarked on this device.");
  }
  saveSession();
  render();
}

function openBookmarkedSite(id) {
  const bookmark = state.bookmarks.find((item) => item.id === id);
  if (!bookmark) return;
  if (siteKey(bookmark) !== siteKey(state.site)) {
    state.site = {
      name: bookmark.name,
      latitude: Number(bookmark.latitude),
      longitude: Number(bookmark.longitude),
      radiusKm: Number(bookmark.radiusKm) || 5
    };
    clearSiteReadings();
  } else {
    state.site.name = bookmark.name;
  }
  saveSession();
  navigate("site-explorer");
}

function render() {
  disposeMap();
  if (state.page === "overview") renderOverview();
  else if (state.page === "site-explorer") renderSiteExplorer();
  else if (state.page === "run-activity") renderRunActivity();
  else if (state.page === "results") renderResults();
  else if (state.page === "bookmarks") renderBookmarks();
  else if (state.page === "candidate-zones") renderCandidateZones();
  else if (state.page === "data-library") renderDataLibrary();
  else if (state.page === "assistant") renderAssistant();
  else if (state.page === "data-sources") renderDataSources();
  else if (state.page === "history") renderHistory();
  else if (state.page === "settings") renderConfiguration();
}

function pageHeading(title, subtitle, action = "") {
  return `<div class="page-heading">
    <div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(subtitle)}</p></div>
    <div class="heading-actions">${action}<span class="mode-label">OPEN SOURCES</span></div>
  </div>`;
}

function notice(text, spaced = true, tone = "info") {
  return `<div class="notice notice-${tone} ${spaced ? "notice-spaced" : ""}">${text}</div>`;
}

function metric(label, value, note, accent = "") {
  return `<article class="card metric-card">
    <div class="metric-label">${label}</div><div class="metric-value ${accent}">${value}</div><div class="metric-note">${note}</div>
  </article>`;
}

function renderOverview() {
  const summary = state.readings?.summary;
  const recentRuns = state.history.slice(0, 4);
  view.innerHTML = `${pageHeading("Evidence overview", "A source-led evidence workspace for climate, terrain, and research provenance.", '<button class="btn" data-action="explore">Start field analysis</button>')}
    ${notice("This workspace reports provider readings and basic summaries. It does not assess land availability, grid access, permitting, project costs, or engineering suitability.")}
    <div class="metrics">
      ${metric("ACTIVE SITE", `<span id="site-display-name">${escapeHtml(state.site.name || "Unnamed site")}</span>`, `<span id="site-display-coordinates">${state.site.latitude.toFixed(4)}°, ${state.site.longitude.toFixed(4)}°</span>`, "accent-blue")}
      ${metric("MEAN SOLAR", summary ? `${fixed(summary.averageSolar, 2)} <small>kWh/m²/day</small>` : "Not available", summary ? `${summary.solarDays.toLocaleString()} daily values` : "Fetch climate readings", "accent-amber")}
      ${metric("MEAN WIND AT 10 M", summary ? `${fixed(summary.averageWind10m, 1)} <small>m/s</small>` : "Not available", summary ? `${summary.windDays.toLocaleString()} daily values` : "Fetch climate readings", "accent-blue")}
      ${metric("OBSERVATION COVERAGE", summary ? `${summary.evidenceCoverage}%` : "Not available", summary ? `${escapeHtml(state.readingSource)} solar and wind values` : "No readings loaded", "accent-teal")}
    </div>
    <div class="overview-grid live-overview-grid">
      <section class="card card-pad live-map-panel">
        <div class="card-title-row"><h2 class="card-title">Site location</h2><div class="map-view-actions"><button class="text-button" data-action="toggle-3d-map" data-map="overview-map">3D terrain</button><span class="small-tag map-state-tag">OPENSTREETMAP</span></div></div>
        <p class="card-subtitle">${escapeHtml(state.site.name)}. Click the map to move the site pin.</p>
        <div id="overview-map" class="leaflet-map" role="application" aria-label="Interactive OpenStreetMap location map"></div>
        <canvas id="overview-terrain-canvas" class="terrain-canvas map-terrain-canvas" aria-label="Three-dimensional SRTM terrain preview"></canvas>
        <div class="map-footer">
          <span class="legend"><i class="legend-dot site-legend-dot"></i>Selected site</span>
          <span class="map-caption">© OpenStreetMap contributors. Click to set coordinates.</span>
        </div>
      </section>
      <section class="card card-pad overview-summary">
        <div class="card-title-row"><h2 class="card-title">Latest readings</h2><span class="small-tag">${summary ? escapeHtml(state.readingSource) : "NO DATA"}</span></div>
        ${summary ? `<div class="summary-pair"><span>Mean daily solar irradiation</span><strong>${fixed(summary.averageSolar, 2)} kWh/m²/day</strong></div>
          <div class="summary-pair"><span>Mean wind at 10 m</span><strong>${fixed(summary.averageWind10m, 1)} m/s</strong></div>
          <div class="summary-pair"><span>Climate period</span><strong>${escapeHtml(summary.startDate)} to ${escapeHtml(summary.endDate)}</strong></div>
          <div class="summary-pair"><span>Daily observations</span><strong>${summary.recordCount.toLocaleString()}</strong></div>
          <p class="table-note">Gridded climate estimates are not on-site measurements. Wind readings are at 10 m and do not represent turbine hub-height wind.</p>`
          : `<div class="empty-state"><strong>No readings loaded for this site</strong><p>Fetch daily climate observations and elevation samples to inspect this location.</p><button class="btn" data-action="explore">Set site and fetch readings</button></div>`}
      </section>
    </div>
    <div class="overview-lower-grid">
      <section class="card card-pad"><div class="card-title-row"><h2 class="card-title">Bookmarked sites</h2><button class="text-button" data-action="bookmarks">View all</button></div>
        ${state.bookmarks.length ? state.bookmarks.slice(0, 4).map((site) => `<button class="bookmark-quick-row" data-open-bookmark="${escapeHtml(site.id)}"><strong>${escapeHtml(site.name)}</strong><span>${Number(site.latitude).toFixed(4)}°, ${Number(site.longitude).toFixed(4)}°</span></button>`).join("") : '<div class="empty-hint">Save locations from Site explorer to keep them close at hand.</div>'}
      </section>
      <section class="card card-pad"><div class="card-title-row"><h2 class="card-title">Recent runs</h2><button class="text-button" data-action="history">View history</button></div>
        ${recentRuns.length ? recentRuns.map((run) => `<div class="recent-run-row"><strong>${escapeHtml(run.site.name)}</strong><span>${formatDateTime(run.timestamp)}</span><span class="run-status ${run.status === "failed" ? "status-failed" : run.errors?.length ? "status-partial" : "status-complete"}">${run.status === "failed" ? "Failed" : run.errors?.length ? "Partial" : "Complete"}</span></div>`).join("") : '<div class="empty-hint">Completed and partial data fetches will appear here.</div>'}
      </section>
    </div>
    <div class="overview-lower-grid">
      <section class="card card-pad"><div class="card-title-row"><h2 class="card-title">Available data</h2><span class="small-tag">SOURCE ATTRIBUTION</span></div>
        <div class="compact-steps">
          <span><b>Climate</b><small>NASA POWER and ERA5</small></span>
          <span><b>Elevation</b><small>SRTM 90 m sample</small></span>
          <span><b>Map</b><small>OpenStreetMap tiles</small></span>
        </div>
      </section>
      <section class="card card-pad assistant-callout"><div><h2 class="card-title">Ask about this site</h2><p class="card-subtitle">Get explanations based on readings loaded into this workspace.</p><button class="text-button" data-action="assistant">Open site assistant</button></div></section>
    </div>`;
  bindActions();
  initMap("overview-map");
}

function renderSiteExplorer() {
  view.innerHTML = `${pageHeading("Field analysis", "Configure the coordinate footprint and retrieve source-attributed evidence.", '<button class="btn btn-secondary" data-action="results">Open evidence record</button>')}
    ${notice("Compare NASA POWER satellite-based climate products with ECMWF ERA5 historical reanalysis. SRTM elevation is sampled at about 90 m. These are regional inputs, not parcel surveys or on-site measurements.")}
    <div class="explorer-layout">
      <section class="card explorer-controls">
        <div class="card-title-row"><h2 class="card-title">Location &amp; screening</h2><span class="small-tag">WGS84</span></div>
        <div class="field"><label for="site-name">SITE LABEL</label><input class="input" id="site-name" value="${escapeHtml(state.site.name)}" maxlength="70"></div>
        <div class="coordinate-grid">
          <div class="field"><label for="site-latitude">LATITUDE</label><input class="input" id="site-latitude" type="number" step="any" min="-90" max="90" value="${state.site.latitude}"></div>
          <div class="field"><label for="site-longitude">LONGITUDE</label><input class="input" id="site-longitude" type="number" step="any" min="-180" max="180" value="${state.site.longitude}"></div>
        </div>
        <div class="field"><label for="terrain-radius">TERRAIN SAMPLE RADIUS</label><select class="select" id="terrain-radius">
          ${[2, 5, 10].map((km) => `<option value="${km}" ${km === Number(state.site.radiusKm) ? "selected" : ""}>${km} km</option>`).join("")}
        </select></div>
        <button class="btn btn-secondary full-width" data-action="apply-location">Update pin on map</button>
        <button class="btn btn-secondary full-width bookmark-site-button" data-action="bookmark-site">${isSiteBookmarked() ? "Remove bookmark" : "Bookmark this site"}</button>
        <button class="btn full-width fetch-button" data-action="fetch-site">Fetch readings</button>
        <p class="field-footnote">No API keys required. Internet connection needed. Sources: NASA POWER, ERA5 archive &amp; Open Topo Data SRTM 90 m.</p>
        <div id="analysis-progress"></div>
      </section>
      <section class="card explorer-map-card">
        <div class="map-toolbar"><span><strong>Interactive site map</strong><small>Click anywhere to move the site pin</small></span><div class="map-view-actions"><button class="text-button" data-action="toggle-3d-map" data-map="explorer-map">3D terrain</button><span class="map-live-indicator">OPEN MAP</span></div></div>
        <div id="explorer-map" class="leaflet-map explorer-map" role="application" aria-label="Interactive map, click to select coordinates"></div>
        <canvas id="explorer-terrain-canvas" class="terrain-canvas map-terrain-canvas explorer-map" aria-label="Three-dimensional SRTM terrain preview"></canvas>
        <div class="map-attribution-note">Map data © OpenStreetMap contributors · <a href="https://www.openstreetmap.org/copyright">ODbL</a></div>
      </section>
    </div>
    <div class="terrain-layout">
      <section class="card card-pad terrain-panel">
        <div class="card-title-row"><h2 class="card-title">3D terrain profile</h2><span class="small-tag">${state.terrain ? "SRTM 90 M DEM" : "AWAITING DEM"}</span></div>
        <p class="card-subtitle">${state.terrain ? `${state.terrain.validPoints} elevation samples, ${fixed(state.terrain.minimum, 0)} to ${fixed(state.terrain.maximum, 0)} m. Drag to rotate.` : "Fetch site readings to load a digital elevation model sample."}</p>
        <canvas id="terrain-canvas" class="terrain-canvas" aria-label="Interactive three-dimensional digital elevation model terrain mesh"></canvas>
        <div class="terrain-controls"><label for="terrain-exaggeration">Vertical exaggeration <strong id="exaggeration-value">${state.terrainExaggeration.toFixed(1)}×</strong></label><input type="range" min="0.5" max="4" step="0.1" value="${state.terrainExaggeration}" id="terrain-exaggeration"><button class="text-button" data-action="reset-terrain">Reset view</button></div>
      </section>
      <section class="card card-pad terrain-stats">
        <div class="card-title-row"><h2 class="card-title">Terrain readings</h2><span class="small-tag">SRTM · ~90 M</span></div>
        ${state.terrain ? terrainStatsMarkup(state.terrain) : '<div class="empty-hint">Terrain elevation and slope statistics will appear here after the DEM is fetched.</div>'}
        <p class="table-note">Elevation samples are interpolated from the SRTM 90 m dataset; terrain roughness does not replace a parcel survey or detailed engineering DEM.</p>
      </section>
    </div>`;
  bindActions();
  bindSiteForm();
  bindTerrainControls();
  initMap("explorer-map");
  if (state.terrain) drawTerrain();
}

function renderRunActivity() {
  const activity = state.runActivity;
  const statusLabel = activity
    ? activity.status === "running" ? "In progress" : activity.status === "partial" ? "Partial results" : activity.status === "failed" ? "Failed" : "Completed"
    : "No run yet";
  const runDuration = activity?.finishedAt
    ? `${Math.max(0, Math.round((Date.parse(activity.finishedAt) - Date.parse(activity.startedAt)) / 1000))} seconds`
    : activity ? "Running" : "Not available";
  view.innerHTML = `${pageHeading("Agent operations", "Trace provider collection and deterministic local processing for the latest run.", '<button class="btn btn-secondary" data-action="explore">Start field analysis</button>')}
    ${activity ? `<section class="card card-pad run-summary-card">
      <div class="card-title-row"><h2 class="card-title">${escapeHtml(activity.site?.name || state.site.name)}</h2><span class="run-status ${activity.status === "running" ? "status-running" : activity.status === "partial" ? "status-partial" : activity.status === "failed" ? "status-failed" : "status-complete"}">${statusLabel}</span></div>
      <p class="card-subtitle">${Number(activity.site?.latitude ?? state.site.latitude).toFixed(5)}°, ${Number(activity.site?.longitude ?? state.site.longitude).toFixed(5)}° · Started ${formatDateTime(activity.startedAt)}${activity.finishedAt ? ` · Finished ${formatDateTime(activity.finishedAt)}` : ""} · Duration ${runDuration}</p>
      <div class="workflow-stages">${activity.stages.map((stage, index) => `<article class="workflow-stage">
        <span class="workflow-index">${index + 1}</span><div class="workflow-copy"><div class="workflow-title-row"><strong>${escapeHtml(stage.name)}</strong><span class="run-status status-${escapeHtml(stage.status)}">${escapeHtml(stage.status)}</span></div>
          <p>${escapeHtml(stage.purpose)}</p><small>Component: ${escapeHtml(stage.source)}${Number.isFinite(stage.durationMs) ? ` · ${stage.durationMs} ms` : ""}</small>${stage.message ? `<div class="workflow-message ${stage.status === "failed" ? "workflow-error" : ""}">${escapeHtml(stage.message)}</div>` : ""}
          ${state.agentResults.find((result) => result.id === stage.id)?.output ? `<details class="agent-output"><summary>Inspect structured output</summary><pre>${escapeHtml(JSON.stringify(state.agentResults.find((result) => result.id === stage.id).output, null, 2))}</pre></details>` : ""}
        </div></article>`).join("")}</div>
      <p class="table-note">The Python agents perform deterministic, task-specific analysis. Gemini remains a separate optional assistant, and no agent calculates suitability, yield, permitting, or project cost.</p>
      ${activity.status !== "running" && (state.readings || state.terrain) ? '<button class="btn" data-action="results">View results</button>' : ""}
    </section>` : `<section class="card card-pad empty-state"><strong>No run activity yet</strong><p>Start a new analysis to inspect the actual data collection and processing steps.</p><button class="btn" data-action="explore">New analysis</button></section>`}`;
  bindActions();
}

function renderBookmarks() {
  view.innerHTML = `${pageHeading("Locations", "Maintain a local register of coordinates and field workspaces.", '<button class="btn" data-action="explore">Register a site</button>')}
    <section class="card card-pad">
      <div class="card-title-row"><h2 class="card-title">Bookmarked sites</h2><span class="small-tag">SAVED LOCALLY</span></div>
      ${state.bookmarks.length ? `<div class="bookmark-list">${state.bookmarks.map((site) => `<article class="bookmark-row">
        <div class="bookmark-details"><label class="sr-only" for="bookmark-name-${escapeHtml(site.id)}">Site name</label><input class="input bookmark-name-input" id="bookmark-name-${escapeHtml(site.id)}" value="${escapeHtml(site.name)}" maxlength="70"><span>${Number(site.latitude).toFixed(5)}°, ${Number(site.longitude).toFixed(5)}° · ${Number(site.radiusKm) || 5} km terrain radius</span><small>Saved ${formatDateTime(site.savedAt)}</small></div>
        <div class="bookmark-actions"><button class="btn btn-secondary" data-open-bookmark="${escapeHtml(site.id)}">Open site</button><button class="btn btn-secondary" data-rename-bookmark="${escapeHtml(site.id)}">Save name</button><button class="text-button remove-bookmark" data-remove-bookmark="${escapeHtml(site.id)}">Remove</button></div>
      </article>`).join("")}</div>` : '<div class="empty-state"><strong>No bookmarked sites</strong><p>Open New analysis, set a site label and coordinates, then choose “Bookmark this site.”</p><button class="btn" data-action="explore">Create a bookmark</button></div>'}
    </section>`;
  bindActions();
  document.querySelectorAll("[data-remove-bookmark]").forEach((button) => button.addEventListener("click", () => {
    state.bookmarks = state.bookmarks.filter((site) => site.id !== button.dataset.removeBookmark);
    saveSession();
    renderBookmarks();
    showToast("Bookmark removed. Run history is unchanged.");
  }));
  document.querySelectorAll("[data-rename-bookmark]").forEach((button) => button.addEventListener("click", () => {
    const bookmark = state.bookmarks.find((site) => site.id === button.dataset.renameBookmark);
    const name = button.closest(".bookmark-row")?.querySelector(".bookmark-name-input")?.value.trim();
    if (!bookmark || !name) {
      showToast("Enter a site name before saving.");
      return;
    }
    bookmark.name = name.slice(0, 70);
    if (siteKey(bookmark) === siteKey(state.site)) state.site.name = bookmark.name;
    saveSession();
    renderBookmarks();
    showToast("Bookmark name updated.");
  }));
}

function bindSiteForm() {
  document.querySelector('[data-action="apply-location"]')?.addEventListener("click", applyLocation);
  document.querySelector('[data-action="fetch-site"]')?.addEventListener("click", fetchSiteData);
}

function applyLocation() {
  const latitude = Number(document.querySelector("#site-latitude").value);
  const longitude = Number(document.querySelector("#site-longitude").value);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    showToast("Enter a valid latitude (−90 to 90) and longitude (−180 to 180).");
    return false;
  }
  const coordinatesChanged = latitude !== state.site.latitude || longitude !== state.site.longitude;
  const radiusChanged = Number(document.querySelector("#terrain-radius").value) !== Number(state.site.radiusKm);
  state.site.name = document.querySelector("#site-name").value.trim() || "Selected site";
  state.site.latitude = latitude;
  state.site.longitude = longitude;
  state.site.radiusKm = Number(document.querySelector("#terrain-radius").value);
  const savedSite = state.bookmarks.find((bookmark) => siteKey(bookmark) === siteKey(state.site));
  if (savedSite) {
    savedSite.name = state.site.name;
    savedSite.radiusKm = state.site.radiusKm;
  }
  if (coordinatesChanged) clearSiteReadings();
  else if (radiusChanged) {
    state.terrain = null;
    state.terrainMeta = null;
  }
  saveSession();
  updateMapMarker(true);
  return true;
}

function clearSiteReadings() {
  state.readings = null;
  state.readingSource = "NASA POWER";
  state.powerReadings = null;
  state.era5Readings = null;
  state.powerMeta = null;
  state.era5Meta = null;
  state.terrain = null;
  state.terrainMeta = null;
  state.lastRun = null;
  state.runActivity = null;
  state.agentResults = [];
  state.agentResults = [];
}

async function fetchSiteData() {
  if (!applyLocation()) return;
  const button = document.querySelector('[data-action="fetch-site"]');
  const progress = document.querySelector("#analysis-progress");
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  progress.innerHTML = `<div class="analysis-status"><p id="fetch-status" role="status">Requesting NASA POWER, ERA5, and SRTM readings.</p><small>Climate and terrain providers are queried in parallel. Responses may take a few seconds.</small></div>`;
  state.readings = null;
  state.powerReadings = null;
  state.era5Readings = null;
  state.terrain = null;
  state.powerMeta = null;
  state.era5Meta = null;
  state.terrainMeta = null;
  state.lastRun = null;
  const runId = `${Date.now()}-${state.site.latitude.toFixed(4)}-${state.site.longitude.toFixed(4)}`;
  const runStartedAt = new Date().toISOString();
  state.runActivity = {
    id: runId,
    site: { ...state.site },
    startedAt: runStartedAt,
    finishedAt: null,
    status: "running",
    stages: [
      { id: "power", name: "NASA POWER climate request", purpose: "Retrieve daily gridded climate readings for the selected coordinates.", source: "NASA POWER", status: "running", startedAt: runStartedAt },
      { id: "era5", name: "ERA5 climate request", purpose: "Retrieve a separate historical reanalysis series for comparison.", source: "Open-Meteo ERA5", status: "running", startedAt: runStartedAt },
      { id: "terrain", name: "Terrain elevation request", purpose: "Retrieve the configured 9 × 9 elevation sample.", source: "Open Topo Data · SRTM 90 m", status: "running", startedAt: runStartedAt },
      { id: "summary", name: "Normalize provider responses", purpose: "Normalize provider units and prepare returned data locally in the renderer.", source: "SiteAnalysis JavaScript functions", status: "pending" },
      { id: "climate-summary-agent", name: "Climate Summary Agent", purpose: "Calculate source-specific climate means and coverage from daily records.", source: "Python", status: "pending" },
      { id: "data-quality-agent", name: "Data Quality Agent", purpose: "Check missing values, calendar gaps, and robust statistical flags.", source: "Python", status: "pending" },
      { id: "terrain-analysis-agent", name: "Terrain Analysis Agent", purpose: "Summarize the retrieved elevation grid and estimated slope.", source: "Python", status: "pending" }
    ]
  };
  state.agentResults = [];
  saveSession();
  if (state.page === "run-activity") renderRunActivity();

  const site = { latitude: state.site.latitude, longitude: state.site.longitude, radiusKm: state.site.radiusKm };
  if (!window.siteIntel) {
    button.disabled = false;
    button.removeAttribute("aria-busy");
    progress.innerHTML = '<div class="analysis-message error"><strong>Open the desktop app to fetch live readings.</strong><p>Start it with <code>npm start</code> so the secure data-provider bridge is available.</p></div>';
    state.runActivity.status = "failed";
    state.runActivity.finishedAt = new Date().toISOString();
    state.runActivity.stages.forEach((stage) => {
      if (stage.status === "running" || stage.status === "pending") {
        stage.status = "failed";
        stage.message = "Electron data-provider bridge is unavailable.";
      }
    });
    saveSession();
    return;
  }
  const powerPromise = window.siteIntel.fetchPower(site).then((result) => {
  state.powerReadings = window.SiteAnalysis.summarizePowerResponse(result.data);
  state.powerMeta = { source: result.source, sourceUrl: result.sourceUrl, period: result.period, retrievedAt: result.retrievedAt, latitude: result.latitude, longitude: result.longitude };
  updateFetchStatus("NASA POWER received. Comparing ERA5 and loading SRTM terrain.");
  updateRunStage("power", "completed", "Daily response received and summarized.");
  return { source: "NASA POWER", ok: true };
  }).catch((error) => {
  console.error("NASA POWER readings could not be loaded.", error);
  updateRunStage("power", "failed", error.message);
  return { source: "NASA POWER", ok: false, error: error.message };
  });
  const era5Promise = window.siteIntel.fetchEra5(site).then((result) => {
  state.era5Readings = window.SiteAnalysis.summarizeEra5Response(result.data);
  state.era5Meta = { source: result.source, sourceUrl: result.sourceUrl, dataset: result.dataset, period: result.period, retrievedAt: result.retrievedAt, latitude: result.latitude, longitude: result.longitude };
    updateFetchStatus("ERA5 reanalysis received. Checking NASA POWER and SRTM terrain.");
    updateRunStage("era5", "completed", "Daily response received and normalized to application units.");
    return { source: "Open-Meteo ERA5", ok: true };
  }).catch((error) => {
    console.error("ERA5 readings could not be loaded.", error);
    updateRunStage("era5", "failed", error.message);
    return { source: "Open-Meteo ERA5", ok: false, error: error.message };
  });
  const terrainPromise = window.siteIntel.fetchTerrain(site);
  const terrainResult = terrainPromise.then((result) => {
    state.terrain = window.SiteAnalysis.summarizeTerrain(result.data);
    state.terrainMeta = { source: result.source, sourceUrl: result.sourceUrl, dataset: result.dataset, samplingRadiusKm: result.samplingRadiusKm, retrievedAt: result.retrievedAt };
    updateFetchStatus("SRTM elevation received. Preparing results.");
    updateRunStage("terrain", "completed", `${state.terrain.validPoints} elevation points received.`);
    return { source: "SRTM terrain", ok: true };
  }).catch((error) => {
    console.error("SRTM terrain could not be loaded.", error);
    updateRunStage("terrain", "failed", error.message);
    return { source: "SRTM terrain", ok: false, error: error.message };
  });

  const outcomes = await Promise.all([powerPromise, era5Promise, terrainResult]);
  const errors = outcomes.filter((item) => !item.ok).map((item) => `${item.source}: ${item.error}`);
  state.readingSource = state.powerReadings ? "NASA POWER" : "Open-Meteo ERA5";
  state.readings = state.powerReadings || state.era5Readings;
  updateRunStage("summary", state.readings || state.terrain ? "completed" : "failed",
    state.readings || state.terrain ? "Available provider responses are summarized. No suitability score is calculated." : "No usable climate or terrain data was returned.");
  if (state.readings || state.terrain) {
    const agentStages = ["climate-summary-agent", "data-quality-agent", "terrain-analysis-agent"];
    agentStages.forEach((stage) => updateRunStage(stage, "running", "Running the Python agent workflow."));
    try {
      if (!window.siteIntel?.runPythonTask) {
        throw new Error("The secure Electron-to-Python bridge is unavailable.");
      }
      const workflow = await window.siteIntel.runPythonTask(getPythonContext("site_analysis"));
      if (!Array.isArray(workflow.agents)) throw new Error("The Python orchestrator returned no agent results.");
      const expectedAgentIds = new Set(["climate-summary-agent", "data-quality-agent", "terrain-analysis-agent"]);
      if (workflow.agents.some((agent) => !expectedAgentIds.has(agent.id) || !["completed", "failed", "skipped"].includes(agent.status))) {
        throw new Error("The Python orchestrator returned an unexpected agent result.");
      }
      state.agentResults = workflow.agents;
      const stagesByAgent = new Map([
        ["climate-summary-agent", "climate-summary-agent"],
        ["data-quality-agent", "data-quality-agent"],
        ["terrain-analysis-agent", "terrain-analysis-agent"]
      ]);
      for (const agent of workflow.agents) {
        const stageId = stagesByAgent.get(agent.id);
        if (stageId) updateRunStage(stageId, agent.status, agent.summary);
      }
      for (const stageId of agentStages) {
        if (!workflow.agents.some((agent) => agent.id === stageId)) {
          updateRunStage(stageId, "failed", "The orchestrator did not return this expected agent.");
          errors.push(`${stageId}: no agent result returned.`);
        }
      }
      const failedAgents = workflow.agents.filter((agent) => agent.status === "failed");
      failedAgents.forEach((agent) => errors.push(`${agent.name}: ${agent.summary}`));
      saveSession();
    } catch (error) {
      console.error("The Python agent workflow failed.", error);
      agentStages.forEach((stageId) => updateRunStage(stageId, "failed", error.message));
      errors.push(`Python agent workflow: ${error.message}`);
    }
  } else {
    ["climate-summary-agent", "data-quality-agent", "terrain-analysis-agent"].forEach((stageId) => {
      updateRunStage(stageId, "skipped", "No usable provider data was available.");
    });
  }
  const hasResults = Boolean(state.readings || state.terrain);
  state.runActivity.status = errors.length ? hasResults ? "partial" : "failed" : "completed";
  state.runActivity.finishedAt = new Date().toISOString();
  state.lastRun = {
    id: runId,
    site: { ...state.site },
    timestamp: new Date().toISOString(),
    status: state.runActivity.status,
    errors
  };
  state.history.unshift(state.lastRun);
  state.history = state.history.slice(0, 20);
  saveSession();
  button.disabled = false;
  button.removeAttribute("aria-busy");
  if (state.page === "site-explorer") {
    if (errors.length) {
      progress.innerHTML = `<div class="analysis-message ${state.readings || state.terrain ? "warning" : "error"}"><strong>${state.readings || state.terrain ? "Partial results are available" : "Live data could not be loaded"}</strong><p>${errors.map(escapeHtml).join("<br>")}</p></div>`;
    } else {
      progress.innerHTML = '<div class="analysis-message success"><strong>Live readings are ready.</strong><p>Source records are shown with their provenance and limitations.</p></div>';
      showToast("Climate and terrain readings loaded from the available sources.");
    }
  }
  navigate("results");
}

function updateRunStage(id, status, message) {
  if (!state.runActivity) return;
  const stage = state.runActivity.stages.find((item) => item.id === id);
  if (!stage) return;
  stage.status = status;
  stage.message = message;
  if (status === "running" && !stage.startedAt) stage.startedAt = new Date().toISOString();
  if (status !== "running" && status !== "pending") {
    stage.finishedAt = new Date().toISOString();
    if (stage.startedAt) stage.durationMs = Math.max(0, Date.parse(stage.finishedAt) - Date.parse(stage.startedAt));
  }
  saveSession();
  if (state.page === "run-activity") renderRunActivity();
}

function updateFetchStatus(message) {
  const element = document.querySelector("#fetch-status");
  if (element) element.textContent = message;
}

function terrainStatsMarkup(terrain) {
  const metrics = calculateTerrainMetrics(terrain);
  return `<div class="terrain-stat"><span>Elevation range</span><strong>${fixed(terrain.minimum, 0)} to ${fixed(terrain.maximum, 0)} m</strong></div>
    <div class="terrain-stat"><span>Relief within sample</span><strong>${fixed(terrain.relief, 0)} m</strong></div>
    <div class="terrain-stat"><span>Estimated mean slope</span><strong>${fixed(metrics.meanSlope, 1)}°</strong></div>
    <div class="terrain-stat"><span>Estimated p90 slope</span><strong>${fixed(metrics.p90Slope, 1)}°</strong></div>
    <div class="terrain-stat"><span>Valid DEM samples</span><strong>${terrain.validPoints} / ${terrain.rows * terrain.columns}</strong></div>`;
}

function calculateTerrainMetrics(terrain) {
  const elevations = terrain.elevations;
  const rows = terrain.rows;
  const columns = terrain.columns;
  const values = [];
  const spacing = (Number(state.site.radiusKm) * 2 * 1000) / (rows - 1);
  const get = (row, column) => elevations[row * columns + column];
  for (let row = 1; row < rows - 1; row += 1) {
    for (let column = 1; column < columns - 1; column += 1) {
      const center = get(row, column);
      const west = get(row, column - 1);
      const east = get(row, column + 1);
      const north = get(row - 1, column);
      const south = get(row + 1, column);
      if (![center, west, east, north, south].every(Number.isFinite)) continue;
      const dzdx = (east - west) / (2 * spacing);
      const dzdy = (south - north) / (2 * spacing);
      values.push(Math.atan(Math.hypot(dzdx, dzdy)) * 180 / Math.PI);
    }
  }
  values.sort((a, b) => a - b);
  return {
    meanSlope: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null,
    p90Slope: values.length ? values[Math.min(values.length - 1, Math.floor(values.length * 0.9))] : null
  };
}

function initMap(elementId) {
  const container = document.getElementById(elementId);
  if (!container) return;
  if (!window.L) {
    container.innerHTML = '<div class="map-fallback">Map library unavailable. Reinstall dependencies with <code>npm install</code>.</div>';
    return;
  }
  const map = window.L.map(container, { zoomControl: true, scrollWheelZoom: true }).setView([state.site.latitude, state.site.longitude], 10);
  window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    crossOrigin: true
  }).addTo(map);
  const icon = window.L.divIcon({
    className: "site-marker-icon",
    html: '<span class="site-marker-dot"></span>',
    iconSize: [20, 20],
    iconAnchor: [10, 10]
  });
  const marker = window.L.marker([state.site.latitude, state.site.longitude], { icon }).addTo(map);
  marker.bindTooltip(escapeHtml(state.site.name), { direction: "top", offset: [0, -9] });
  const areaCircle = window.L.circle([state.site.latitude, state.site.longitude], {
    radius: Number(state.site.radiusKm) * 1000,
    color: "#287454",
    weight: 1,
    fillColor: "#287454",
    fillOpacity: 0.08
  }).addTo(map);

  map.on("click", (event) => {
    const latitude = Number(event.latlng.lat.toFixed(5));
    const longitude = Number(event.latlng.lng.toFixed(5));
    if (latitude !== state.site.latitude || longitude !== state.site.longitude) clearSiteReadings();
    state.site.latitude = latitude;
    state.site.longitude = longitude;
    updateMapMarker(true);
    saveSession();
    refreshSitePanelsAfterMove();
    showToast(`Site pin moved to ${state.site.latitude.toFixed(4)}, ${state.site.longitude.toFixed(4)}. Fetch readings for the new site.`);
  });
  state.map = map;
  state.marker = marker;
  state.areaCircle = areaCircle;
  state.mapElement = elementId;
  window.setTimeout(() => {
    if (state.map === map && container.isConnected) map.invalidateSize();
  }, 50);
  map.on("tileerror", () => {
    const target = document.querySelector(`#${elementId}`);
    if (target && !target.querySelector(".map-load-error")) {
      const message = document.createElement("div");
      message.className = "map-load-error";
      message.textContent = "Map tiles could not load. Check the internet connection.";
      target.append(message);
    }
  });
  bindMap3dToggle(elementId);
}

function bindMap3dToggle(mapElementId) {
  const button = document.querySelector(`[data-action="toggle-3d-map"][data-map="${mapElementId}"]`);
  if (!button) return;
  const mapElement = document.querySelector(`#${mapElementId}`);
  const canvasId = mapElementId === "overview-map" ? "overview-terrain-canvas" : "explorer-terrain-canvas";
  const canvas = document.querySelector(`#${canvasId}`);
  let isTerrainView = false;

  button.addEventListener("click", () => {
    if (!state.terrain) {
      showToast("Fetch the SRTM terrain grid before opening the 3D view.");
      return;
    }
    isTerrainView = !isTerrainView;
    mapElement.style.display = isTerrainView ? "none" : "";
    canvas.classList.toggle("is-active", isTerrainView);
    button.textContent = isTerrainView ? "2D map" : "3D terrain";
    if (isTerrainView) {
      drawTerrainSurface(canvas);
      bindTerrainCanvasDrag(canvas);
    }
  });
}

function refreshSitePanelsAfterMove() {
  if (state.page === "overview") {
    const metricCards = document.querySelectorAll(".metrics .metric-card");
    if (metricCards.length === 4) {
      metricCards[0].querySelector(".metric-value").textContent = state.site.name;
      metricCards[0].querySelector(".metric-note").textContent = `${state.site.latitude.toFixed(4)}°, ${state.site.longitude.toFixed(4)}°`;
      for (const index of [1, 2, 3]) {
        metricCards[index].querySelector(".metric-value").textContent = "Not available";
        metricCards[index].querySelector(".metric-note").textContent = "Run an analysis to load data";
      }
    }
    const mapCaption = document.querySelector(".live-map-panel .card-subtitle");
    if (mapCaption) mapCaption.textContent = `${state.site.name} · click map to reposition the site pin`;
    const summary = document.querySelector(".overview-summary");
    if (summary) {
      const heading = summary.querySelector(".card-title-row")?.outerHTML || "";
      summary.innerHTML = `${heading}<div class="empty-state"><strong>No readings loaded for this site</strong><p>Fetch NASA POWER, ERA5, and SRTM data for the selected coordinates.</p><button class="btn" data-action="explore">Set site and fetch readings</button></div>`;
      bindActions();
    }
  }
  if (state.page === "site-explorer") {
    const tag = document.querySelector(".terrain-panel .card-title-row .small-tag");
    const subtitle = document.querySelector(".terrain-panel .card-subtitle");
    const stats = document.querySelector(".terrain-stats");
    if (tag) tag.textContent = "AWAITING DEM";
    if (subtitle) subtitle.textContent = "Fetch site data to load a real digital elevation model sample.";
    if (stats) {
      const heading = stats.querySelector(".card-title-row")?.outerHTML || "";
      stats.innerHTML = `${heading}<div class="empty-hint">Terrain elevation and slope statistics will appear here after the DEM is fetched.</div><p class="table-note">SRTM 90 m elevation and derived slope are indicative, not a parcel survey.</p>`;
    }
    drawTerrainPlaceholder(document.querySelector("#terrain-canvas"));
  }
}

function updateMapMarker(syncInputs) {
  if (state.map && state.marker) {
    state.marker.setLatLng([state.site.latitude, state.site.longitude]);
    state.marker.setTooltipContent(escapeHtml(state.site.name));
    state.map.panTo([state.site.latitude, state.site.longitude]);
    state.areaCircle?.setLatLng([state.site.latitude, state.site.longitude]);
    state.areaCircle?.setRadius(Number(state.site.radiusKm) * 1000);
  }
  if (syncInputs) {
    const latitude = document.querySelector("#site-latitude");
    const longitude = document.querySelector("#site-longitude");
    const name = document.querySelector("#site-name");
    if (latitude) latitude.value = state.site.latitude;
    if (longitude) longitude.value = state.site.longitude;
    if (name) name.value = state.site.name;
  }
  const bookmarkButton = document.querySelector('[data-action="bookmark-site"]');
  if (bookmarkButton) bookmarkButton.textContent = isSiteBookmarked() ? "Remove bookmark" : "Bookmark this site";
  const siteName = document.querySelector(".site-name-value");
  if (siteName) siteName.textContent = state.site.name;
  const displayName = document.querySelector("#site-display-name");
  if (displayName) displayName.textContent = state.site.name;
  const displayCoordinates = document.querySelector("#site-display-coordinates");
  if (displayCoordinates) displayCoordinates.textContent = `${state.site.latitude.toFixed(4)}°, ${state.site.longitude.toFixed(4)}°`;
}

function disposeMap() {
  if (state.map) {
    state.map.off();
    state.map.remove();
  }
  state.map = null;
  state.marker = null;
  state.areaCircle = null;
  state.mapElement = null;
}

function bindTerrainControls() {
  const slider = document.querySelector("#terrain-exaggeration");
  slider?.addEventListener("input", () => {
    state.terrainExaggeration = Number(slider.value);
    document.querySelector("#exaggeration-value").textContent = `${state.terrainExaggeration.toFixed(1)}×`;
    drawTerrain();
  });
  document.querySelector('[data-action="reset-terrain"]')?.addEventListener("click", () => {
    state.terrainRotation = -0.5;
    state.terrainExaggeration = 1.8;
    const input = document.querySelector("#terrain-exaggeration");
    if (input) input.value = "1.8";
    const value = document.querySelector("#exaggeration-value");
    if (value) value.textContent = "1.8×";
    drawTerrain();
  });
  const canvas = document.querySelector("#terrain-canvas");
  if (!canvas || !state.terrain) {
    if (canvas) drawTerrainPlaceholder(canvas);
    return;
  }
  let startX = null;
  canvas.addEventListener("pointerdown", (event) => {
    startX = event.clientX;
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (startX === null) return;
    state.terrainRotation += (event.clientX - startX) * 0.012;
    startX = event.clientX;
    drawTerrain();
  });
  canvas.addEventListener("pointerup", () => { startX = null; });
  canvas.addEventListener("pointercancel", () => { startX = null; });
  canvas.addEventListener("wheel", (event) => {
    event.preventDefault();
    state.terrainExaggeration = Math.max(0.5, Math.min(4, state.terrainExaggeration + (event.deltaY < 0 ? 0.1 : -0.1)));
    const input = document.querySelector("#terrain-exaggeration");
    if (input) input.value = String(state.terrainExaggeration);
    const value = document.querySelector("#exaggeration-value");
    if (value) value.textContent = `${state.terrainExaggeration.toFixed(1)}×`;
    drawTerrain();
  }, { passive: false });
  drawTerrain();
}

function drawTerrainPlaceholder(canvas) {
  const context = prepareCanvas(canvas);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  context.fillStyle = "#f1f4f2";
  context.fillRect(0, 0, width, height);
  context.fillStyle = "#586960";
  context.font = '11px "Segoe UI", sans-serif';
  context.textAlign = "center";
  context.fillText("Run a site analysis to build a 3D terrain surface from SRTM elevation.", width / 2, height / 2);
}

function drawTerrain() {
  const canvas = document.querySelector("#terrain-canvas");
  if (!canvas || !state.terrain) return;
  drawTerrainSurface(canvas);
}

function bindTerrainCanvasDrag(canvas) {
  if (canvas.dataset.dragBound === "true") return;
  canvas.dataset.dragBound = "true";
  let startX = null;
  canvas.addEventListener("pointerdown", (event) => {
    startX = event.clientX;
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (startX === null) return;
    state.terrainRotation += (event.clientX - startX) * 0.012;
    startX = event.clientX;
    drawTerrainSurface(canvas);
  });
  canvas.addEventListener("pointerup", () => { startX = null; });
  canvas.addEventListener("pointercancel", () => { startX = null; });
}

function drawTerrainSurface(canvas) {
  if (!canvas || !state.terrain) return;
  const context = prepareCanvas(canvas);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  context.fillStyle = "#f1f4f2";
  context.fillRect(0, 0, width, height);
  const { rows, columns, elevations, minimum, maximum } = state.terrain;
  const range = Math.max(1, maximum - minimum);
  const scale = Math.min(width * 0.41, height * 0.68);
  const centerX = width / 2;
  const centerY = height * 0.58;
  const cosine = Math.cos(state.terrainRotation);
  const sine = Math.sin(state.terrainRotation);
  const point = (row, column) => {
    const x = (column / (columns - 1) - 0.5) * 2;
    const y = (row / (rows - 1) - 0.5) * 2;
    const rotatedX = x * cosine - y * sine;
    const rotatedY = x * sine + y * cosine;
    const rawHeight = elevations[row * columns + column];
    const normalized = Number.isFinite(rawHeight) ? (rawHeight - minimum) / range : 0;
    return {
      x: centerX + rotatedX * scale * 0.84,
      y: centerY + rotatedY * scale * 0.34 - normalized * scale * 0.36 * state.terrainExaggeration,
      elevation: Number.isFinite(rawHeight) ? rawHeight : minimum
    };
  };
  for (let order = 0; order < rows + columns - 2; order += 1) {
    for (let row = Math.max(0, order - columns + 1); row <= Math.min(rows - 2, order); row += 1) {
      const column = order - row;
      if (column < 0 || column >= columns - 1) continue;
      const points = [point(row, column), point(row, column + 1), point(row + 1, column + 1), point(row + 1, column)];
      const meanHeight = points.reduce((sum, item) => sum + item.elevation, 0) / 4;
      const normalized = (meanHeight - minimum) / range;
      context.beginPath();
      context.moveTo(points[0].x, points[0].y);
      for (let index = 1; index < points.length; index += 1) context.lineTo(points[index].x, points[index].y);
      context.closePath();
      context.fillStyle = terrainColor(normalized);
      context.fill();
      context.strokeStyle = "#dce4df";
      context.lineWidth = 0.8;
      context.stroke();
    }
  }
  context.fillStyle = "#586960";
  context.font = '8px "Segoe UI", sans-serif';
  context.textAlign = "left";
  context.fillText(`LOW ${fixed(minimum, 0)} m`, 12, height - 12);
  context.textAlign = "right";
  context.fillText(`HIGH ${fixed(maximum, 0)} m`, width - 12, height - 12);
}

function terrainColor(value) {
  const stops = [
    [0, [48, 113, 96]],
    [0.35, [94, 139, 98]],
    [0.7, [163, 145, 90]],
    [1, [177, 115, 77]]
  ];
  let index = 0;
  while (index < stops.length - 2 && value > stops[index + 1][0]) index += 1;
  const [start, colorA] = stops[index];
  const [end, colorB] = stops[index + 1];
  const amount = (value - start) / (end - start);
  const rgb = colorA.map((channel, position) => Math.round(channel + (colorB[position] - channel) * amount));
  return `rgb(${rgb.join(",")})`;
}

function prepareCanvas(canvas) {
  const ratio = window.devicePixelRatio || 1;
  const width = Math.max(1, canvas.clientWidth);
  const height = Math.max(1, canvas.clientHeight);
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  const context = canvas.getContext("2d");
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  return context;
}

function renderResults() {
  const reading = state.readings?.summary;
  const readingMeta = state.readingSource === "NASA POWER" ? state.powerMeta : state.era5Meta;
  const terrain = state.terrain;
  const errors = state.lastRun?.errors || [];
  const climateComparison = state.powerReadings && state.era5Readings
    ? `<section class="card card-pad source-comparison">
        <div class="card-title-row"><h2 class="card-title">Climate source comparison</h2><span class="small-tag">SEPARATE DATASETS</span></div>
        <p class="card-subtitle">Provider means are shown independently. Differences do not establish which dataset is more accurate.</p>
        <div class="comparison-grid">
          <div><span>NASA POWER solar</span><strong>${fixed(state.powerReadings.summary.averageSolar, 2)} kWh/m²/day</strong></div>
          <div><span>ERA5 solar</span><strong>${fixed(state.era5Readings.summary.averageSolar, 2)} kWh/m²/day</strong></div>
          <div><span>NASA POWER wind at 10 m</span><strong>${fixed(state.powerReadings.summary.averageWind10m, 2)} m/s</strong></div>
          <div><span>ERA5 wind at 10 m</span><strong>${fixed(state.era5Readings.summary.averageWind10m, 2)} m/s</strong></div>
        </div>
      </section>`
    : "";
  const emptyState = !reading && !terrain
    ? `<section class="card empty-state-card"><div class="empty-state"><strong>No readings are available</strong><p>Open Site explorer and fetch data for this location.</p><button class="btn" data-action="explore">Open site explorer</button></div></section>`
    : "";

  const canExportReport = Boolean(state.lastRun && (state.powerReadings || state.era5Readings || state.terrain));
  view.innerHTML = `${pageHeading("Evidence record", `${escapeHtml(state.site.name)}. ${state.site.latitude.toFixed(4)}°, ${state.site.longitude.toFixed(4)}°`, `<button class="btn btn-secondary" data-action="bookmark-site">${isSiteBookmarked() ? "Remove bookmark" : "Bookmark site"}</button><button class="btn btn-secondary" data-action="export-readings">Export readings</button><button class="btn" data-action="export-report" ${canExportReport ? "" : "disabled"}>Download field report</button>`)}
    ${errors.length ? notice(`Some provider requests failed: ${errors.map(escapeHtml).join(". ")}`, true, "warning") : ""}
    ${emptyState}
    ${reading ? `<div class="metrics result-metrics">
      ${metric("MEAN DAILY SOLAR", `${fixed(reading.averageSolar, 2)} <small>kWh/m²/day</small>`, `${reading.solarDays.toLocaleString()} daily values`, "accent-amber")}
      ${metric("MEAN WIND AT 10 M", `${fixed(reading.averageWind10m, 2)} <small>m/s</small>`, `${reading.windDays.toLocaleString()} daily values`, "accent-blue")}
      ${metric("OBSERVATION COVERAGE", `${reading.evidenceCoverage}%`, "Solar and wind values present", "accent-teal")}
      ${metric("DAILY OBSERVATIONS", reading.recordCount.toLocaleString(), `${reading.startDate} to ${reading.endDate}`, "accent-blue")}
    </div>
    <section class="card card-pad assessment-main">
      <div class="card-title-row"><h2 class="card-title">Monthly climate means</h2>
        <select class="select chart-select" id="chart-variable" aria-label="Climate chart variable">
          <option value="solar">Solar irradiation</option><option value="wind10m">Wind speed at 10 m</option>
          <option value="temperature">Air temperature</option><option value="precipitation">Precipitation</option>
        </select>
      </div>
      <p class="card-subtitle">Calculated from available daily values in ${escapeHtml(state.readingSource)}.</p>
      <canvas id="climate-chart" class="climate-chart" aria-label="Monthly climate means chart"></canvas>
      <div class="source-period">Period ${escapeHtml(reading.startDate)} to ${escapeHtml(reading.endDate)}. Retrieved ${escapeHtml(formatDateTime(readingMeta?.retrievedAt))}.</div>
    </section>` : ""}
    ${climateComparison}
    ${terrain ? `<section class="card terrain-result-row"><div><span class="eyebrow">TERRAIN SAMPLE, SRTM 90 M</span><p>${fixed(terrain.minimum, 0)} to ${fixed(terrain.maximum, 0)} m elevation. ${fixed(terrain.relief, 0)} m local relief. ${fixed(calculateTerrainMetrics(terrain).meanSlope, 1)}° estimated mean slope.</p></div><button class="btn btn-secondary" data-action="explore">View terrain sample</button></section>` : ""}
    ${(reading || terrain) ? `<section class="card provenance-card">
      <div class="card-title-row"><h2 class="card-title">Data provenance and limits</h2><button class="text-button" data-action="library">Open daily readings</button></div>
      <div class="provenance-grid">
        <div><span>Climate source</span><strong>${escapeHtml(readingMeta?.source || "Not available")}</strong></div>
        <div><span>Climate coordinates</span><strong>${escapeHtml(readingMeta ? `${readingMeta.latitude}, ${readingMeta.longitude}` : "Not available")}</strong></div>
        <div><span>Terrain source</span><strong>${escapeHtml(state.terrainMeta?.source || "Not available")}</strong></div>
        <div><span>Climate retrieval time</span><strong>${escapeHtml(formatDateTime(readingMeta?.retrievedAt))}</strong></div>
      </div>
      <p class="table-note">Climate values are gridded estimates, not site measurements. Terrain slope is an estimate from a coarse elevation sample. This application does not evaluate project cost, land use, protected areas, grid access, permitting, energy yield, or site suitability.</p>
    </section>` : ""}`;
  bindActions();
  document.querySelector("#chart-variable")?.addEventListener("change", drawClimateChart);
  if (reading) drawClimateChart();
}

function renderCandidateZones() {
  view.innerHTML = `${pageHeading("Candidate zones", "Regional land screening is not included in this version.", '<button class="btn btn-secondary" data-action="explore">Open site explorer</button>')}
    ${notice("No candidate-zone scores or boundaries are generated because verified land-use, protected-area, grid, and settlement data are not connected.", true, "warning")}
    <section class="card card-pad">
      <h2 class="card-title">Inputs required before screening</h2>
      <p class="card-subtitle">A regional screen needs sourced, spatially aligned constraint layers and a documented method. Climate and elevation samples alone are not sufficient to rank land.</p>
      <div class="source-list">
        <div class="source-row"><div class="source-copy"><strong>Land cover and land use</strong><small>Current, licensed coverage with resolution and date.</small></div><span class="source-status">NOT CONNECTED</span></div>
        <div class="source-row"><div class="source-copy"><strong>Protected areas and settlements</strong><small>Verified boundaries and documented buffer rules.</small></div><span class="source-status">NOT CONNECTED</span></div>
        <div class="source-row"><div class="source-copy"><strong>Transmission and roads</strong><small>Network data with source dates and quality notes.</small></div><span class="source-status">NOT CONNECTED</span></div>
      </div>
    </section>`;
  bindActions();
}

function drawClimateChart() {
  const canvas = document.querySelector("#climate-chart");
  if (!canvas || !state.readings) return;
  const context = prepareCanvas(canvas);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  const variable = document.querySelector("#chart-variable")?.value || "solar";
  const rows = state.readings.monthly;
  const values = rows.map((row) => row[variable]).filter(Number.isFinite);
  if (!values.length) {
    context.fillStyle = "#586960";
    context.font = '10px "Segoe UI", sans-serif';
    context.fillText("No values returned for this variable.", 16, 25);
    return;
  }
  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  const range = Math.max(0.01, maximum - minimum);
  const plot = { left: 36, right: width - 15, top: 16, bottom: height - 27 };
  context.strokeStyle = "#d8e0da";
  context.fillStyle = "#748179";
  context.font = '8px "Segoe UI", sans-serif';
  context.textAlign = "center";
  for (let index = 0; index < 12; index += 1) {
    const x = plot.left + index * (plot.right - plot.left) / 11;
    context.beginPath();
    context.moveTo(x, plot.top);
    context.lineTo(x, plot.bottom);
    context.stroke();
    context.fillText(MONTHS[index], x, height - 8);
  }
  context.strokeStyle = "#d8e0da";
  context.beginPath();
  context.moveTo(plot.left, plot.bottom);
  context.lineTo(plot.right, plot.bottom);
  context.stroke();
  context.beginPath();
  context.strokeStyle = "#287454";
  context.lineWidth = 2;
  let started = false;
  rows.forEach((row, index) => {
    const value = row[variable];
    if (!Number.isFinite(value)) return;
    const x = plot.left + index * (plot.right - plot.left) / 11;
    const y = plot.bottom - (value - minimum) / range * (plot.bottom - plot.top - 8) - 4;
    if (started) context.lineTo(x, y);
    else { context.moveTo(x, y); started = true; }
  });
  context.stroke();
  rows.forEach((row, index) => {
    const value = row[variable];
    if (!Number.isFinite(value)) return;
    const x = plot.left + index * (plot.right - plot.left) / 11;
    const y = plot.bottom - (value - minimum) / range * (plot.bottom - plot.top - 8) - 4;
    context.beginPath();
    context.arc(x, y, 3, 0, Math.PI * 2);
    context.fillStyle = "#287454";
    context.fill();
  });
  const units = state.readings.parameters[variable === "solar" ? "ALLSKY_SFC_SW_DWN" : variable === "wind10m" ? "WS10M" : variable === "temperature" ? "T2M" : "PRECTOTCORR"].unit;
  context.textAlign = "left";
  context.fillStyle = "#586960";
  context.font = '8px "Segoe UI", sans-serif';
  context.fillText(`Range: ${fixed(minimum, 1)} to ${fixed(maximum, 1)} ${units}`, plot.left, 10);
}

function renderDataLibrary() {
  const availableSources = [
    state.powerReadings ? "NASA POWER" : null,
    state.era5Readings ? "Open-Meteo ERA5" : null
  ].filter(Boolean);
  if (!availableSources.includes(state.librarySource) && availableSources.length) {
    state.librarySource = state.readingSource;
  }
  const dataset = state.librarySource === "Open-Meteo ERA5" ? state.era5Readings : state.powerReadings;
  const metadata = state.librarySource === "Open-Meteo ERA5" ? state.era5Meta : state.powerMeta;
  const records = dataset?.records || [];
  const filtered = records.filter((row) => !state.librarySearch || row.date.includes(state.librarySearch));
  const pageSize = 30;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  state.libraryPage = Math.min(state.libraryPage, pageCount - 1);
  const from = state.libraryPage * pageSize;
  const shown = filtered.slice(from, from + pageSize);
  view.innerHTML = `${pageHeading("Measurement library", "Inspect, filter and export the source-preserved daily record.", '<button class="btn btn-secondary" data-action="export-library" ' + (!records.length ? "disabled" : "") + '>Export selected series</button>')}
    ${records.length ? notice(`${records.length.toLocaleString()} daily records. ${escapeHtml(state.librarySource)}. ${escapeHtml(dataset.summary.startDate)} to ${escapeHtml(dataset.summary.endDate)}. Retrieved ${formatDateTime(metadata?.retrievedAt)}.`) : notice("No readings saved yet. Run a fetch in Site explorer to populate this library.", true, "warning")}
    <section class="card library-summary">
      <div class="library-heading"><div><h2 class="card-title">${records.length ? `${escapeHtml(state.librarySource)} daily climate observations` : "Climate provider data"}</h2><p class="card-subtitle">Each row preserves its source date. Missing values are marked as not available. Solar units are normalized to kWh/m²/day.</p></div>
      <select class="select library-source-select" id="library-source" aria-label="Select climate data source">
        ${["NASA POWER", "Open-Meteo ERA5"].map((source) => `<option ${source === state.librarySource ? "selected" : ""} ${availableSources.includes(source) ? "" : "disabled"}>${source}</option>`).join("")}
      </select>
      <input class="input library-search" id="library-search" value="${escapeHtml(state.librarySearch)}" placeholder="Filter by date (YYYY-MM)" aria-label="Filter daily readings by date"></div>
      ${records.length ? `<div class="table-wrap library-table-wrap"><table class="results-table library-table">
        <thead><tr><th>Date</th><th>Solar irradiation<br><small>kWh/m²/day</small></th><th>Wind at 10 m<br><small>m/s</small></th><th>Air temperature<br><small>°C</small></th><th>Precipitation<br><small>mm/day</small></th></tr></thead>
        <tbody>${shown.map((row) => `<tr><td>${escapeHtml(row.date)}</td><td>${fixed(row.solar, 2)}</td><td>${fixed(row.wind10m, 2)}</td><td>${fixed(row.temperature, 1)}</td><td>${fixed(row.precipitation, 1)}</td></tr>`).join("")}</tbody>
      </table></div><div class="library-pagination"><span>Showing ${filtered.length ? from + 1 : 0} to ${Math.min(from + pageSize, filtered.length)} of ${filtered.length.toLocaleString()} records</span>
        <div><button class="btn btn-secondary pagination-btn" data-action="page-back" ${state.libraryPage === 0 ? "disabled" : ""}>Previous</button><span>Page ${state.libraryPage + 1} of ${pageCount}</span><button class="btn btn-secondary pagination-btn" data-action="page-next" ${state.libraryPage >= pageCount - 1 ? "disabled" : ""}>Next</button></div></div>`
      : '<div class="empty-hint">Fetch NASA POWER or ERA5 daily data to populate the full time series.</div>'}
    </section>
    <section class="card library-summary terrain-library-card">
      <div class="library-heading"><div><h2 class="card-title">SRTM raw elevation samples</h2><p class="card-subtitle">${state.terrain ? `${state.terrain.validPoints} valid points · ${escapeHtml(state.terrainMeta?.dataset || "srtm90m")} · ${state.site.radiusKm * 2} km sampling extent` : "No digital elevation model has been fetched for this location."}</p></div>
      <button class="btn btn-secondary" data-action="export-terrain" ${state.terrain ? "" : "disabled"}>Export elevation points</button></div>
      ${state.terrain ? `<div class="table-wrap terrain-table-wrap"><table class="results-table library-table">
        <thead><tr><th>Grid point</th><th>Latitude</th><th>Longitude</th><th>Elevation<br><small>m</small></th></tr></thead>
        <tbody>${state.terrain.elevations.map((elevation, index) => {
          const location = state.terrain.locations[index];
          return `<tr><td>${Math.floor(index / state.terrain.columns) + 1}, ${index % state.terrain.columns + 1}</td><td>${fixed(location?.latitude, 5)}</td><td>${fixed(location?.longitude, 5)}</td><td>${fixed(elevation, 1)}</td></tr>`;
        }).join("")}</tbody>
      </table></div>` : '<div class="empty-hint">Fetch SRTM terrain in Site explorer to access the complete elevation sample grid.</div>'}
    </section>
    <section class="card provenance-card"><div class="card-title-row"><h2 class="card-title">About these readings</h2><span class="small-tag">SOURCE METADATA</span></div>
      <div class="provenance-grid"><div><span>Source</span><strong>${escapeHtml(metadata?.source || "No provider selected")}</strong></div><div><span>Location</span><strong>${state.site.latitude.toFixed(5)}, ${state.site.longitude.toFixed(5)}</strong></div><div><span>Variables</span><strong>Solar, wind at 10 m, temperature, precipitation</strong></div><div><span>Important</span><strong>Gridded estimates, not local weather-station records</strong></div></div>
    </section>`;
  bindActions();
  document.querySelector("#library-source")?.addEventListener("change", (event) => {
    state.librarySource = event.target.value;
    state.libraryPage = 0;
    renderDataLibrary();
  });
  document.querySelector("#library-search")?.addEventListener("input", (event) => {
    state.librarySearch = event.target.value.trim();
    state.libraryPage = 0;
    const cursor = event.target.selectionStart;
    renderDataLibrary();
    const next = document.querySelector("#library-search");
    next?.focus();
    next?.setSelectionRange(cursor, cursor);
  });
  document.querySelector('[data-action="page-back"]')?.addEventListener("click", () => { state.libraryPage -= 1; renderDataLibrary(); });
  document.querySelector('[data-action="page-next"]')?.addEventListener("click", () => { state.libraryPage += 1; renderDataLibrary(); });
}

function renderAssistant() {
  const greeting = state.chat.length ? "" : `<div class="chat-message assistant-message"><div><strong>Google Gemini</strong><p>${state.readings ? `I can explain the source readings loaded for <b>${escapeHtml(state.site.name)}</b>, summarize solar and wind observations, and describe evidence limits.` : "Load climate or terrain readings to ask site-specific questions. Until then, I can explain what data this workspace needs without inventing results."} I do not make permitting, ownership, grid-connection, or engineering decisions.</p>
    <div class="quick-questions">${["Is this site reliable?", "What does the solar data say?", "Explain the wind readings", "What are the data limitations?"].map((question) => `<button class="quick-question" data-question="${escapeHtml(question)}">${escapeHtml(question)}</button>`).join("")}</div></div></div>`;
  const climateAvailable = Boolean(state.readings?.records?.length);
  const bothSourcesAvailable = Boolean(state.powerReadings?.records?.length && state.era5Readings?.records?.length);
  const terrainAvailable = Boolean(state.terrain?.elevations?.length);
  view.innerHTML = `${pageHeading("Research analyst", "Run deterministic local analysis or ask Gemini about the loaded evidence.", '<button class="btn btn-secondary" data-action="library">Open measurement library</button>')}
    ${notice(`Gemini sends your question and calculated summaries to Google. Daily readings are sent only for specific date or day-by-day questions. Set GEMINI_API_KEY locally; this app does not store your key. ${state.readings ? `Loaded climate source: ${escapeHtml(state.readingSource)}.` : "No climate readings are loaded."}`, true, "warning")}
    <section class="card card-pad python-tools-panel">
      <div class="card-title-row"><h2 class="card-title">Python data tools</h2><span class="small-tag">LOCAL ANALYSIS</span></div>
      <p class="card-subtitle">These checks run in the bundled Python service and do not send data to Google.</p>
      <div class="python-tool-actions">
        <button class="btn btn-secondary" data-ai-task="summarize" ${climateAvailable ? "" : "disabled"}>Summarize climate</button>
        <button class="btn btn-secondary" data-ai-task="compare" ${bothSourcesAvailable ? "" : "disabled"}>Compare sources</button>
        <button class="btn btn-secondary" data-ai-task="quality" ${climateAvailable ? "" : "disabled"}>Check gaps and anomalies</button>
        <button class="btn btn-secondary" data-ai-task="terrain" ${terrainAvailable ? "" : "disabled"}>Analyze terrain</button>
      </div>
      <div class="python-tool-actions model-actions">
        <button class="btn" data-ai-task="ai_summarize" ${climateAvailable ? "" : "disabled"}>Summarize with Gemini</button>
        <button class="btn" data-ai-task="ai_compare" ${bothSourcesAvailable ? "" : "disabled"}>Compare with Gemini</button>
      </div>
      <div id="python-task-result" class="python-task-result ${state.aiReport?.error ? "error" : ""}" ${state.aiReport ? "" : "hidden"} aria-live="polite">
        ${state.pythonBusyTask ? "Python service is working..." : state.aiReport ? `<strong>${escapeHtml(state.aiReport.provider || "Python analysis")}</strong><p>${escapeHtml(state.aiReport.report)}</p>${state.aiReport.dailyReadingsSent ? '<small>Daily readings were included in this Gemini request.</small>' : ""}` : ""}
      </div>
    </section>
    <section class="card chat-panel"><div class="chat-header"><div><strong>Gemini site assistant</strong><small>${state.readings ? "Grounded in loaded source data" : "Can explain the workspace without site readings"}</small></div><span class="local-badge">GOOGLE GEMINI</span></div>
      <div class="chat-scroll" id="chat-messages">${greeting}${state.chat.map((message) => `<div class="chat-message ${message.role === "user" ? "user-message" : "assistant-message"}"><div>${message.role === "assistant" ? "<strong>Google Gemini</strong>" : "<strong>You</strong>"}<p>${escapeHtml(message.text).replaceAll("\n", "<br>")}</p></div></div>`).join("")}</div>
      <form class="chat-form" id="chat-form"><input class="input" id="chat-input" maxlength="500" placeholder="Ask about solar, wind, terrain, evidence, or limitations" autocomplete="off" aria-label="Ask the site assistant" ${state.chatBusy ? "disabled" : ""}><button class="btn" type="submit" aria-label="Send message" ${state.chatBusy ? "disabled" : ""}>${state.chatBusy ? "Waiting" : "Send"}</button></form>
      <p class="chat-disclaimer">Answers are generated by Google Gemini from the question and relevant loaded data. Do not use them as professional or engineering advice. Daily data is included only when a question needs date-specific detail.</p>
    </section>`;
  bindActions();
  document.querySelector("#chat-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const input = document.querySelector("#chat-input");
    const question = input.value.trim();
    if (!question) return;
    askGemini(question);
  });
  document.querySelectorAll("[data-question]").forEach((button) => button.addEventListener("click", () => {
    if (!state.chatBusy) askGemini(button.dataset.question);
  }));
  document.querySelectorAll("[data-ai-task]").forEach((button) => button.addEventListener("click", () => runPythonTask(button.dataset.aiTask)));
}

function getPythonContext(task, question = "") {
  const availableDatasets = [
    state.powerReadings ? { source: "NASA POWER", records: state.powerReadings.records } : null,
    state.era5Readings ? { source: "Open-Meteo ERA5", records: state.era5Readings.records } : null
  ].filter(Boolean);
  const selectedDataset = state.readings ? {
    source: state.readingSource,
    records: state.readings.records
  } : null;
  const datasets = ["summarize", "quality", "ai_summarize"].includes(task)
    ? (selectedDataset ? [selectedDataset] : [])
    : availableDatasets;
  return {
    task,
    question,
    readingSource: state.readingSource,
    site: {
      name: state.site.name,
      latitude: state.site.latitude,
      longitude: state.site.longitude,
      radiusKm: state.site.radiusKm
    },
    datasets,
    terrain: state.terrain
  };
}

async function runPythonTask(task) {
  state.pythonBusyTask = task;
  state.aiReport = null;
  renderAssistant();
  try {
    if (!window.siteIntel?.runPythonTask) {
      throw new Error("The secure Electron-to-Python bridge is unavailable. Restart the desktop app with npm start.");
    }
    const result = await window.siteIntel.runPythonTask(getPythonContext(task));
    state.aiReport = result;
  } catch (error) {
    console.error("Python site analysis failed.", error);
    state.aiReport = { provider: task.startsWith("ai_") ? "Google Gemini" : "Python analysis", report: error.message, error: true };
  } finally {
    state.pythonBusyTask = null;
    if (state.page === "assistant") renderAssistant();
  }
}

async function askGemini(question) {
  if (state.chatBusy) return;
  state.chatBusy = true;
  state.chat.push({ role: "user", text: question });
  const responseIndex = state.chat.push({ role: "assistant", text: "Waiting for Google Gemini..." }) - 1;
  renderAssistant();
  const messages = document.querySelector("#chat-messages");
  if (messages) messages.scrollTop = messages.scrollHeight;
  try {
    if (!window.siteIntel?.runPythonTask) {
      throw new Error("The secure Electron-to-Python bridge is unavailable. Restart the desktop app with npm start.");
    }
    const result = await window.siteIntel.runPythonTask(getPythonContext("ai_answer", question));
    state.chat[responseIndex].text = `${result.report}${result.dailyReadingsSent ? "\n\nDaily readings were included in this request to Google." : ""}`;
  } catch (error) {
    console.error("Google Gemini could not answer this question.", error);
    state.chat[responseIndex].text = `Could not get a Gemini response: ${error.message}`;
  } finally {
    state.chatBusy = false;
    if (state.page === "assistant") {
      renderAssistant();
      const currentMessages = document.querySelector("#chat-messages");
      if (currentMessages) currentMessages.scrollTop = currentMessages.scrollHeight;
      document.querySelector("#chat-input")?.focus();
    }
  }
}

function renderDataSources() {
  const sources = DATASETS.map(([name, description, kind]) => [
    name,
    description,
    kind,
    name === "OpenStreetMap" ? "Live"
      : name === "NASA POWER" ? (state.powerMeta ? "Loaded" : "Not queried")
        : name === "Open-Meteo ERA5" ? (state.era5Meta ? "Loaded" : "Not queried")
          : (state.terrainMeta ? "Loaded" : "Not queried")
  ]);
  view.innerHTML = `${pageHeading("Provenance", "Provider lineage, retrieval metadata and study limitations.")}
    ${notice("Open-data endpoints need an internet connection and can change, rate-limit requests or have regional gaps. Source attribution and retrieval timestamps are preserved.")}
    <section class="card card-pad source-panel"><div class="card-title-row"><h2 class="card-title">Connected provider inventory</h2><span class="small-tag">NO API KEYS</span></div>
      <div class="source-list">${sources.map(([name, description, kind, status]) => `<div class="source-row">
        <div class="source-copy"><strong>${escapeHtml(name)}</strong><small>${escapeHtml(description)}</small></div><span class="source-kind">${escapeHtml(kind)}</span><span class="source-status ${status === "Loaded" || status.startsWith("Live") ? "source-active" : ""}">${escapeHtml(status.toUpperCase())}</span>
      </div>`).join("")}</div>
    </section>
    <section class="card provenance-card"><div class="card-title-row"><h2 class="card-title">Source notes</h2><span class="small-tag">ATTRIBUTION</span></div>
      <div class="source-notes"><p><strong>NASA POWER:</strong> global gridded solar/climate products. Solar irradiation is satellite-derived; meteorological parameters may be model/reanalysis products. Data resolution is coarser than a parcel and values are not a local sensor record.</p>
      <p><strong>Open-Meteo ERA5:</strong> historical ECMWF reanalysis, shown as a separate climate series. It is not a satellite sensor record; its daily radiation values are converted from MJ/m² to kWh/m² for comparison.</p>
      <p><strong>SRTM 90 m:</strong> elevation measurements from NASA's Shuttle Radar Topography Mission, provided here through Open Topo Data. Terrain sampling and slope estimates are indicative only.</p>
      <p><strong>OpenStreetMap:</strong> map tiles and community-maintained geographic data © OpenStreetMap contributors, licensed under the ODbL. Tile access is subject to the standard tile usage policy.</p></div>
      <div class="source-links"><a href="https://power.larc.nasa.gov/">NASA POWER ↗</a><a href="https://open-meteo.com/en/docs/historical-weather-api">ERA5 archive ↗</a><a href="https://www.opentopodata.org/">Open Topo Data ↗</a><a href="https://www.openstreetmap.org/copyright">OpenStreetMap attribution ↗</a></div>
    </section>`;
}

function renderHistory() {
  view.innerHTML = `${pageHeading("Audit log", "Previously executed site analyses recorded in this desktop profile.", '<button class="btn" data-action="explore">Start field analysis</button>')}
    <section class="card card-pad"><div class="card-title-row"><h2 class="card-title">Recent site data fetches</h2><span class="small-tag">LOCAL HISTORY</span></div>
      ${state.history.length ? state.history.map((run, index) => `<div class="history-row">
        <span class="history-copy"><strong>${escapeHtml(run.site.name)}</strong><small>${run.site.latitude.toFixed(4)}, ${run.site.longitude.toFixed(4)}. ${formatDateTime(run.timestamp)}</small></span>
        <span class="demo-tag ${run.status === "failed" || run.errors?.length ? "history-warning" : "history-live"}">${run.status === "failed" ? "FAILED" : run.errors?.length ? "PARTIAL" : "COMPLETE"}</span>
        <button class="text-button" data-history-index="${index}">Open</button>
      </div>`).join("") : '<div class="empty-hint">No site data fetches yet. Set a location and fetch readings to create the first history record.</div>'}
    </section>`;
  bindActions();
  document.querySelectorAll("[data-history-index]").forEach((button) => button.addEventListener("click", () => {
    const run = state.history[Number(button.dataset.historyIndex)];
    state.site = { ...run.site };
    clearSiteReadings();
    saveSession();
    navigate("site-explorer");
    showToast("Location restored. Fetch fresh readings to reopen this site's data.");
  }));
}

async function renderConfiguration() {
  view.innerHTML = `${pageHeading("System", "Local model configuration and workspace storage.")}<section class="card card-pad"><p class="card-subtitle">Loading configuration…</p></section>`;
  if (!window.siteIntel?.getConfiguration) {
    view.innerHTML = `${pageHeading("System", "Local model configuration and workspace storage.")}${notice("Configuration details are available in the Electron desktop app.", true, "warning")}`
    return;
  }
  try {
    const config = await window.siteIntel.getConfiguration();
    if (state.page !== "settings") return;
    view.innerHTML = `${pageHeading("System", "Local model configuration and workspace storage.")}
      <section class="card card-pad configuration-card">
        <div class="card-title-row"><h2 class="card-title">Gemini API</h2><span class="run-status ${config.geminiConfigured ? "status-complete" : "status-pending"}">${config.geminiConfigured ? "Configured" : "Not configured"}</span></div>
        <p class="card-subtitle">The API key is read by the local Python backend only. It is not shown in this window or exposed to the renderer.</p>
        <div class="config-detail"><span>Configuration file</span><code>${escapeHtml(config.envPath)}</code></div>
        <div class="config-detail"><span>Model</span><code>${escapeHtml(config.model)}</code></div>
        <ol class="config-instructions"><li>Open the configuration folder.</li><li>Create a file named <code>.env</code> (not <code>.env.txt</code>).</li><li>Add <code>GEMINI_API_KEY=your-key</code> and save the file.</li><li>Restart Site Intelligence for the change to take effect.</li></ol>
        <button class="btn btn-secondary" data-action="open-config-folder">Open configuration folder</button>
        ${config.packaged ? "" : '<p class="table-note">For development, copy the project’s <code>.env.example</code> to <code>.env</code> in the project root instead.</p>'}
      </section>
      <section class="card card-pad configuration-card">
        <h2 class="card-title">Data storage</h2>
        <p class="card-subtitle">Bookmarks, retrieved climate and terrain data, recent run history, and Python agent outputs are saved in a local SQLite database. The database is separate from <code>.env</code> and remains on this device.</p>
        <div class="config-detail"><span>SQLite database</span><code>${escapeHtml(config.databasePath || "Not available")}</code></div>
        <p class="table-note">Existing browser-stored workspace data is copied into SQLite on first launch. The original browser storage is left untouched as a migration backup. No remote database server is used.</p>
      </section>`;
    document.querySelector('[data-action="open-config-folder"]')?.addEventListener("click", async () => {
      try {
        await window.siteIntel.openConfigurationFolder();
      } catch (error) {
        console.error("Could not open the configuration folder.", error);
        showToast(error.message);
      }
    });
  } catch (error) {
    console.error("Could not read application configuration status.", error);
    view.innerHTML = `${pageHeading("System", "Local model configuration and workspace storage.")}${notice(`Configuration status could not be loaded: ${escapeHtml(error.message)}`, true, "warning")}`
  }
}

function bindActions() {
  document.querySelectorAll('[data-action="explore"]').forEach((button) => button.addEventListener("click", () => navigate("site-explorer")));
  document.querySelectorAll('[data-action="assistant"]').forEach((button) => button.addEventListener("click", () => navigate("assistant")));
  document.querySelectorAll('[data-action="results"]').forEach((button) => button.addEventListener("click", () => navigate("results")));
  document.querySelectorAll('[data-action="library"]').forEach((button) => button.addEventListener("click", () => navigate("data-library")));
  document.querySelectorAll('[data-action="bookmarks"]').forEach((button) => button.addEventListener("click", () => navigate("bookmarks")));
  document.querySelectorAll('[data-action="history"]').forEach((button) => button.addEventListener("click", () => navigate("history")));
  document.querySelectorAll('[data-action="bookmark-site"]').forEach((button) => button.addEventListener("click", toggleSiteBookmark));
  document.querySelectorAll('[data-action="export-report"]').forEach((button) => button.addEventListener("click", exportFieldReport));
  document.querySelectorAll('[data-action="export-readings"]').forEach((button) => button.addEventListener("click", () => exportReadings()));
  document.querySelectorAll('[data-action="export-library"]').forEach((button) => button.addEventListener("click", () => exportReadings(state.librarySource)));
  document.querySelectorAll('[data-action="export-terrain"]').forEach((button) => button.addEventListener("click", exportTerrain));
  document.querySelectorAll("[data-open-bookmark]").forEach((button) => button.addEventListener("click", () => openBookmarkedSite(button.dataset.openBookmark)));
}

async function exportFieldReport() {
  if (!state.lastRun || !(state.powerReadings || state.era5Readings || state.terrain)) {
    showToast("Run a site analysis with available readings before creating a field report.");
    return;
  }
  if (!window.siteIntel?.exportFieldReport) {
    showToast("Field report export is available in the Electron desktop app.");
    return;
  }
  const datasets = [
    state.powerReadings ? {
      source: "NASA POWER", metadata: state.powerMeta, summary: state.powerReadings.summary, monthly: state.powerReadings.monthly,
      validDays: Object.fromEntries(["solar", "wind10m", "temperature", "precipitation"].map((key) => [key, state.powerReadings.records.filter((row) => Number.isFinite(row[key])).length]))
    } : null,
    state.era5Readings ? {
      source: "Open-Meteo ERA5", metadata: state.era5Meta, summary: state.era5Readings.summary, monthly: state.era5Readings.monthly,
      validDays: Object.fromEntries(["solar", "wind10m", "temperature", "precipitation"].map((key) => [key, state.era5Readings.records.filter((row) => Number.isFinite(row[key])).length]))
    } : null
  ].filter(Boolean);
  try {
    const result = await window.siteIntel.exportFieldReport({
      site: state.site,
      run: state.lastRun,
      datasets,
      agents: state.agentResults.map(({ id, name, status, summary }) => ({ id, name, status, summary })),
      qualityResults: state.agentResults.find((agent) => agent.id === "data-quality-agent")?.output || [],
      terrain: state.terrain ? {
        rows: state.terrain.rows,
        columns: state.terrain.columns,
        validPoints: state.terrain.validPoints,
        minimum: state.terrain.minimum,
        maximum: state.terrain.maximum,
        relief: state.terrain.relief,
        meanEstimatedSlopeDeg: calculateTerrainMetrics(state.terrain).meanSlope,
        p90EstimatedSlopeDeg: calculateTerrainMetrics(state.terrain).p90Slope
      } : null,
      terrainMeta: state.terrainMeta
    });
    if (result.canceled) return;
    showToast(`Field report saved to ${result.filePath}`);
  } catch (error) {
    console.error("Could not export the site field report.", error);
    showToast(`Field report could not be saved: ${error.message}`);
  }
}

function exportReadings(source = state.readingSource) {
  const readings = source === "Open-Meteo ERA5" ? state.era5Readings : state.powerReadings;
  const metadata = source === "Open-Meteo ERA5" ? state.era5Meta : state.powerMeta;
  if (!readings?.records?.length) {
    showToast("Fetch daily readings before exporting.");
    return;
  }
  const rows = [
    ["date", "solar_irradiation_kWh_m2_day", "wind_speed_10m_m_s", "air_temperature_2m_C", "precipitation_mm_day"],
    ...readings.records.map((row) => [row.date, row.solar ?? "", row.wind10m ?? "", row.temperature ?? "", row.precipitation ?? ""])
  ];
  const provenance = `# Source: ${source}; retrieved ${metadata?.retrievedAt || "unknown"}; location ${state.site.latitude},${state.site.longitude}; period ${readings.summary.startDate} to ${readings.summary.endDate}\n`;
  const filenameSource = source.toLowerCase().replaceAll(" ", "-");
  downloadFile(`site-intelligence-${filenameSource}-readings.csv`, provenance + rows.map((row) => row.map(csvCell).join(",")).join("\n"));
  showToast(`${readings.records.length.toLocaleString()} daily ${source} records exported.`);
}

function exportTerrain() {
  if (!state.terrain?.locations?.length) {
    showToast("Fetch a terrain grid with source coordinates before exporting.");
    return;
  }
  const rows = [
    ["grid_row", "grid_column", "latitude", "longitude", "elevation_m", "source_dataset"],
    ...state.terrain.elevations.map((elevation, index) => {
      const location = state.terrain.locations[index];
      return [
        Math.floor(index / state.terrain.columns) + 1,
        index % state.terrain.columns + 1,
        location?.latitude ?? "",
        location?.longitude ?? "",
        elevation ?? "",
        state.terrainMeta?.dataset || "srtm90m"
      ];
    })
  ];
  downloadFile(
    "site-intelligence-srtm-elevation-grid.csv",
    `# Source: ${state.terrainMeta?.source || "SRTM 90 m"}; retrieved ${state.terrainMeta?.retrievedAt || "unknown"}; site ${state.site.latitude},${state.site.longitude}; extent ${state.site.radiusKm * 2} km\n${rows.map((row) => row.map(csvCell).join(",")).join("\n")}`
  );
  showToast(`${state.terrain.validPoints} SRTM elevation points exported.`);
}

function downloadFile(filename, content) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function csvCell(value) {
  return `"${String(value).replaceAll('"', '""')}"`;
}

function fixed(value, digits = 1) {
  return Number.isFinite(value) ? Number(value).toFixed(digits) : "Not available";
}

function formatDateTime(value) {
  if (!value) return "Not available";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not available" : new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

let toastTimer;
function showToast(message) {
  document.querySelector(".toast")?.remove();
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.setAttribute("role", "status");
  toast.textContent = message;
  document.body.append(toast);
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.remove(), 3500);
}

window.addEventListener("resize", () => {
  if (state.map) state.map.invalidateSize();
  drawTerrain();
  drawClimateChart();
});

initializeSession();
