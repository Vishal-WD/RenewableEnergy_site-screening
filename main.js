const { app, BrowserWindow, ipcMain, shell, dialog, session } = require("electron");
const { spawn } = require("node:child_process");
const path = require("node:path");
const { fileURLToPath, pathToFileURL } = require("node:url");
const fs = require("node:fs");
const { buildReportHtml, reportFilename, validateReportPayload } = require("./report");
const { loadEnvFile } = require("./config/env");
const { SiteStore } = require("./electron/persistence/site-store");
let reportSession = null;
let envLoadPromise = null;
let persistenceStore = null;

function logStartup(message, error) {
  const detail = error ? ` ${error.stack || error.message || String(error)}` : "";
  const line = `${new Date().toISOString()} ${message}${detail}\r\n`;
  try {
    fs.appendFileSync(path.join(app.getPath("userData"), "startup.log"), line, "utf8");
  } catch (logError) {
    console.error("Could not write the startup diagnostic log.", logError);
  }
}

process.on("uncaughtException", (error) => {
  logStartup("Uncaught main-process exception.", error);
  dialog.showErrorBox("Site Intelligence startup error", error.message);
  app.quit();
});

process.on("unhandledRejection", (error) => {
  logStartup("Unhandled main-process rejection.", error);
});

function getEnvPath() {
  return app.isPackaged
    ? path.join(app.getPath("userData"), ".env")
    : path.join(app.getAppPath(), ".env");
}

const NASA_POWER_URL = "https://power.larc.nasa.gov/api/temporal/daily/point";
const ELEVATION_URL = "https://api.opentopodata.org/v1/srtm90m";
const ERA5_URL = "https://archive-api.open-meteo.com/v1/archive";
const AI_TASKS = new Set(["summarize", "compare", "quality", "terrain", "site_analysis", "ai_summarize", "ai_compare", "ai_answer"]);

function completeClimatePeriod() {
  const endYear = new Date().getUTCFullYear() - 1;
  return { startYear: endYear - 4, endYear };
}

function validateCoordinates(input) {
  const latitude = Number(input?.latitude);
  const longitude = Number(input?.longitude);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    throw new Error("Latitude must be a number from -90 to 90.");
  }
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw new Error("Longitude must be a number from -180 to 180.");
  }
  return { latitude, longitude };
}

function validateExternalUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      ["www.openstreetmap.org", "power.larc.nasa.gov", "www.opentopodata.org", "open-meteo.com"].includes(url.hostname);
  } catch {
    return false;
  }
}

function openExternalUrl(value) {
  if (!validateExternalUrl(value)) return;
  shell.openExternal(value).catch((error) => console.error("Could not open source link.", error));
}

async function fetchJson(url, sourceName) {
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(45_000)
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 250);
    throw new Error(`${sourceName} request failed (${response.status}): ${detail || response.statusText}`);
  }
  return response.json();
}

ipcMain.handle("site:fetch-power", async (_event, input) => {
  const { latitude, longitude } = validateCoordinates(input);
  const { startYear, endYear } = completeClimatePeriod();
  const url = new URL(NASA_POWER_URL);
  url.search = new URLSearchParams({
    parameters: "ALLSKY_SFC_SW_DWN,WS10M,T2M,PRECTOTCORR",
    community: "RE",
    longitude: longitude.toFixed(5),
    latitude: latitude.toFixed(5),
    start: `${startYear}0101`,
    end: `${endYear}1231`,
    format: "JSON"
  }).toString();
  const data = await fetchJson(url, "NASA POWER");
  return {
    source: "NASA POWER",
    sourceUrl: "https://power.larc.nasa.gov/",
    period: { start: `${startYear}-01-01`, end: `${endYear}-12-31` },
    retrievedAt: new Date().toISOString(),
    latitude,
    longitude,
    data
  };
});

ipcMain.handle("site:fetch-era5", async (_event, input) => {
  const { latitude, longitude } = validateCoordinates(input);
  const { startYear, endYear } = completeClimatePeriod();
  const url = new URL(ERA5_URL);
  url.search = new URLSearchParams({
    latitude: latitude.toFixed(5),
    longitude: longitude.toFixed(5),
    start_date: `${startYear}-01-01`,
    end_date: `${endYear}-12-31`,
    models: "era5",
    daily: "shortwave_radiation_sum,temperature_2m_mean,precipitation_sum,wind_speed_10m_mean",
    wind_speed_unit: "ms",
    timezone: "UTC"
  }).toString();
  const data = await fetchJson(url, "Open-Meteo ERA5 archive");
  return {
    source: "Open-Meteo ERA5 archive",
    sourceUrl: "https://open-meteo.com/en/docs/historical-weather-api",
    dataset: "ERA5 historical reanalysis",
    period: { start: `${startYear}-01-01`, end: `${endYear}-12-31` },
    retrievedAt: new Date().toISOString(),
    latitude,
    longitude,
    data
  };
});

ipcMain.handle("site:fetch-terrain", async (_event, input) => {
  const { latitude, longitude } = validateCoordinates(input);
  const radiusKm = Number(input?.radiusKm ?? 5);
  if (!Number.isFinite(radiusKm) || radiusKm < 1 || radiusKm > 10) {
    throw new Error("Terrain sampling radius must be between 1 and 10 km.");
  }

  const rows = 9;
  const columns = 9;
  const latitudeSpan = radiusKm * 2 / 111.32;
  const longitudeSpan = radiusKm * 2 / (111.32 * Math.max(0.15, Math.cos(latitude * Math.PI / 180)));
  const points = [];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const lat = latitude - latitudeSpan / 2 + row * latitudeSpan / (rows - 1);
      const lon = longitude - longitudeSpan / 2 + column * longitudeSpan / (columns - 1);
      points.push(`${lat.toFixed(5)},${lon.toFixed(5)}`);
    }
  }
  const url = new URL(ELEVATION_URL);
  url.search = new URLSearchParams({
    locations: points.join("|"),
    interpolation: "bilinear",
    format: "json"
  }).toString();
  const data = await fetchJson(url, "SRTM 90 m elevation");
  return {
    source: "Open Topo Data · SRTM 90 m",
    sourceUrl: "https://www.opentopodata.org/",
    dataset: "srtm90m",
    samplingRadiusKm: radiusKm,
    rows,
    columns,
    retrievedAt: new Date().toISOString(),
    data
  };
});

function getPythonCommand() {
  if (app.isPackaged) {
    const executable = path.join(process.resourcesPath, "ai", "site-intelligence-ai.exe");
    if (!fs.existsSync(executable)) {
      throw new Error("The bundled Python service is missing. Rebuild the desktop package with npm run build:ai.");
    }
    return { executable, args: [] };
  }

  const script = path.join(__dirname, "python", "ai_service.py");
  if (!fs.existsSync(script)) {
    throw new Error("The Python service source is missing from the workspace.");
  }
  return {
    executable: process.env.PYTHON_EXECUTABLE || "python",
    args: [script]
  };
}

function runPythonTask(input) {
  if (!input || typeof input !== "object" || !AI_TASKS.has(input.task)) {
    throw new Error("Choose a supported Python analysis task.");
  }
  const request = JSON.stringify(input);
  if (Buffer.byteLength(request, "utf8") > 4 * 1024 * 1024) {
    throw new Error("The selected site data is too large to process in one request.");
  }

  const execute = () => {
    const { executable, args } = getPythonCommand();
    return new Promise((resolve, reject) => {
      const child = spawn(executable, args, {
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
        env: process.env
      });
      let stdout = "";
      let stderr = "";
      let settled = false;
      const timeout = setTimeout(() => {
        child.kill();
        finish(new Error("The Python service timed out. Try again after checking the data or network connection."));
      }, 70_000);

      function finish(error, result) {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        if (error) reject(error);
        else resolve(result);
      }

      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk) => {
        stdout += chunk;
        if (Buffer.byteLength(stdout, "utf8") > 2 * 1024 * 1024) {
          child.kill();
          finish(new Error("The Python service returned more output than expected."));
        }
      });
      child.stderr.on("data", (chunk) => {
        if (Buffer.byteLength(stderr, "utf8") < 16 * 1024) stderr += chunk;
      });
      child.once("error", (error) => {
        finish(new Error(`Could not start the Python service: ${error.message}`));
      });
      child.once("close", (code) => {
        let response;
        try {
          response = JSON.parse(stdout);
        } catch {
          finish(new Error(`The Python service returned an invalid response${stderr.trim() ? `: ${stderr.trim()}` : "."}`));
          return;
        }
        if (code !== 0 || !response.ok) {
          finish(new Error(response.error || `The Python service exited with code ${code}.`));
          return;
        }
        finish(null, response);
      });
      child.stdin.once("error", (error) => {
        if (error.code !== "EPIPE") finish(new Error(`Could not send data to the Python service: ${error.message}`));
      });
      child.stdin.end(request);
    });
  };
  return (envLoadPromise || Promise.resolve()).then(execute);
}

ipcMain.handle("site:run-python-task", async (_event, input) => runPythonTask(input));

ipcMain.handle("site:load-session", async (_event, legacySession) => {
  if (!persistenceStore) throw new Error("The local site database is not ready.");
  return persistenceStore.initialize(legacySession);
});

ipcMain.handle("site:save-session", async (_event, snapshot) => {
  if (!persistenceStore) throw new Error("The local site database is not ready.");
  persistenceStore.saveSession(snapshot);
  return { saved: true };
});

ipcMain.handle("site:get-configuration", async () => {
  await (envLoadPromise || Promise.resolve());
  return {
    envPath: getEnvPath(),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    model: process.env.GEMINI_MODEL || "gemini-3.8-flash",
    databasePath: persistenceStore?.databasePath || null,
    packaged: app.isPackaged
  };
});

ipcMain.handle("site:open-configuration-folder", async () => {
  const directory = path.dirname(getEnvPath());
  await fs.promises.mkdir(directory, { recursive: true });
  const error = await shell.openPath(directory);
  if (error) throw new Error(`Could not open the configuration folder: ${error}`);
  return { directory };
});

function getReportSession() {
  if (!reportSession) {
    reportSession = session.fromPartition("site-intelligence-report");
    reportSession.webRequest.onBeforeRequest((details, callback) => {
      callback({ cancel: !details.url.startsWith("data:text/html;charset=utf-8,") });
    });
  }
  return reportSession;
}

ipcMain.handle("site:export-field-report", async (event, input) => {
  const report = validateReportPayload(input);
  const parent = BrowserWindow.fromWebContents(event.sender);
  const options = {
    title: "Save field report",
    defaultPath: path.join(app.getPath("documents"), reportFilename(report.site.name, report.run.timestamp)),
    buttonLabel: "Save report",
    filters: [{ name: "PDF document", extensions: ["pdf"] }]
  };
  const choice = parent
    ? await dialog.showSaveDialog(parent, options)
    : await dialog.showSaveDialog(options);
  if (choice.canceled || !choice.filePath) return { canceled: true };

  const reportWindow = new BrowserWindow({
    show: false,
    webPreferences: {
      session: getReportSession(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  try {
    await reportWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(buildReportHtml(report))}`);
    const pdf = await reportWindow.webContents.printToPDF({
      printBackground: true,
      pageSize: "A4",
      margins: { top: 0.45, bottom: 0.45, left: 0.55, right: 0.55 }
    });
    await fs.promises.writeFile(choice.filePath, pdf);
    return { canceled: false, filePath: choice.filePath };
  } finally {
    if (!reportWindow.isDestroyed()) reportWindow.close();
  }
});

function createWindow() {
  logStartup("Creating the application window.");
  const indexPath = path.join(__dirname, "index.html");
  const indexUrl = pathToFileURL(indexPath);
  const window = new BrowserWindow({
    width: 1480,
    height: 980,
    minWidth: 1120,
    minHeight: 760,
    backgroundColor: "#f4f6f3",
    title: "Site Intelligence",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  window.webContents.session.webRequest.onBeforeRequest((details, callback) => {
    const url = new URL(details.url);
    let isAppResource = false;
    if (url.protocol === "file:" && !url.host) {
      const requestedPath = path.resolve(fileURLToPath(url));
      const relativePath = path.relative(path.resolve(__dirname), requestedPath);
      isAppResource = relativePath === "" ||
        (relativePath !== ".." && !relativePath.startsWith(`..${path.sep}`) && !path.isAbsolute(relativePath));
    }
    const isMapTile = url.protocol === "https:" &&
      /^[abc]\.tile\.openstreetmap\.org$/.test(url.hostname);
    callback({ cancel: !isAppResource && !isMapTile && !validateExternalUrl(details.url) });
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    openExternalUrl(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    const target = new URL(url);
    if (target.protocol !== "file:" || target.pathname !== indexUrl.pathname) {
      event.preventDefault();
      openExternalUrl(url);
    }
  });
  window.webContents.on("did-fail-load", (_event, code, description, validatedUrl) => {
    logStartup(`Window failed to load (${code}): ${description}; ${validatedUrl}`);
  });
  window.webContents.once("did-finish-load", () => {
    logStartup("Application window loaded successfully.");
  });
  window.webContents.on("render-process-gone", (_event, details) => {
    logStartup(`Renderer process exited (${details.reason}, code ${details.exitCode}).`);
  });
  window.loadURL(indexUrl.href).catch((error) => {
    logStartup("Could not load the application page.", error);
    dialog.showErrorBox("Site Intelligence window error", error.message);
  });
}

app.whenReady().then(() => {
  logStartup("Electron is ready.");
  envLoadPromise = loadEnvFile(getEnvPath());
  envLoadPromise.then(() => {
    logStartup("Application configuration loaded.");
    persistenceStore = new SiteStore(path.join(app.getPath("userData"), "site-intelligence.sqlite"));
    logStartup(`Local database opened at ${persistenceStore.databasePath}.`);
    createWindow();
  }).catch((error) => {
    logStartup("Could not initialize application storage or configuration.", error);
    console.error("Could not load application configuration.", error);
    dialog.showErrorBox("Site Intelligence configuration error", error.message);
    app.quit();
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      (envLoadPromise || Promise.resolve()).then(createWindow).catch((error) => {
        logStartup("Could not recreate the application window.", error);
        console.error("Could not reopen the application window.", error);
      });
    }
  });
}).catch((error) => {
  logStartup("Electron failed during startup.", error);
  dialog.showErrorBox("Site Intelligence startup error", error.message);
  app.quit();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  try {
    persistenceStore?.close();
  } catch (error) {
    console.error("Could not close the local site database cleanly.", error);
  }
});
