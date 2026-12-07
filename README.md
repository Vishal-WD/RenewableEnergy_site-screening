# Site Intelligence

An Electron desktop prototype for exploring renewable-energy sites from open map, climate and elevation sources. The product direction comes from `Agentic_AI_Site_Suitability.pdf`.
The interface uses a light theme and stores site bookmarks, workspace data, run history, and Python agent outputs in a local SQLite database.

## Run on Windows

Requires Node.js 20+, Python 3.11+, and an internet connection for live map/data providers.

```powershell
npm install
python -m pip install -r python\requirements.txt
npm start
```

`npm start` launches the Electron desktop app. The secure preload bridge sends provider requests to the Electron main process and starts the Python analysis service only when a Python tool is used. To build a distributable Windows package, install the Python build dependency above and run `npm run pack`; PyInstaller bundles the Python service and runtime into the package.

Google Gemini is optional. For development, copy `.env.example` to `.env` in the project root and set:

```dotenv
GEMINI_API_KEY=your-key
GEMINI_MODEL=gemini-3.8-flash
```

In the packaged app, open **Configuration** in the sidebar and choose **Open configuration folder**. Create a file named `.env` in that folder with the same entries, then restart the app. Do not create `.env.txt`. The location is displayed on the Configuration screen. Environment variables already set by Windows take precedence over values in `.env`.

Never commit the key or paste it into chat. `.env` is ignored by Git. The Electron main process loads it and passes it to the local Python service; the key value is not exposed to the renderer. Gemini requests use the Interactions API and `store: false`; they send the user's question and calculated summaries. Daily readings are included only for questions that explicitly need date-specific or day-by-day details. Local Python summaries, source comparisons, data-quality checks, and terrain summaries do not contact Google. If a model is unavailable for your API key/project, set `GEMINI_MODEL` to a model available to that key.

## Application structure

- `main.js`, `preload.js`, and `renderer.js`: Electron main process, narrow IPC bridge, and user interface.
- `config/env.js`: local `.env` parsing and loading; secret values remain in the main/backend processes.
- `electron/persistence/site-store.js`: transactional SQLite persistence and one-time browser-storage migration.
- `python/ai_service.py`: JSON-lines entry point for the local Python service.
- `python/site_intelligence/agents/`: separate climate-summary, data-quality, and terrain agents and their orchestrator.
- `python/site_intelligence/providers/`: external model-provider integration, currently Gemini.
- `tests/` and `python/tests/`: JavaScript and Python tests.

The `.env` file is for configuration and secrets, not for database contents. SQLite is embedded and local; no database server or database URL is required. The exact database location is shown on the Configuration screen. Existing browser-stored workspace data is migrated to SQLite on first launch and the old browser copy is retained as a backup.

## Prototype capabilities

- **Interactive map:** OpenStreetMap tiles with attribution; click to select a site or enter WGS84 coordinates.
- **Climate library:** fetch five complete years of NASA POWER and Open-Meteo ERA5 daily data for solar radiation, 10 m wind, 2 m temperature and precipitation. The sources are kept separate for comparison. Inspect, filter and export their daily readings and source metadata to CSV.
- **3D terrain:** request a 9 × 9 digital-elevation sample from Open Topo Data's SRTM 90 m dataset; rotate the rendered terrain surface and adjust vertical exaggeration.
- **Climate summaries:** show provider-specific daily readings, monthly means, missing-value coverage and source metadata. No suitability, yield or cost score is inferred from these readings.
- **Python agents:** a local orchestrator runs dedicated climate-summary, data-quality, and terrain-analysis agents against retrieved evidence. Their structured outputs are inspectable in run activity; the numeric calculations stay deterministic and local.
- **Gemini assistant:** answer questions and provide climate summaries or comparisons from fetched data. Gemini is opt-in and requires a locally configured API key; questions and relevant data are sent to Google when used.
- **Run activity:** inspect the actual NASA POWER, ERA5 and terrain requests, Python agent statuses/outputs, and partial failures. Gemini is a separate optional explanation tool, not a calculator or suitability scorer.
- **Field report:** save a printable PDF for the latest run with source-specific climate summaries, terrain sample details, retrieval information, run status, and interpretation limits.
- **Bookmarks and saved workspace:** bookmark up to 100 sites locally, revisit their coordinates, and retain the current site, last readings and recent run history in local application storage.

Regional candidate-zone ranking is not included. Verified land-cover, protected-area, settlement, road and transmission data must be connected before land is screened or ranked.

## Important interpretation limits

Climate values are gridded estimates, not measurements on the parcel. Wind readings are at 10 m, not turbine hub height. SRTM elevation samples and derived slope are indicative, not a detailed engineering survey. This prototype does not assess land ownership, protected-area boundaries, crop displacement, community impacts, grid capacity, interconnection cost, permits, energy yield, or project costs. Do not use the reported observations alone for investment, construction, or permitting decisions.

Internet service availability, data coverage, rate limits and data quality depend on the upstream providers. NASA POWER, Open-Meteo, Open Topo Data and OpenStreetMap tiles are accessed directly without API keys. ERA5 is historical meteorological reanalysis, not a satellite sensor record. Map tiles include OpenStreetMap attribution and are subject to the standard tile usage policy. The desktop requires an internet connection for map and live data.

## Implementation plan

1. **Desktop workflow (included):** provide an Electron workspace, interactive site map, coordinate selection, source provenance, local data library, 3D terrain sample and source-grounded assistant.
2. **Validated geospatial inputs:** connect land cover, protected areas, roads, transmission lines, settlement buffers and regional boundaries; document native resolution, licensing and update dates.
3. **Deterministic suitability workflow:** build aligned regional grids and hard-constraint masks; validate the scoring method, hub-height wind estimates, energy-yield estimates, uncertainty ranges and cost assumptions.
4. **Agent coordination with guardrails:** require every reported metric to retain a source, version and tool-call ID; keep numerical calculation outside a language model.
5. **Professional validation and deliverables:** compare against a confirmed case study and expert baseline, then generate reproducible GeoTIFFs, ranked candidate zones and reports.

The PDF describes the later stages as research proposals and targets; they are not implemented or validated by this prototype.
