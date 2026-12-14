/**
 * Electron main process.
 * - Manages the Python backend lifecycle (spawn, health check, shutdown).
 * - Loads the built frontend (apps/web/dist) or the Vite dev server.
 * - Secure by default: contextIsolation, no nodeIntegration, preload bridge.
 */
const { app, BrowserWindow, ipcMain } = require("electron");
const { spawn } = require("node:child_process");
const path = require("node:path");
const http = require("node:http");

const isDev = !!process.env.VITE_DEV_SERVER_URL;
const BACKEND_PORT = process.env.KJL_PORT || 8765;
const BACKEND_HOST = "127.0.0.1";

let backendProc = null;
let mainWindow = null;

function backendDir() {
  // Packaged: resources/backend ; dev: apps/backend
  return app.isPackaged
    ? path.join(process.resourcesPath, "backend")
    : path.join(__dirname, "..", "backend");
}

function startBackend() {
  const dir = backendDir();
  const python = process.env.KJL_PYTHON || "python";
  backendProc = spawn(python, ["-m", "app"], {
    cwd: dir,
    env: {
      ...process.env,
      KJL_HOST: BACKEND_HOST,
      KJL_PORT: String(BACKEND_PORT),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  backendProc.stdout.on("data", (d) => process.stdout.write(`[backend] ${d}`));
  backendProc.stderr.on("data", (d) => process.stderr.write(`[backend:err] ${d}`));
  backendProc.on("exit", (code) => {
    console.error(`[backend] exited with code ${code}`);
    backendProc = null;
  });
}

function stopBackend() {
  if (backendProc) {
    backendProc.kill();
    backendProc = null;
  }
}

function waitForHealth(timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const tick = () => {
      const req = http.get(
        { host: BACKEND_HOST, port: BACKEND_PORT, path: "/v1/health", timeout: 1000 },
        (res) => {
          res.resume();
          res.statusCode === 200 ? resolve() : retry();
        }
      );
      req.on("error", retry);
      req.on("timeout", () => req.destroy(new Error("timeout")));
    };
    const retry = () => {
      if (Date.now() > deadline) reject(new Error("backend health check timeout"));
      else setTimeout(tick, 300);
    };
    tick();
  });
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: "#0b0f14",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (isDev) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, "..", "..", "web", "dist", "index.html"));
  }
}

app.whenReady().then(async () => {
  startBackend();
  try {
    await waitForHealth();
  } catch (err) {
    console.error("Backend failed to start:", err.message);
  }
  await createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  stopBackend();
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", stopBackend);

// Minimal, explicit preload API — nothing else is exposed.
ipcMain.handle("app:info", () => ({
  name: "KJL AutoCAD Automation Studio",
  version: app.getVersion(),
  backendPort: BACKEND_PORT,
}));
