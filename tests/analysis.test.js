const test = require("node:test");
const assert = require("node:assert/strict");
const SiteAnalysis = require("../analysis");

test("summarizes daily NASA POWER readings and preserves missing values", () => {
  const result = SiteAnalysis.summarizePowerResponse({
    properties: {
      parameter: {
        ALLSKY_SFC_SW_DWN: { "20240101": 5, "20240102": -999 },
        WS10M: { "20240101": 4, "20240102": 6 },
        T2M: { "20240101": 20, "20240102": 22 },
        PRECTOTCORR: { "20240101": 1, "20240102": 3 }
      }
    }
  });

  assert.equal(result.records.length, 2);
  assert.equal(result.records[0].date, "2024-01-01");
  assert.equal(result.records[1].solar, null);
  assert.equal(result.summary.averageSolar, 5);
  assert.equal(result.summary.averageWind10m, 5);
  assert.equal(result.summary.averageTemperature, 21);
  assert.equal(result.summary.averagePrecipitation, 2);
  assert.equal(result.summary.evidenceCoverage, 75);
  assert.equal(result.monthly[0].solar, 5);
  assert.equal(result.yearly[0].year, "2024");
});

test("normalizes ERA5 daily radiation and wind units", () => {
  const result = SiteAnalysis.summarizeEra5Response({
    daily_units: { wind_speed_10m_mean: "km/h" },
    daily: {
      time: ["2024-01-01", "2024-01-02"],
      shortwave_radiation_sum: [18, null],
      wind_speed_10m_mean: [3.6, 7.2],
      temperature_2m_mean: [20, 22],
      precipitation_sum: [null, 4]
    }
  });

  assert.equal(result.records[0].solar, 5);
  assert.equal(result.records[1].solar, null);
  assert.equal(result.records[0].wind10m, 1);
  assert.equal(result.summary.averageTemperature, 21);
  assert.equal(result.records[0].precipitation, null);
  assert.equal(result.summary.evidenceCoverage, 75);
});

test("rejects empty or malformed climate responses", () => {
  assert.throws(() => SiteAnalysis.summarizePowerResponse(null), /no daily parameter data/);
  assert.throws(() => SiteAnalysis.summarizePowerResponse({ properties: { parameter: {} } }), /no daily observations/);
  assert.throws(() => SiteAnalysis.summarizeEra5Response({ daily: { time: [] } }), /no daily ERA5 observations/);
});

test("summarizes only valid terrain points and rejects incomplete grids", () => {
  const results = Array.from({ length: 81 }, (_, index) => ({
    elevation: index === 4 ? null : index,
    location: { lat: 13 + index / 100, lng: 80 + index / 100 }
  }));
  const terrain = SiteAnalysis.summarizeTerrain({ status: "OK", results });

  assert.equal(terrain.rows, 9);
  assert.equal(terrain.columns, 9);
  assert.equal(terrain.validPoints, 80);
  assert.equal(terrain.minimum, 0);
  assert.equal(terrain.maximum, 80);
  assert.equal(terrain.elevations[4], null);
  assert.equal(terrain.locations.length, 81);
  assert.throws(() => SiteAnalysis.summarizeTerrain({ status: "OK", results: results.slice(0, 80) }), /80 of 81/);
  assert.throws(() => SiteAnalysis.summarizeTerrain({ status: "SERVER_ERROR", error: "unavailable" }), /unavailable/);
});

test("reports no climate coverage for an empty record set", () => {
  const result = SiteAnalysis.summarizeRecords([]);
  assert.equal(result.summary.recordCount, 0);
  assert.equal(result.summary.evidenceCoverage, 0);
  assert.equal(result.summary.averageSolar, null);
  assert.equal(result.summary.startDate, null);
});
