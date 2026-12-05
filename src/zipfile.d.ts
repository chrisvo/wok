import "node:zlib";

// The canary implements ZipFile ahead of the published Node type definitions.
declare module "node:zlib" {
  export const ZipFile: {
    open(path: string): Promise<{
      close(): Promise<void>;
      entriesSync(): Iterable<[string, {
        size: number;
        compressedSize: number;
        isDirectory: boolean;
        isSymlink: boolean;
      }]>;
    }>;
  };
}
