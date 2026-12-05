import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { DesktopZip } from "../src/shared";

function source(file: File) {
  const path = webUtils.getPathForFile(file);
  if (!path) throw new Error("Choose a file or folder from your disk.");
  return path;
}

const desktop: DesktopZip = {
  async save(name, files, method, level) {
    const selection = files.map(({ path, file }) => ({ path, source: source(file) }));
    return ipcRenderer.invoke("wok:save", name, selection, method, level);
  },
  async inspect(file) {
    return ipcRenderer.invoke("wok:inspect", source(file));
  },
  async extract(file) {
    return ipcRenderer.invoke("wok:extract", source(file));
  },
};

// The renderer can submit user-selected Files. It never receives their disk paths.
contextBridge.exposeInMainWorld("wokDesktop", desktop);
