const test = require("node:test");
const assert = require("node:assert/strict");
const { buildReportHtml, reportFilename, validateReportPayload } = require("../report");

const reportInput = {
  site: { name: "North <Site>", latitude: 13.08, longitude: 80.27, radiusKm: 5 },
  run: { id: "run-1", timestamp: "2026-11-07T04:00:00.000Z", errors: [] },
  datasets: [{
    source: "NASA POWER",
    metadata: { source: "NASA POWER", sourceUrl: "https://power.larc.nasa.gov/", retrievedAt: "2026-11-07T04:00:00.000Z" },
    summary: {
      averageSolar: 5.2, solarDays: 1800, averageWind10m: 4.1, windDays: 1800,
      averageTemperature: 25, averagePrecipitation: 2, recordCount: 1825,
      startDate: "2021-01-01", endDate: "2025-12-31"
    },
    monthly: [{ month: "Jan", solar: 5.2, wind10m: 4.1, temperature: 25, precipitation: 2 }]
  }],
  agents: [{ name: "Climate Summary Agent", status: "completed", summary: "Calculated source summaries." }],
  qualityResults: [{ source: "NASA POWER", recordCount: 1825, missingValueCount: 2, dateGapCount: 1, anomalyFlagCount: 3 }],
  terrain: { rows: 9, columns: 9, validPoints: 80, minimum: 10, maximum: 40, relief: 30 },
  terrainMeta: { source: "SRTM 90 m", retrievedAt: "2026-11-07T04:00:00.000Z", samplingRadiusKm: 5 }
};

test("validates field report and includes source-backed results", () => {
  const report = validateReportPayload(reportInput);
  const html = buildReportHtml(report);
  assert.match(html, /North &lt;Site&gt;/);
  assert.match(html, /NASA POWER/);
  assert.match(html, /5\.20 kWh\/m²\/day/);
  assert.match(html, /Data quality checks/);
  assert.match(html, /Climate Summary Agent/);
  assert.match(html, /Statistical flags/);
  assert.match(html, /Interpretation limits/);
  assert.match(html, /https:\/\/power\.larc\.nasa\.gov\//);
});

test("escapes untrusted report strings and rejects unsafe source links", () => {
  const payload = structuredClone(reportInput);
  payload.site.name = '<img src=x onerror="alert(1)">';
  payload.datasets[0].metadata.sourceUrl = "javascript:alert(1)";
  const html = buildReportHtml(validateReportPayload(payload));
  assert.doesNotMatch(html, /<img src=x/);
  assert.doesNotMatch(html, /href="javascript:/);
});

test("rejects invalid coordinates and creates a filesystem-safe name", () => {
  assert.throws(() => validateReportPayload({
    ...reportInput, site: { ...reportInput.site, latitude: 91 }
  }), /coordinates are invalid/);
  assert.equal(reportFilename("../North: Site", "2026-11-07T00:00:00Z"), "..-North- Site-field-report-2026-11-07.pdf");
});
