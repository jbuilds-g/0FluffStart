// Run from any directory: node path/to/scripts/format.js
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const result = spawnSync(
  process.platform === "win32" ? "npx.cmd" : "npx",
  [
    "--yes",
    "prettier@3.6.2",
    "--write",
    ".",
    "--ignore-unknown",
    "--ignore-path",
    ".prettierignore",
  ],
  {
    cwd: path.resolve(__dirname, ".."),
    stdio: "inherit",
    // Windows launches the npm command shim through its command processor.
    shell: process.platform === "win32",
  },
);

if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 1;
