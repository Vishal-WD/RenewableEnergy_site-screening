const ALLOWED_SOURCE_HOSTS = new Set([
  "power.larc.nasa.gov",
  "open-meteo.com",
  "www.opentopodata.org",
  "www.openstreetmap.org"
]);

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function finite(value, digits = 2) {
  return Number.isFinite(value) ? Number(value).toFixed(digits) : "Not available";
}

function count(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function validateReportPayload(input) {
  if (!input || typeof input !== "object" || !input.site || !input.run) {
    throw new Error("A site and completed or partial run are required to create a field report.");
  }
  const latitude = Number(input.site.latitude);
  const longitude = Number(input.site.longitude);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw new Error("The field report site coordinates are invalid.");
  }
  if (!Array.isArray(input.datasets) || input.datasets.length > 2) {
    throw new Error("The field report must contain at most two climate datasets.");
  }
  return {
    site: {
      name: String(input.site.name || "Unnamed site").slice(0, 100),
      latitude,
      longitude,
      radiusKm: Number(input.site.radiusKm)
    },
    run: {
      id: String(input.run.id || "Not available").slice(0, 120),
      timestamp: String(input.run.timestamp || "").slice(0, 40),
      status: String(input.run.status || (Array.isArray(input.run.errors) && input.run.errors.length ? "partial" : "completed")).slice(0, 20),
      errors: Array.isArray(input.run.errors) ? input.run.errors.slice(0, 20).map((error) => String(error).slice(0, 500)) : []
    },
    datasets: input.datasets.filter((dataset) => dataset && typeof dataset === "object").map((dataset) => ({
      source: String(dataset.source || "Unknown source").slice(0, 100),
      metadata: dataset.metadata && typeof dataset.metadata === "object" ? dataset.metadata : {},
      summary: dataset.summary && typeof dataset.summary === "object" ? dataset.summary : {},
      monthly: Array.isArray(dataset.monthly) ? dataset.monthly.slice(0, 12) : [],
      validDays: dataset.validDays && typeof dataset.validDays === "object" ? dataset.validDays : {}
    })),
    agents: Array.isArray(input.agents) ? input.agents.slice(0, 10).map((agent) => ({
      name: String(agent?.name || "Analysis agent").slice(0, 100),
      status: String(agent?.status || "not available").slice(0, 20),
      summary: String(agent?.summary || "").slice(0, 500)
    })) : [],
    qualityResults: Array.isArray(input.qualityResults) ? input.qualityResults.slice(0, 2).map((result) => ({
      source: String(result?.source || "Unknown source").slice(0, 100),
      recordCount: count(result?.recordCount),
      missingValueCount: count(result?.missingValueCount),
      dateGapCount: count(result?.dateGapCount),
      anomalyFlagCount: count(result?.anomalyFlagCount)
    })) : [],
    terrain: input.terrain && typeof input.terrain === "object" ? input.terrain : null,
    terrainMeta: input.terrainMeta && typeof input.terrainMeta === "object" ? input.terrainMeta : null
  };
}

function sourceLink(metadata) {
  const value = metadata?.sourceUrl;
  if (typeof value !== "string") return "";
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !ALLOWED_SOURCE_HOSTS.has(url.hostname)) return "";
    return `<a href="${escapeHtml(url.href)}">${escapeHtml(url.href)}</a>`;
  } catch {
    return "";
  }
}

function climateRows(datasets) {
  if (!datasets.length) return "<p>No climate readings were available in this run.</p>";
  return datasets.map((dataset) => {
    const summary = dataset.summary;
    const variables = [
      ["Solar irradiation", summary.averageSolar, "kWh/m²/day", dataset.validDays.solar],
      ["Wind speed at 10 m", summary.averageWind10m, "m/s", dataset.validDays.wind10m],
      ["Air temperature", summary.averageTemperature, "°C", dataset.validDays.temperature],
      ["Precipitation", summary.averagePrecipitation, "mm/day", dataset.validDays.precipitation]
    ];
    const sourceMeta = dataset.metadata;
    return `<h3>${escapeHtml(dataset.source)}</h3>
      <p>Period: ${escapeHtml(summary.startDate || "Not available")} to ${escapeHtml(summary.endDate || "Not available")} · ${Number.isFinite(summary.recordCount) ? summary.recordCount : 0} daily records · Retrieved ${escapeHtml(sourceMeta.retrievedAt || "Not available")}.</p>
      <table><thead><tr><th>Measure</th><th>Mean</th><th>Valid days</th></tr></thead><tbody>
      ${variables.map(([label, value, unit, validDays]) => {
        const coverage = Number.isFinite(validDays) && summary.recordCount > 0
          ? ` (${(validDays / summary.recordCount * 100).toFixed(1)}%)`
          : "";
        return `<tr><td>${label}</td><td>${finite(value)} ${unit}</td><td>${Number.isFinite(validDays) ? `${validDays}${coverage}` : "Not reported"}</td></tr>`;
      }).join("")}
      </tbody></table>
      ${dataset.monthly.length ? `<h4>Monthly means</h4><table><thead><tr><th>Month</th><th>Solar<br>kWh/m²/day</th><th>Wind at 10 m<br>m/s</th><th>Temperature<br>°C</th><th>Precipitation<br>mm/day</th></tr></thead><tbody>
      ${dataset.monthly.map((month) => `<tr><td>${escapeHtml(month.month)}</td><td>${finite(month.solar)}</td><td>${finite(month.wind10m)}</td><td>${finite(month.temperature)}</td><td>${finite(month.precipitation)}</td></tr>`).join("")}
      </tbody></table>` : ""}
      <p class="source-link">Source: ${sourceLink(sourceMeta) || escapeHtml(sourceMeta.source || dataset.source)}</p>`;
  }).join("");
}

function terrainSection(terrain, metadata, site) {
  if (!terrain) return "<p>No terrain sample was available in this run.</p>";
  return `<p>Source: ${escapeHtml(metadata?.source || "Not available")} · Retrieved ${escapeHtml(metadata?.retrievedAt || "Not available")}.</p>
    <table><tbody>
      <tr><th>Elevation range</th><td>${finite(terrain.minimum, 0)} to ${finite(terrain.maximum, 0)} m</td></tr>
      <tr><th>Local relief within sample</th><td>${finite(terrain.relief, 0)} m</td></tr>
      <tr><th>Valid elevation points</th><td>${Number.isFinite(terrain.validPoints) ? terrain.validPoints : "Not available"} of ${Number(terrain.rows) * Number(terrain.columns)}</td></tr>
      <tr><th>Estimated mean slope</th><td>${finite(terrain.meanEstimatedSlopeDeg, 1)}°</td></tr>
      <tr><th>Estimated p90 slope</th><td>${finite(terrain.p90EstimatedSlopeDeg, 1)}°</td></tr>
      <tr><th>Sampling radius</th><td>${finite(metadata?.samplingRadiusKm ?? site.radiusKm, 1)} km</td></tr>
    </tbody></table>
    <p class="caution">Coarse elevation samples and derived slope are indicative only; they are not a parcel survey or detailed engineering DEM.</p>`;
}

function comparisonSection(datasets) {
  if (datasets.length < 2) return "";
  const first = datasets[0];
  const second = datasets[1];
  const rows = [
    ["Solar irradiation", first.summary.averageSolar, second.summary.averageSolar, "kWh/m²/day"],
    ["Wind speed at 10 m", first.summary.averageWind10m, second.summary.averageWind10m, "m/s"],
    ["Air temperature", first.summary.averageTemperature, second.summary.averageTemperature, "°C"],
    ["Precipitation", first.summary.averagePrecipitation, second.summary.averagePrecipitation, "mm/day"]
  ];
  return `<h2>Climate product comparison</h2>
    <p>These are separate products. Differences do not establish which dataset is more accurate.</p>
    <table><thead><tr><th>Measure</th><th>${escapeHtml(first.source)}</th><th>${escapeHtml(second.source)}</th><th>Difference</th></tr></thead><tbody>
      ${rows.map(([label, left, right, unit]) => `<tr><td>${label}</td><td>${finite(left)} ${unit}</td><td>${finite(right)} ${unit}</td><td>${Number.isFinite(left) && Number.isFinite(right) ? `${(right - left >= 0 ? "+" : "") + (right - left).toFixed(2)} ${unit}` : "Not available"}</td></tr>`).join("")}
    </tbody></table>`;
}

function qualitySection(results) {
  if (!results.length) return "<p>The Python Data Quality Agent did not return quality results for this run.</p>";
  return `<table><thead><tr><th>Source</th><th>Records</th><th>Missing values</th><th>Calendar gaps</th><th>Statistical flags</th></tr></thead><tbody>
    ${results.map((result) => `<tr><td>${escapeHtml(result.source)}</td><td>${Number.isFinite(result.recordCount) ? result.recordCount : "Not available"}</td><td>${Number.isFinite(result.missingValueCount) ? result.missingValueCount : "Not available"}</td><td>${Number.isFinite(result.dateGapCount) ? result.dateGapCount : "Not available"}</td><td>${Number.isFinite(result.anomalyFlagCount) ? result.anomalyFlagCount : "Not available"}</td></tr>`).join("")}
    </tbody></table><p class="caution">Statistical flags are prompts for review and do not prove source-data errors. Calendar gaps describe gaps between returned dates.</p>`;
}

function buildReportHtml(report) {
  const status = report.run.status === "failed" ? "Failed" : report.run.errors.length ? "Partial results" : "Completed";
  const errors = report.run.errors.length
    ? `<ul>${report.run.errors.map((error) => `<li>${escapeHtml(error)}</li>`).join("")}</ul>`
    : "<p>No provider errors were recorded for this run.</p>";
  const sourceRows = report.datasets.map((dataset) =>
    `<li>${escapeHtml(dataset.source)} — ${escapeHtml(dataset.metadata.dataset || dataset.metadata.period?.start || "source details unavailable")}; ${escapeHtml(dataset.metadata.retrievedAt || "retrieval time unavailable")}${sourceLink(dataset.metadata) ? `; ${sourceLink(dataset.metadata)}` : ""}</li>`
  );
  if (report.terrainMeta) {
    sourceRows.push(`<li>${escapeHtml(report.terrainMeta.source || "Terrain source")} — ${escapeHtml(report.terrainMeta.dataset || "elevation sample")}; ${escapeHtml(report.terrainMeta.retrievedAt || "retrieval time unavailable")}${sourceLink(report.terrainMeta) ? `; ${sourceLink(report.terrainMeta)}` : ""}</li>`);
  }
  const sources = sourceRows.length ? `<ul>${sourceRows.join("")}</ul>` : "<p>No data source returned usable readings.</p>";
  const agentActivity = report.agents.length
    ? `<ul>${report.agents.map((agent) => `<li><strong>${escapeHtml(agent.name)}</strong> — ${escapeHtml(agent.status)}. ${escapeHtml(agent.summary)}</li>`).join("")}</ul>`
    : "<p>No Python agent outputs were attached to this run.</p>";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Site field report</title>
    <style>
      @page { size: A4; margin: 18mm 15mm; }
      * { box-sizing: border-box; }
      body { margin: 0; color: #23332d; font: 10pt/1.5 "Segoe UI", Arial, sans-serif; }
      h1 { margin: 0 0 6px; color: #173c31; font-size: 25pt; }
      h2 { margin: 22px 0 8px; padding-bottom: 5px; color: #173c31; border-bottom: 1px solid #d5dfd9; font-size: 15pt; }
      h3 { margin: 15px 0 4px; font-size: 12pt; }
      h4 { margin: 12px 0 4px; font-size: 10pt; }
      p { margin: 5px 0 9px; }
      .kicker { color: #507365; font-size: 9pt; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
      .meta { color: #5b6b64; }
      .status { display: inline-block; margin: 10px 0; padding: 4px 8px; color: #173c31; background: #e8f1eb; font-weight: 700; }
      table { width: 100%; margin: 7px 0 12px; border-collapse: collapse; }
      th, td { padding: 6px 7px; border: 1px solid #dce4df; text-align: left; vertical-align: top; }
      th { background: #f0f4f1; font-weight: 650; }
      .source-link { color: #52665c; font-size: 8pt; overflow-wrap: anywhere; }
      a { color: #285d49; }
      .caution { padding: 9px; background: #f5f4ed; color: #5f5a43; }
      .limits { margin-top: 8px; padding: 10px; background: #f3f5f3; }
      .footer { margin-top: 22px; padding-top: 8px; border-top: 1px solid #d5dfd9; color: #68766f; font-size: 8pt; }
    </style></head><body>
    <p class="kicker">Site Intelligence · Field report</p>
    <h1>${escapeHtml(report.site.name)}</h1>
    <p class="meta">${report.site.latitude.toFixed(5)}°, ${report.site.longitude.toFixed(5)}° · Run ${escapeHtml(report.run.id)}</p>
    <p class="meta">Generated ${escapeHtml(new Date().toISOString())} · Run date ${escapeHtml(report.run.timestamp || "Not available")}</p>
    <span class="status">${status}</span>
    <h2>Summary</h2>
    <p>This report summarizes the climate and terrain data available for the selected site and run. It does not determine land availability or project suitability.</p>
    <h2>Climate observations</h2>${climateRows(report.datasets)}
    ${comparisonSection(report.datasets)}
    <h2>Terrain sample</h2>${terrainSection(report.terrain, report.terrainMeta, report.site)}
    <h2>Data quality checks</h2>${qualitySection(report.qualityResults)}
    <h2>Python agent activity</h2>${agentActivity}
    <h2>Data sources and run status</h2>${sources}${errors}
    <div class="limits"><strong>Interpretation limits</strong>
      <p>Climate values are gridded estimates, not on-site measurements. Wind readings are at 10 m, not turbine hub height. Terrain samples are coarse and indicative. This report does not assess land ownership or availability, protected areas, community impacts, grid access, permitting, engineering safety, energy yield, or project cost.</p>
      <p>Provider differences do not establish which dataset is more accurate. Statistical flags, if reviewed in the application, do not prove a source-data error.</p>
    </div>
    <p class="footer">Prepared from locally stored application results. All measurements and summaries are limited to the sources, dates, and returned records shown above.</p>
    </body></html>`;
}

function reportFilename(siteName, timestamp) {
  const safeName = String(siteName || "site")
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "-")
    .replace(/[. ]+$/g, "")
    .trim()
    .slice(0, 70) || "site";
  const date = /^\d{4}-\d{2}-\d{2}/.exec(String(timestamp || ""));
  return `${safeName}-field-report-${date ? date[0] : "latest"}.pdf`;
}

module.exports = { buildReportHtml, reportFilename, validateReportPayload };
