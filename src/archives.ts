import { mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as zlib from "node:zlib";
import { compression, isMethod, isZipPath, uploadLimit } from "./shared";
import type { CompressionMethod, DesktopJob, Entry, Extraction, SavedArchive } from "./shared";

export class InputError extends Error {
  constructor(message: string, public readonly status = 400) {
    super(message);
  }
}

export async function requireNativeZip() {
  // Older Bun versions can silently interpret { format: "zip" } as tar.
  if (typeof zlib.ZipFile?.open === "function" && typeof Bun.Archive === "function") {
    const probe = new Bun.Archive({ "probe.txt": "wok" }, { format: "zip" });
    const bytes = await probe.bytes();
    if (new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0) === 0x504b0304) {
      return;
    }
  }

  throw new Error("Wok needs a Bun build with native ZIP support. Run bun upgrade --canary.");
}

function zipOptions(method: CompressionMethod, requestedLevel?: number): Bun.ZipArchiveOptions {
  const options: Bun.ZipArchiveOptions = { format: "zip", compress: method };
  if (method !== "store") {
    const { defaultLevel, maxLevel } = compression[method];
    const level = requestedLevel ?? defaultLevel;
    if (!Number.isInteger(level) || level < 1 || level > maxLevel) {
      throw new InputError(`Choose a compression level between 1 and ${maxLevel}.`);
    }
    options.level = level;
  }
  return options;
}

export async function saveZipToDisk(job: Extract<DesktopJob, { kind: "save" }>): Promise<SavedArchive> {
  const files = Object.fromEntries(job.files.map(({ path, source }) => [path, Bun.file(source)]));
  await Bun.Archive.write(job.destination, files, zipOptions(job.method, job.level));
  return { bytes: (await stat(job.destination)).size };
}

export async function createZip(request: Request): Promise<Blob> {
  const form = await request.formData().catch(() => {
    throw new InputError("Choose files and try again. The upload could not be read.");
  });
  const method = form.get("method");
  if (!isMethod(method)) {
    throw new InputError("Choose Deflate, Store, or Zstandard compression.");
  }
  const level = form.get("level");
  const options = zipOptions(method, level === null ? undefined : Number(level));
  const files = form.getAll("file");
  const rawPaths = form.get("paths");
  let paths: unknown;
  try {
    paths = typeof rawPaths === "string" ? JSON.parse(rawPaths) : undefined;
  } catch {
    throw new InputError("The file list could not be read.");
  }
  if (!Array.isArray(paths) || files.length === 0 || paths.length !== files.length) {
    throw new InputError("Choose at least one file.");
  }

  const entries = new Map<string, File>();
  let size = 0;
  for (const [index, file] of files.entries()) {
    const path: unknown = paths[index];
    if (!isZipPath(path) || typeof file === "string") {
      throw new InputError("A file has a path Wok cannot put in a ZIP.");
    }
    if (entries.has(path)) {
      throw new InputError(`More than one file has the path ${JSON.stringify(path)}.`);
    }
    entries.set(path, file);
    size += file.size;
  }
  if (size > uploadLimit) {
    throw new InputError("Choose up to 128 MiB of files per ZIP.", 413);
  }

  return new Bun.Archive(Object.fromEntries(entries), options).blob();
}

async function withZipFile<T>(request: Request, use: (path: string) => Promise<T>): Promise<T> {
  const file = await request.blob();
  if (file.size > uploadLimit) {
    throw new InputError("Choose a ZIP up to 128 MiB.", 413);
  }
  if (file.size === 0) {
    throw new InputError("Choose a ZIP archive.");
  }

  const temp = await mkdtemp(join(tmpdir(), "wok-"));
  const path = join(temp, "upload.zip");
  try {
    await Bun.write(path, file);
    return await use(path);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

export function inspectZip(request: Request): Promise<Entry[]> {
  return withZipFile(request, inspectZipFile);
}

export async function inspectZipFile(path: string): Promise<Entry[]> {
  const archive = await zlib.ZipFile.open(path);
  try {
    const entries: Entry[] = [];
    for (const [name, entry] of archive.entriesSync()) {
      entries.push({
        path: name,
        size: entry.size,
        compressedSize: entry.compressedSize,
        kind: entry.isDirectory ? "directory" : entry.isSymlink ? "symlink" : "file",
      });
    }
    return entries;
  } finally {
    await archive.close();
  }
}

export function extractZip(
  request: Request,
  outputRoot: string,
  archiveName: string,
): Promise<Extraction> {
  return withZipFile(request, (path) => extractZipFile(path, outputRoot, archiveName));
}

export async function extractZipFile(path: string, outputRoot: string, archiveName: string): Promise<Extraction> {
  const safeName = archiveName.replace(/\.zip$/i, "").replace(/[^\p{L}\p{N}_-]+/gu, "-");
  const prefix = [...safeName].slice(0, 50).join("").replace(/^-+|-+$/g, "") || "archive";
  await mkdir(outputRoot, { recursive: true });
  const directory = await mkdtemp(join(outputRoot, `${prefix}-`));
  return extractZipInto(path, directory);
}

// The caller reserves a new directory so failed extraction can remove it safely.
export async function extractZipInto(path: string, directory: string): Promise<Extraction> {
  try {
    const count = await new Bun.Archive(Bun.file(path), { format: "zip" }).extract(directory);
    return { directory, count };
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}
