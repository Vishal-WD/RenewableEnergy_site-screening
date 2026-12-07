const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("siteIntel", Object.freeze({
  fetchPower: (coordinates) => ipcRenderer.invoke("site:fetch-power", coordinates),
  fetchEra5: (coordinates) => ipcRenderer.invoke("site:fetch-era5", coordinates),
  fetchTerrain: (coordinates) => ipcRenderer.invoke("site:fetch-terrain", coordinates),
  runPythonTask: (request) => ipcRenderer.invoke("site:run-python-task", request),
  exportFieldReport: (report) => ipcRenderer.invoke("site:export-field-report", report),
  loadSession: (legacySession) => ipcRenderer.invoke("site:load-session", legacySession),
  saveSession: (snapshot) => ipcRenderer.invoke("site:save-session", snapshot),
  getConfiguration: () => ipcRenderer.invoke("site:get-configuration"),
  openConfigurationFolder: () => ipcRenderer.invoke("site:open-configuration-folder")
}));
