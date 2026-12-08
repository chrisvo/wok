import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { runFileAction } from "../src/file-actions";

test("creates sibling ZIPs without overwriting, even for concurrent requests", async () => {
  const root = await mkdtemp(join(tmpdir(), "wok-actions-"));
  try {
    const source = join(root, "A & B.txt");
    await Bun.write(source, "original data");
    await Bun.write(`${source}.zip`, "keep this");
    const outputs = await Promise.all([
      runFileAction("--wok-create-zip", [source]),
      runFileAction("--wok-create-zip", [source]),
    ]);
    expect(outputs.map((path) => basename(path)).sort()).toEqual(["A & B.txt (2).zip", "A & B.txt (3).zip"]);
    expect(await Bun.file(`${source}.zip`).text()).toBe("keep this");
    for (const output of outputs) {
      const files = await new Bun.Archive(Bun.file(output), { format: "zip" }).files();
      expect(await files.get("A & B.txt")?.text()).toBe("original data");
    }
    expect((await readdir(root)).some((entry) => entry.startsWith(".wok-"))).toBe(false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("extracts beside the ZIP and preserves existing folders and empty directories", async () => {
  const root = await mkdtemp(join(tmpdir(), "wok-actions-"));
  try {
    const folder = join(root, "Field notes");
    await mkdir(join(folder, "empty"), { recursive: true });
    await Bun.write(join(folder, "notes.txt"), "original");
    const zip = await runFileAction("--wok-create-zip", [folder]);
    await Bun.write(join(folder, "notes.txt"), "changed");
    const output = await runFileAction("--wok-extract-here", [zip]);
    expect(output).toBe(join(root, "Field notes (2)"));
    expect(await Bun.file(join(folder, "notes.txt")).text()).toBe("changed");
    expect(await Bun.file(join(output, "Field notes", "notes.txt")).text()).toBe("original");
    expect(await readdir(join(output, "Field notes", "empty"))).toEqual([]);

    const damaged = join(root, "damaged.zip");
    await Bun.write(damaged, "invalid");
    await expect(runFileAction("--wok-extract-here", [damaged])).rejects.toThrow();
    expect(await readdir(root)).not.toContain("damaged");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
