import { execFile, spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { app, BrowserWindow, dialog, Menu, session, shell } from "electron";
import type { MenuItemConstructorOptions } from "electron";
import { isFileAction } from "../src/shared";
import { archiveEngine, installDesktopZip } from "./zip";

const links = new Set([
  "https://bun.com/docs/runtime/archive#zip-archives",
  "https://github.com/chrisvo/wok",
]);
const onMac = process.platform === "darwin";
const appId = "io.github.chrisvo.wok";

let engine: ChildProcess | undefined;
let window: BrowserWindow | undefined;
let origin: string | undefined;
let quitting = false;

function enginePath() {
  const resources = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), ".desktop");
  const name = process.platform === "win32" ? "wok-engine.exe" : "wok-engine";
  return join(resources, name);
}

function startEngine(outputRoot: string): Promise<{ local: string; runJob: ReturnType<typeof archiveEngine> }> {
  const child = spawn(enginePath(), [], {
    env: { ...process.env, WOK_DESKTOP: "1", WOK_PORT: "0", WOK_OUTPUT_DIR: outputRoot },
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe", "ipc"],
    serialization: "json",
  });
  const { stdin, stdout, stderr: errorStream } = child;
  if (!stdin || !stdout || !errorStream) {
    child.kill();
    throw new Error("Could not open pipes to Wok’s ZIP engine.");
  }
  engine = child;
  const runJob = archiveEngine(child);
  stdin.on("error", () => {});

  let stderr = "";
  errorStream.setEncoding("utf8");
  errorStream.on("data", (chunk: string) => { stderr = (stderr + chunk).slice(-4000); });

  return new Promise((ready, fail) => {
    const lines = createInterface({ input: stdout });
    const timeout = setTimeout(() => {
      fail(new Error("The ZIP engine did not start in time."));
    }, 15_000);

    lines.once("line", (line) => {
      clearTimeout(timeout);
      lines.close();
      stdout.resume();
      const local = /^Wok is ready at (http:\/\/127\.0\.0\.1:[0-9]+)$/.exec(line)?.[1];
      if (local) ready({ local, runJob });
      else fail(new Error("The ZIP engine did not return a local address."));
    });

    child.once("error", (error) => {
      clearTimeout(timeout);
      lines.close();
      fail(error);
    });
    child.once("exit", (code) => {
      clearTimeout(timeout);
      lines.close();
      const error = new Error(stderr.trim() || `The ZIP engine exited with code ${code}.`);
      fail(error);
      if (origin && !quitting) {
        dialog.showErrorBox("Wok stopped", error.message);
        app.quit();
      }
    });
  });
}

function openWindow(local: string) {
  const browserSession = session.fromPartition("wok");
  browserSession.setPermissionRequestHandler((_contents, permission, callback) => {
    callback(permission === "clipboard-sanitized-write");
  });

  const win = new BrowserWindow({
    title: "Wok",
    width: 1120,
    height: 820,
    minWidth: 360,
    minHeight: 500,
    backgroundColor: "#f4f0e5",
    show: false,
    webPreferences: {
      session: browserSession,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      preload: join(app.getAppPath(), ".desktop", "preload.cjs"),
    },
  });
  window = win;
  win.once("ready-to-show", () => win.show());
  win.once("closed", () => { window = undefined; });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event, url) => {
    if (url === `${local}/`) return;
    event.preventDefault();
    if (links.has(url)) {
      void shell.openExternal(url).catch((error: Error) => dialog.showErrorBox("Could not open link", error.message));
    }
  });
  void win.loadURL(local).catch((error: Error) => {
    if (quitting || win.isDestroyed()) return;
    dialog.showErrorBox("Could not load Wok", error.message);
    app.quit();
  });
}

function installMenu(outputRoot: string) {
  const items: MenuItemConstructorOptions[] = [
    {
      label: "File",
      submenu: [
        {
          label: "Open Extractions Folder",
          accelerator: "CommandOrControl+Shift+O",
          async click() {
            try {
              await mkdir(outputRoot, { recursive: true });
              const error = await shell.openPath(outputRoot);
              if (error) dialog.showErrorBox("Could not open folder", error);
            } catch (error) {
              dialog.showErrorBox("Could not open folder", String(error));
            }
          },
        },
        { type: "separator" },
        { role: onMac ? "close" : "quit" },
      ],
    },
    { role: "editMenu" },
    { role: "windowMenu" },
  ];
  if (onMac) items.unshift({ role: "appMenu" });
  Menu.setApplicationMenu(Menu.buildFromTemplate(items));
}

const args = process.argv.slice(app.isPackaged ? 1 : 2);
if (isFileAction(args[0])) {
  execFile(enginePath(), args, { windowsHide: true }, (error, _stdout, stderr) => {
    if (error) dialog.showErrorBox("Wok could not complete the ZIP action", stderr.trim() || error.message);
    app.exit(error ? 1 : 0);
  });
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setName("Wok");
  if (process.platform === "win32") app.setAppUserModelId(appId);

  app.on("before-quit", () => {
    quitting = true;
    if (engine?.connected) engine.disconnect();
    engine?.stdin?.end();
  });
  app.on("window-all-closed", () => {
    if (!onMac) app.quit();
  });
  app.on("activate", () => {
    if (origin && !window) openWindow(origin);
  });
  app.on("second-instance", () => {
    if (window?.isMinimized()) window.restore();
    if (window) window.focus();
    else if (origin) openWindow(origin);
  });

  void app.whenReady().then(async () => {
    const outputRoot = resolve(process.env.WOK_OUTPUT_DIR ?? join(app.getPath("downloads"), "Wok"));
    installMenu(outputRoot);
    const { local, runJob } = await startEngine(outputRoot);
    if (quitting) return;
    origin = local;
    installDesktopZip(() => window, local, runJob);
    openWindow(local);
  }).catch((error: Error) => {
    if (quitting) return;
    dialog.showErrorBox("Could not start Wok", error.message);
    app.quit();
  });
}
