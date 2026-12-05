export const uploadLimit = 128 * 1024 * 1024;

export const compression = {
  deflate: { defaultLevel: 6, maxLevel: 12 },
  store: { defaultLevel: 0, maxLevel: 0 },
  zstd: { defaultLevel: 3, maxLevel: 22 },
};

export function isMethod(value: unknown): value is keyof typeof compression {
  return value === "deflate" || value === "store" || value === "zstd";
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
