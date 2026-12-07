const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { app } = require("electron");
const { SiteStore } = require("../electron/persistence/site-store");

app.whenReady().then(() => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "site-intelligence-electron-"));
  let store;
  try {
    store = new SiteStore(path.join(directory, "site-intelligence.sqlite"));
    const saved = store.initialize({ site: { name: "Electron SQLite", latitude: 0, longitude: 0 } });
    if (saved.site?.name !== "Electron SQLite") {
      throw new Error("The Electron SQLite smoke test could not restore its saved workspace.");
    }
    console.log("Electron node:sqlite persistence smoke test passed.");
  } catch (error) {
    console.error("Electron SQLite smoke test failed.", error);
    process.exitCode = 1;
  } finally {
    store?.close();
    fs.rmSync(directory, { recursive: true, force: true });
    app.quit();
  }
}).catch((error) => {
  console.error("Electron failed to become ready for the SQLite smoke test.", error);
  process.exitCode = 1;
  app.quit();
});
