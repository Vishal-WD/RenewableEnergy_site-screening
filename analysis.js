(function exposeSiteAnalysis() {
  const POWER_PARAMETERS = Object.freeze({
    ALLSKY_SFC_SW_DWN: { label: "Solar irradiation", unit: "kWh/m²/day" },
    WS10M: { label: "Wind speed at 10 m", unit: "m/s" },
    T2M: { label: "Air temperature", unit: "°C" },
    PRECTOTCORR: { label: "Precipitation", unit: "mm/day" }
  });

  function toReading(value) {
    if (value === null || value === undefined || value === "") return null;
    const number = Number(value);
    return Number.isFinite(number) && number > -900 ? number : null;
  }

  function summarizePowerResponse(response) {
    const parameters = response?.properties?.parameter;
    if (!parameters || typeof parameters !== "object") {
      throw new Error("NASA POWER returned no daily parameter data for this location.");
    }

    const dates = Object.keys(parameters.ALLSKY_SFC_SW_DWN || parameters.T2M || {}).sort();
    if (dates.length === 0) {
      throw new Error("NASA POWER returned no daily observations for the requested period.");
    }

    const records = dates.map((date) => {
      const read = (key) => toReading(parameters[key]?.[date]);
      return {
        date: `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`,
        solar: read("ALLSKY_SFC_SW_DWN"),
        wind10m: read("WS10M"),
        temperature: read("T2M"),
        precipitation: read("PRECTOTCORR")
      };
    });

    return summarizeRecords(records);
  }

  function summarizeEra5Response(response) {
    const daily = response?.daily;
    if (!Array.isArray(daily?.time) || daily.time.length === 0) {
      throw new Error("Open-Meteo returned no daily ERA5 observations for this location.");
    }
    const windUnit = response.daily_units?.wind_speed_10m_mean || "m/s";
    const windFactor = windUnit.toLowerCase() === "km/h" ? 1 / 3.6 : 1;
    const records = daily.time.map((date, index) => {
      const read = (key) => toReading(daily[key]?.[index]);
      const radiationMj = read("shortwave_radiation_sum");
      const wind10m = read("wind_speed_10m_mean");
      return {
        date,
        solar: radiationMj === null ? null : radiationMj / 3.6,
        wind10m: wind10m === null ? null : wind10m * windFactor,
        temperature: read("temperature_2m_mean"),
        precipitation: read("precipitation_sum")
      };
    });
    return summarizeRecords(records);
  }

  function summarizeRecords(records) {
    const mean = (values) => {
      const usable = values.filter(Number.isFinite);
      return usable.length ? usable.reduce((sum, value) => sum + value, 0) / usable.length : null;
    };
    const monthly = Array.from({ length: 12 }, (_, month) => {
      const subset = records.filter((row) => Number(row.date.slice(5, 7)) === month + 1);
      return {
        month: month + 1,
        solar: mean(subset.map((row) => row.solar)),
        wind10m: mean(subset.map((row) => row.wind10m)),
        temperature: mean(subset.map((row) => row.temperature)),
        precipitation: mean(subset.map((row) => row.precipitation))
      };
    });
    const annual = new Map();
    for (const row of records) {
      const year = row.date.slice(0, 4);
      const group = annual.get(year) || [];
      group.push(row);
      annual.set(year, group);
    }
    const yearly = Array.from(annual, ([year, rows]) => ({
      year,
      solar: mean(rows.map((row) => row.solar)),
      wind10m: mean(rows.map((row) => row.wind10m)),
      temperature: mean(rows.map((row) => row.temperature)),
      precipitation: mean(rows.map((row) => row.precipitation)),
      days: rows.length
    }));

    const solarDays = records.filter((row) => row.solar !== null).length;
    const windDays = records.filter((row) => row.wind10m !== null).length;
    const evidenceCoverage = records.length
      ? Math.round((solarDays + windDays) / (records.length * 2) * 100)
      : 0;
    return {
      records,
      monthly,
      yearly,
      summary: {
        startDate: records[0]?.date || null,
        endDate: records.at(-1)?.date || null,
        recordCount: records.length,
        solarDays,
        windDays,
        averageSolar: mean(records.map((row) => row.solar)),
        averageWind10m: mean(records.map((row) => row.wind10m)),
        averageTemperature: mean(records.map((row) => row.temperature)),
        averagePrecipitation: mean(records.map((row) => row.precipitation)),
        evidenceCoverage
      },
      parameters: POWER_PARAMETERS
    };
  }

  function summarizeTerrain(response) {
    if (response?.status !== "OK" || !Array.isArray(response.results)) {
      throw new Error(response?.error || "The elevation service returned no terrain data.");
    }
    if (response.results.length !== 81) {
      throw new Error(`The elevation service returned ${response.results.length} of 81 expected terrain points.`);
    }
    const values = response.results.map((item) => item?.elevation).filter(Number.isFinite);
    if (values.length < 4) {
      throw new Error("The elevation service returned too few valid points to build a terrain preview.");
    }
    const minimum = Math.min(...values);
    const maximum = Math.max(...values);
    return {
      rows: 9,
      columns: 9,
      elevations: response.results.map((item) => Number.isFinite(item?.elevation) ? item.elevation : null),
      locations: response.results.map((item) => item?.location ? {
        latitude: item.location.lat,
        longitude: item.location.lng
      } : null),
      validPoints: values.length,
      minimum,
      maximum,
      relief: maximum - minimum
    };
  }

  const api = Object.freeze({
    POWER_PARAMETERS,
    summarizePowerResponse,
    summarizeEra5Response,
    summarizeRecords,
    summarizeTerrain
  });

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof window !== "undefined") window.SiteAnalysis = api;
})();
