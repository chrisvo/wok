export const uploadLimit = 128 * 1024 * 1024;

export const compression = {
  deflate: { defaultLevel: 6, maxLevel: 12 },
  store: { defaultLevel: 0, maxLevel: 0 },
  zstd: { defaultLevel: 3, maxLevel: 22 },
};

export type CompressionMethod = keyof typeof compression;

export function isMethod(value: unknown): value is CompressionMethod {
  return value === "deflate" || value === "store" || value === "zstd";
}

export function isZipPath(value: unknown): value is string {
  return typeof value === "string" && value.split("/").every(
    (part) => part && part !== "." && part !== ".." && !/[\\\x00-\x1f]/.test(part),
  );
}

export type FileAction = "--wok-create-zip" | "--wok-extract-here";

export function isFileAction(value: unknown): value is FileAction {
  return value === "--wok-create-zip" || value === "--wok-extract-here";
}

export interface Entry {
  path: string;
  size: number;
  compressedSize: number;
  kind: "file" | "directory" | "symlink";
}

export interface Extraction {
  directory: string;
  count: number;
}

export interface FileSelection {
  path: string;
  file: File;
}

export interface SavedArchive {
  bytes: number;
}

export interface DesktopZip {
  save(name: string, files: FileSelection[], method: CompressionMethod, level: number | undefined): Promise<SavedArchive | undefined>;
  inspect(file: File): Promise<Entry[]>;
  extract(file: File): Promise<Extraction>;
}

export type DesktopJob =
  | {
      kind: "save";
      files: { path: string; source: string }[];
      destination: string;
      method: CompressionMethod;
      level?: number;
    }
  | { kind: "inspect"; source: string }
  | { kind: "extract"; source: string };

export interface EngineRequest {
  id: number;
  job: DesktopJob;
}

export type EngineResult = SavedArchive | Entry[] | Extraction;
export type EngineResponse = { id: number } & (
  | { result: EngineResult }
  | { error: string }
);
