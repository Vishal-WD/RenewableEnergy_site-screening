const { app, dialog } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const logPath = path.join(os.tmpdir(), "site-intelligence-startup.log");

function log(message, error) {
  const detail = error ? ` ${error.stack || error.message || String(error)}` : "";
  try {
    fs.appendFileSync(logPath, `${new Date().toISOString()} ${message}${detail}\r\n`, "utf8");
  } catch (logError) {
    console.error("Could not write the startup diagnostic log.", logError);
  }
}

process.on("uncaughtException", (error) => {
  log("Uncaught startup exception.", error);
  dialog.showErrorBox("Site Intelligence startup error", error.message);
  app.quit();
});

process.on("unhandledRejection", (error) => {
  log("Unhandled startup rejection.", error);
});

log("Bootstrap loaded.");
try {
  require("./main");
  log("Main process module loaded.");
} catch (error) {
  log("Could not load the main process module.", error);
  app.whenReady().then(() => {
    dialog.showErrorBox("Site Intelligence startup error", error.message);
    app.quit();
  });
}
