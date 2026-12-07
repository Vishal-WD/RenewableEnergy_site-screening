const fs = require("node:fs/promises");

function parseEnv(contents) {
  const values = {};
  const lines = String(contents).replace(/^\uFEFF/, "").split(/\r\n|\n|\r/);
  for (const [index, rawLine] of lines.entries()) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) throw new Error(`Invalid .env entry on line ${index + 1}.`);

    let value = match[2].trim();
    const quote = value[0];
    if (quote === '"' || quote === "'") {
      if (value.at(-1) !== quote) throw new Error(`Unclosed quoted value in .env on line ${index + 1}.`);
      value = value.slice(1, -1);
      if (quote === '"') value = value.replace(/\\n/g, "\n").replace(/\\r/g, "\r").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
    } else {
      value = value.replace(/\s+#.*$/, "").trim();
    }
    values[match[1]] = value;
  }
  return values;
}

async function loadEnvFile(filePath, environment = process.env) {
  let contents;
  try {
    contents = await fs.readFile(filePath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw new Error(`Could not read the application .env file: ${error.message}`);
  }

  const values = parseEnv(contents);
  for (const [key, value] of Object.entries(values)) {
    if (environment[key] === undefined) environment[key] = value;
  }
  return true;
}

module.exports = { loadEnvFile, parseEnv };
