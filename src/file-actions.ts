import { constants } from "node:fs";
import { copyFile, link, lstat, mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { extractZipInto } from "./archives";
import { isZipPath } from "./shared";
import type { FileAction } from "./shared";

function errorCode(error: unknown) {
  return error instanceof Error && "code" in error ? error.code : undefined;
}

async function unusedSibling(
  parent: string,
  stem: string,
  extension: string,
  claim: (path: string) => Promise<unknown>,
) {
  for (let index = 1; ; index++) {
    const name = index === 1 ? stem : `${stem} (${index})`;
    const path = join(parent, name + extension);
    try {
      await claim(path);
      return path;
    } catch (error) {
      if (errorCode(error) !== "EEXIST") throw error;
    }
  }
}

async function publishArchive(staged: string, destination: string) {
  try {
    await link(staged, destination);
  } catch (error) {
    switch (errorCode(error)) {
      // Some removable and network filesystems do not support hard links.
      case "EPERM":
      case "ENOSYS":
      case "ENOTSUP":
      case "EOPNOTSUPP":
      case "EXDEV":
        await copyFile(staged, destination, constants.COPYFILE_EXCL);
        return;
      default:
        throw error;
    }
  }
}

async function zipBeside(source: string) {
  const name = basename(source);
  if (!isZipPath(name)) throw new Error("Select a file or folder with a valid ZIP path.");

  const entries = new Map<string, Bun.BunFile | string>();
  const info = await lstat(source);
  if (info.isFile()) {
    entries.set(name, Bun.file(source));
  } else if (info.isDirectory()) {
    entries.set(`${name}/`, "");
    const children = await readdir(source, { recursive: true, withFileTypes: true });
    for (const child of children) {
      if (!child.isDirectory() && !child.isFile()) continue;
      const path = join(child.parentPath, child.name);
      const entry = `${name}/${relative(source, path).split(sep).join("/")}`;
      if (!isZipPath(entry)) throw new Error(`Cannot put ${entry} in a ZIP.`);
      if (child.isDirectory()) entries.set(`${entry}/`, "");
      else entries.set(entry, Bun.file(path));
    }
  } else {
    throw new Error("Select a regular file or folder.");
  }

  const parent = dirname(source);
  const temp = await mkdtemp(join(parent, ".wok-"));
  const staged = join(temp, "archive.zip");
  try {
    await Bun.Archive.write(staged, Object.fromEntries(entries), { format: "zip" });
    return await unusedSibling(parent, name, ".zip", (path) => publishArchive(staged, path));
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

async function extractBeside(source: string) {
  const name = basename(source);
  if (!/\.zip$/i.test(name) || !(await lstat(source)).isFile()) {
    throw new Error("Select a ZIP file to extract.");
  }

  const stem = name.slice(0, -4);
  const directory = await unusedSibling(dirname(source), !stem || stem === "." || stem === ".." ? "Archive" : stem, "", mkdir);
  return (await extractZipInto(source, directory)).directory;
}

export async function runFileAction(action: FileAction, sources: string[]) {
  const [source] = sources;
  if (!source || sources.length !== 1 || !isAbsolute(source)) {
    throw new Error("Select one local file or folder.");
  }
  if (action === "--wok-create-zip") return zipBeside(source);
  return extractBeside(source);
}
