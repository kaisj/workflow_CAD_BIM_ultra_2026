#!/usr/bin/env node
/**
 * Dev launcher — starts the Python backend and the Vite frontend together.
 * Cross-platform (Windows/Linux/macOS). Ctrl+C stops both.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const isWin = process.platform === "win32";

const venvPython = isWin
  ? join(ROOT, "apps", "backend", ".venv", "Scripts", "python.exe")
  : join(ROOT, "apps", "backend", ".venv", "bin", "python");
const python = existsSync(venvPython) ? venvPython : "python";

const procs = [
  {
    name: "backend",
    cmd: python,
    args: ["-m", "app"],
    cwd: join(ROOT, "apps", "backend"),
    color: "\x1b[36m",
  },
  {
    name: "web",
    cmd: isWin ? "cmd.exe" : "npm",
    args: isWin
      ? ["/c", "npm", "run", "dev", "-w", "apps/web"]
      : ["run", "dev", "-w", "apps/web"],
    cwd: ROOT,
    color: "\x1b[35m",
  },
];

const children = procs.map(({ name, cmd, args, cwd, color }) => {
  const child = spawn(cmd, args, {
    cwd,
    env: { ...process.env, KJL_HOST: "127.0.0.1", KJL_PORT: "8765" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const prefix = (stream) => {
    let buf = "";
    stream.on("data", (chunk) => {
      buf += chunk.toString();
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() ?? "";
      for (const line of lines) {
        if (line.trim()) console.log(`${color}[${name}]\x1b[0m ${line}`);
      }
    });
  };
  prefix(child.stdout);
  prefix(child.stderr);
  child.on("exit", (code) => {
    console.log(`${color}[${name}]\x1b[0m exited (${code})`);
    shutdown(code ?? 1);
  });
  return child;
});

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const c of children) c.kill();
  setTimeout(() => process.exit(code), 300);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
