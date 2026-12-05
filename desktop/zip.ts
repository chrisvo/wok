import type { ChildProcess } from "node:child_process";
import { isAbsolute, join } from "node:path";
import { app, dialog, ipcMain } from "electron";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
import { isMethod, isZipPath } from "../src/shared";
import type { DesktopJob, EngineRequest, EngineResponse, EngineResult } from "../src/shared";

export function archiveEngine(child: ChildProcess) {
  let sequence = 0;
  const pending = new Map<number, { resolve: (result: EngineResult) => void; reject: (error: Error) => void }>();
  child.on("message", (reply: EngineResponse) => {
    const request = pending.get(reply.id);
    if (!request) return;
    pending.delete(reply.id);
    if ("error" in reply) request.reject(new Error(reply.error));
    else request.resolve(reply.result);
  });
  child.once("disconnect", () => {
    const error = new Error("Wok’s ZIP engine stopped. Restart Wok and try again.");
    for (const request of pending.values()) request.reject(error);
    pending.clear();
  });

  return (job: DesktopJob) => new Promise<EngineResult>((resolve, reject) => {
    if (!child.connected) {
      reject(new Error("Wok’s ZIP engine stopped. Restart Wok and try again."));
      return;
    }
    const id = ++sequence;
    const request: EngineRequest = { id, job };
    pending.set(id, { resolve, reject });
    child.send(request, (error) => {
      if (!error) return;
      pending.delete(id);
      reject(error);
    });
  });
}

function diskPath(value: unknown): string {
  if (typeof value !== "string" || !isAbsolute(value) || value.includes("\0")) {
    throw new Error("Choose a file or folder from your disk.");
  }
  return value;
}

function diskFiles(value: unknown): { path: string; source: string }[] {
  if (!Array.isArray(value) || value.length === 0) throw new Error("Choose at least one file.");
  return value.map((entry: unknown) => {
    if (!entry || typeof entry !== "object" || !("path" in entry) || !isZipPath(entry.path) || !("source" in entry)) {
      throw new Error("A file has a path Wok cannot put in a ZIP.");
    }
    return { path: entry.path, source: diskPath(entry.source) };
  });
}

export function installDesktopZip(getWindow: () => BrowserWindow | undefined, origin: string, engine: ReturnType<typeof archiveEngine>) {
  function owner(event: IpcMainInvokeEvent): BrowserWindow {
    const window = getWindow();
    if (!window || event.senderFrame !== window.webContents.mainFrame || event.senderFrame.url !== `${origin}/`) {
      throw new Error("The ZIP operation must come from the Wok window.");
    }
    return window;
  }

  ipcMain.handle("wok:save", async (event, name: unknown, entries: unknown, method: unknown, level: unknown) => {
    const window = owner(event);
    if (typeof name !== "string" || !name || /[<>:"/\\|?*\x00-\x1f]/.test(name)) {
      throw new Error("Enter a file name without slashes or special characters.");
    }
    if (!isMethod(method) || (level !== undefined && typeof level !== "number")) {
      throw new Error("Choose a valid ZIP compression setting.");
    }
    const files = diskFiles(entries);
    const { canceled, filePath } = await dialog.showSaveDialog(window, {
      title: "Save ZIP archive",
      defaultPath: join(app.getPath("downloads"), `${name}.zip`),
      filters: [{ name: "ZIP archive", extensions: ["zip"] }],
    });
    if (canceled || !filePath) return undefined;
    return engine({ kind: "save", files, destination: filePath, method, level });
  });

  ipcMain.handle("wok:inspect", (event, source: unknown) => {
    owner(event);
    return engine({ kind: "inspect", source: diskPath(source) });
  });
  ipcMain.handle("wok:extract", (event, source: unknown) => {
    owner(event);
    return engine({ kind: "extract", source: diskPath(source) });
  });
}
