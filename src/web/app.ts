import { compression, isMethod, uploadLimit } from "../shared";
import type { Entry, Extraction } from "../shared";

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const node = document.getElementById(id);
  if (!(node instanceof type)) throw new Error(`Missing UI element ${id}`);
  return node;
}

function bytes(size: number): string {
  let amount = size;
  for (const unit of ["B", "KiB", "MiB", "GiB"]) {
    if (amount < 1024 || unit === "GiB") {
      return `${amount.toLocaleString(undefined, { maximumFractionDigits: 1 })} ${unit}`;
    }
    amount /= 1024;
  }
  return "";
}

function countLabel(count: number, singular: string, plural = `${singular}s`) {
  return `${count.toLocaleString()} ${count === 1 ? singular : plural}`;
}

function status(node: HTMLElement, text: string, isError = false) {
  node.textContent = text;
  node.dataset.error = String(isError);
}

function message(error: unknown) {
  return error instanceof Error ? error.message : "The ZIP operation failed.";
}

async function post(path: string, body: BodyInit) {
  const response = await fetch(path, { method: "POST", body });
  if (response.status === 413) {
    throw new Error("The selection exceeds Wok’s 128 MiB upload limit.");
  }
  if (!response.ok) {
    const result: unknown = await response.json().catch(() => null);
    if (result && typeof result === "object" && "error" in result && typeof result.error === "string") {
      throw new Error(result.error);
    }
    throw new Error(`Wok returned an error (HTTP ${response.status}).`);
  }
  return response;
}

const createPanel = element("create-panel", HTMLFormElement);
const openPanel = element("open-panel", HTMLElement);
const createMode = element("create-mode", HTMLButtonElement);
const openMode = element("open-mode", HTMLButtonElement);

function switchMode(next: "create" | "open") {
  createPanel.hidden = next !== "create";
  openPanel.hidden = next !== "open";
  createMode.setAttribute("aria-pressed", String(next === "create"));
  openMode.setAttribute("aria-pressed", String(next === "open"));
}

createMode.addEventListener("click", () => switchMode("create"));
openMode.addEventListener("click", () => switchMode("open"));

function dropTarget(target: HTMLElement, receive: (data: DataTransfer) => void) {
  target.addEventListener("dragover", (event) => {
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    target.dataset.dragging = "true";
  });
  target.addEventListener("dragleave", (event) => {
    if (!(event.relatedTarget instanceof Node) || !target.contains(event.relatedTarget)) {
      delete target.dataset.dragging;
    }
  });
  target.addEventListener("drop", (event) => {
    delete target.dataset.dragging;
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    receive(event.dataTransfer);
  });
}

for (const eventType of ["dragover", "drop"]) {
  window.addEventListener(eventType, (event) => {
    if (event instanceof DragEvent && event.dataTransfer?.types.includes("Files")) event.preventDefault();
  });
}

interface Selection {
  path: string;
  file: File;
}

function isFileEntry(entry: FileSystemEntry): entry is FileSystemFileEntry {
  return entry.isFile && "file" in entry && typeof entry.file === "function";
}

function isDirectoryEntry(entry: FileSystemEntry): entry is FileSystemDirectoryEntry {
  return entry.isDirectory && "createReader" in entry && typeof entry.createReader === "function";
}

async function readDroppedFiles(data: DataTransfer): Promise<Selection[]> {
  const files = [...data.files];
  const entries = [...data.items].flatMap((item) => {
    const entry = item.webkitGetAsEntry?.();
    return entry ? [entry] : [];
  });
  if (entries.length === 0) return files.map((file) => ({ path: file.name, file }));

  const selection: Selection[] = [];
  async function walk(entry: FileSystemEntry, prefix: string) {
    const path = prefix + entry.name;
    if (isFileEntry(entry)) {
      const file = await new Promise<File>((resolve, reject) => entry.file(resolve, reject));
      selection.push({ path, file });
    } else if (isDirectoryEntry(entry)) {
      const reader = entry.createReader();
      // Chromium returns up to 100 directory entries in each batch.
      while (true) {
        const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
        if (batch.length === 0) break;
        for (const child of batch) await walk(child, `${path}/`);
      }
    }
  }
  for (const entry of entries) {
    await walk(entry, "");
  }
  return selection;
}

const filesInput = element("files-input", HTMLInputElement);
const folderInput = element("folder-input", HTMLInputElement);
const chooseFiles = element("choose-files", HTMLButtonElement);
const chooseFolder = element("choose-folder", HTMLButtonElement);
const fileList = element("file-list", HTMLUListElement);
const fileSummary = element("file-summary", HTMLElement);
const clearFiles = element("clear-files", HTMLButtonElement);
const archiveName = element("archive-name", HTMLInputElement);
const methodSelect = element("method", HTMLSelectElement);
const methodNote = element("method-note", HTMLElement);
const levelField = element("level-field", HTMLElement);
const levelInput = element("level", HTMLInputElement);
const levelValue = element("level-value", HTMLOutputElement);
const createButton = element("create-zip", HTMLButtonElement);
const createStatus = element("create-status", HTMLElement);

const selection = new Map<string, File>();
let creating = false;
let selectedBytes = 0;

function renderFiles() {
  const rows = document.createDocumentFragment();
  selectedBytes = 0;
  for (const [path, file] of selection) {
    selectedBytes += file.size;
    const row = document.createElement("li");
    const name = document.createElement("span");
    name.className = "file-path";
    name.textContent = path;
    const size = document.createElement("span");
    size.className = "file-size";
    size.textContent = bytes(file.size);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove";
    remove.textContent = "Remove";
    remove.setAttribute("aria-label", `Remove ${path}`);
    remove.disabled = creating;
    remove.addEventListener("click", () => {
      const index = [...fileList.children].indexOf(row);
      selection.delete(path);
      renderFiles();
      reportSelection();
      const neighbor = fileList.children[index] ?? fileList.lastElementChild;
      (neighbor?.querySelector("button") ?? chooseFiles).focus();
    });
    row.append(name, size, remove);
    rows.append(row);
  }
  fileList.replaceChildren(rows);
  clearFiles.hidden = selection.size === 0;
  fileSummary.textContent = selection.size === 0
    ? "No files selected"
    : `${countLabel(selection.size, "file")} · ${bytes(selectedBytes)}`;
  createButton.disabled = creating || selection.size === 0 || selectedBytes > uploadLimit;
}

function reportSelection(duplicates = 0) {
  if (selectedBytes > uploadLimit) {
    status(createStatus, "Remove some files to stay within 128 MiB.", true);
  } else {
    status(createStatus, duplicates ? `Skipped ${countLabel(duplicates, "duplicate path")}.` : "");
  }
}

function addFiles(files: Selection[]) {
  if (creating) return;
  if (files.length === 0) {
    status(createStatus, "This selection has no files to add.", true);
    return;
  }
  let duplicates = 0;
  for (const { path, file } of files) {
    if (selection.has(path)) {
      duplicates++;
      continue;
    }
    selection.set(path, file);
  }
  renderFiles();
  reportSelection(duplicates);
}

chooseFiles.addEventListener("click", () => filesInput.click());
chooseFolder.addEventListener("click", () => folderInput.click());
for (const input of [filesInput, folderInput]) {
  input.addEventListener("change", () => {
    const files = [...(input.files ?? [])].map((file) => ({ path: file.webkitRelativePath || file.name, file }));
    input.value = "";
    if (files.length > 0) addFiles(files);
  });
}
clearFiles.addEventListener("click", () => {
  selection.clear();
  renderFiles();
  status(createStatus, "");
  chooseFiles.focus();
});
dropTarget(element("create-drop", HTMLElement), (data) => {
  if (creating) return;
  void readDroppedFiles(data).then(addFiles).catch((error: unknown) => {
    status(createStatus, message(error), true);
  });
});

const methodNotes = {
  deflate: "Works with standard ZIP readers.",
  store: "Archives files without compression.",
  zstd: "Some ZIP readers cannot open Zstandard entries.",
};

methodSelect.addEventListener("change", () => {
  const method = methodSelect.value;
  if (!isMethod(method)) return;
  const { maxLevel, defaultLevel } = compression[method];
  levelField.hidden = method === "store";
  methodNote.textContent = methodNotes[method];
  if (maxLevel) {
    levelInput.max = String(maxLevel);
    levelInput.value = String(defaultLevel);
    levelValue.value = levelInput.value;
  }
});
levelInput.addEventListener("input", () => { levelValue.value = levelInput.value; });

function setCreating(busy: boolean) {
  creating = busy;
  for (const control of [chooseFiles, chooseFolder, clearFiles, archiveName, methodSelect, levelInput]) {
    control.disabled = busy;
  }
  createButton.textContent = busy ? "Creating ZIP…" : "Create and download";
  renderFiles();
}

async function downloadZip() {
  if (creating || !selection.size || selectedBytes > uploadLimit) return;
  const name = archiveName.value.trim().replace(/\.zip$/i, "");
  if (!name || /[<>:"/\\|?*\x00-\x1f]/.test(name)) {
    status(createStatus, "Enter a file name without slashes or special characters.", true);
    archiveName.focus();
    return;
  }

  const form = new FormData();
  form.set("method", methodSelect.value);
  if (methodSelect.value !== "store") form.set("level", levelInput.value);
  form.set("paths", JSON.stringify([...selection.keys()]));
  for (const file of selection.values()) form.append("file", file);

  setCreating(true);
  status(createStatus, "Compressing files locally…");
  try {
    const response = await post("/api/create", form);
    const zip = await response.blob();
    const url = URL.createObjectURL(zip);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${name}.zip`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    status(createStatus, `Download started · ${bytes(zip.size)}`);
  } catch (error) {
    status(createStatus, message(error), true);
  } finally {
    setCreating(false);
  }
}

createPanel.addEventListener("submit", (event) => {
  event.preventDefault();
  void downloadZip();
});

const chooseZip = element("choose-zip", HTMLButtonElement);
const zipInput = element("zip-input", HTMLInputElement);
const zipContents = element("zip-contents", HTMLElement);
const entryList = element("entry-list", HTMLTableSectionElement);
const entrySummary = element("entry-summary", HTMLElement);
const entryFilter = element("entry-filter", HTMLInputElement);
const showMore = element("show-more", HTMLButtonElement);
const openedName = element("opened-name", HTMLElement);
const extractButton = element("extract-zip", HTMLButtonElement);
const openStatus = element("open-status", HTMLElement);
const extractionResult = element("extraction-result", HTMLElement);
const extractionPath = element("extraction-path", HTMLElement);
const copyPath = element("copy-path", HTMLButtonElement);

let opened: { file: File; entries: Entry[] } | undefined;
let openBusy = false;
const pageSize = 100;
let visibleEntries = pageSize;

function renderEntries() {
  const entries = opened?.entries ?? [];
  const query = entryFilter.value.trim().toLowerCase();
  const matching = query ? entries.filter((entry) => entry.path.toLowerCase().includes(query)) : entries;
  const rows = document.createDocumentFragment();
  for (const entry of matching.slice(0, visibleEntries)) {
    const row = document.createElement("tr");
    const name = row.insertCell();
    name.textContent = entry.path;
    if (entry.kind !== "file") {
      const kind = document.createElement("span");
      kind.className = "kind";
      kind.textContent = entry.kind === "directory" ? "  Folder" : "  Link";
      name.append(kind);
    }
    row.insertCell().textContent = entry.kind === "directory" ? "–" : bytes(entry.size);
    row.insertCell().textContent = entry.kind === "directory" ? "–" : bytes(entry.compressedSize);
    rows.append(row);
  }
  entryList.replaceChildren(rows);
  showMore.hidden = matching.length <= visibleEntries;
  if (query) {
    entrySummary.textContent = `${countLabel(matching.length, "match", "matches")} of ${entries.length.toLocaleString()}`;
  } else {
    entrySummary.textContent = countLabel(entries.length, "entry", "entries");
  }
}

function setOpenBusy(busy: boolean, label = "Extract to disk") {
  openBusy = busy;
  chooseZip.disabled = busy;
  extractButton.disabled = busy || !opened;
  extractButton.textContent = label;
}

async function openZip(file: File) {
  if (openBusy) return;
  if (file.size > uploadLimit) {
    status(openStatus, "Choose a ZIP up to 128 MiB.", true);
    return;
  }
  opened = undefined;
  zipContents.hidden = true;
  openedName.hidden = true;
  extractionResult.hidden = true;
  extractionPath.textContent = "";
  setOpenBusy(true);
  status(openStatus, "Reading the ZIP index…");
  try {
    const response = await post("/api/inspect", file);
    const entries: Entry[] = await response.json();
    opened = { file, entries };
    openedName.textContent = file.name;
    openedName.hidden = false;
    entryFilter.value = "";
    visibleEntries = pageSize;
    renderEntries();
    zipContents.hidden = false;
    status(openStatus, "");
  } catch (error) {
    status(openStatus, message(error), true);
  } finally {
    setOpenBusy(false);
  }
}

chooseZip.addEventListener("click", () => zipInput.click());
zipInput.addEventListener("change", () => {
  const file = zipInput.files?.[0];
  zipInput.value = "";
  if (file) void openZip(file);
});
dropTarget(element("open-drop", HTMLElement), (data) => {
  if (openBusy) return;
  const file = data.files[0];
  if (data.files.length !== 1 || !file) {
    status(openStatus, "Drop one ZIP at a time.", true);
    return;
  }
  void openZip(file);
});
entryFilter.addEventListener("input", () => {
  visibleEntries = pageSize;
  renderEntries();
});
showMore.addEventListener("click", () => {
  visibleEntries += pageSize;
  renderEntries();
  if (showMore.hidden) entryFilter.focus();
});

async function extractOpenedZip() {
  if (!opened || openBusy) return;
  extractionResult.hidden = true;
  extractionPath.textContent = "";
  setOpenBusy(true, "Extracting…");
  status(openStatus, "Extracting the ZIP locally…");
  try {
    const query = new URLSearchParams({ name: opened.file.name });
    const response = await post(`/api/extract?${query}`, opened.file);
    const result: Extraction = await response.json();
    extractionPath.textContent = result.directory;
    extractionResult.hidden = false;
    status(openStatus, `Extracted ${countLabel(result.count, "entry", "entries")}.`);
  } catch (error) {
    status(openStatus, message(error), true);
  } finally {
    setOpenBusy(false);
  }
}

extractButton.addEventListener("click", () => { void extractOpenedZip(); });
copyPath.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(extractionPath.textContent ?? "");
    status(openStatus, "Folder path copied.");
  } catch {
    status(openStatus, "Select the folder path to copy it manually.", true);
  }
});
