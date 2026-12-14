/**
 * Secure preload bridge. Exposes a minimal API to the renderer via
 * contextBridge. No Node.js access, no arbitrary IPC.
 */
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("kjlDesktop", {
  getInfo: () => ipcRenderer.invoke("app:info"),
  isDesktop: true,
});
