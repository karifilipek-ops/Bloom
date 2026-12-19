// Runs one test command, streams its output to the terminal and writes the same output to test-output/<name>.log.
// The command's exit code is passed through (a command killed by a signal exits 1).
//   node tests/run-suite.mjs <name> <cmd> [args...]      e.g. node tests/run-suite.mjs trend node tests/trend.test.js
// RUN_SUITE_TAG=<tag> appends "-<tag>" to the log name (tests/ci/static.sh uses it to keep one log per time zone).
import { spawn } from "node:child_process";
import { createWriteStream, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const [name, cmd, ...args] = process.argv.slice(2);
if (!name || !cmd || !/^[A-Za-z0-9._-]+$/.test(name)) {
  console.error("usage: node tests/run-suite.mjs <name> <cmd> [args...]   (name: letters, digits, . _ -)");
  process.exit(2);
}
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "test-output");
mkdirSync(outDir, { recursive: true });
const tag = (process.env.RUN_SUITE_TAG || "").replace(/[^A-Za-z0-9._-]/g, "_");
const logPath = path.join(outDir, name + (tag ? "-" + tag : "") + ".log");
const log = createWriteStream(logPath);

const child = spawn(cmd, args, { stdio: ["inherit", "pipe", "pipe"] });
child.stdout.on("data", (d) => { process.stdout.write(d); log.write(d); });
child.stderr.on("data", (d) => { process.stderr.write(d); log.write(d); });
child.on("error", (err) => {
  const msg = `FAIL: could not start ${cmd}: ${err.message}\n`;
  process.stderr.write(msg); log.write(msg);
  log.end(() => process.exit(1));
});
child.on("close", (code, signal) => {
  const exit = code === null ? 1 : code;
  if (signal) log.write(`\n[run-suite] ${name} killed by ${signal}\n`);
  log.end(() => process.exit(exit));
});
