import { afterAll, expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { requireNativeZip } from "../src/archives";
import { startWok } from "../src/server";
import type { Entry, Extraction } from "../src/shared";

await requireNativeZip();

const root = await mkdtemp(join(tmpdir(), "wok-test-"));
const outputRoot = join(root, "extracted");
const server = startWok({ port: 0, outputRoot });

afterAll(async () => {
  await server.stop(true);
  await rm(root, { recursive: true, force: true });
});

function post(path: string, body: BodyInit) {
  return fetch(new URL(path, server.url), {
    method: "POST",
    headers: { Origin: server.url.origin },
    body,
  });
}

function selection(method: string, paths: string[]) {
  const form = new FormData();
  form.set("method", method);
  form.set("paths", JSON.stringify(paths));
  for (const path of paths) {
    form.append("file", new Blob([`wok ${path}\n`.repeat(500)]), "input.txt");
  }
  return form;
}

test.each(["deflate", "store", "zstd"])("creates and inspects a %s ZIP", async (method) => {
  const created = await post("/api/create", selection(method, ["folder/notes.txt", "README.md"]));
  expect(created.status).toBe(200);
  const zip = await created.blob();
  expect([...new Uint8Array(await zip.slice(0, 4).arrayBuffer())]).toEqual([80, 75, 3, 4]);

  const inspected = await post("/api/inspect", zip);
  expect(inspected.status).toBe(200);
  const entries: Entry[] = await inspected.json();
  expect(entries.map((entry) => entry.path)).toEqual(["folder/notes.txt", "README.md"]);
  for (const entry of entries) {
    if (method === "store") {
      expect(entry.compressedSize).toBe(entry.size);
    } else {
      expect(entry.compressedSize).toBeLessThan(entry.size);
    }
  }
});

test("extracts binary files into a fresh directory each time", async () => {
  const data = Uint8Array.from([0, 10, 127, 255]);
  const zip = await new Bun.Archive({ "nested/data.bin": data }, { format: "zip" }).blob();
  const extracted = await post("/api/extract?name=sample.zip", zip);
  expect(extracted.status).toBe(200);
  const first: Extraction = await extracted.json();
  expect(first.directory).toStartWith(join(outputRoot, "sample-"));
  expect(await Bun.file(join(first.directory, "nested/data.bin")).bytes()).toEqual(data);

  const repeated = await post("/api/extract?name=sample.zip", zip);
  const second: Extraction = await repeated.json();
  expect(repeated.status).toBe(200);
  expect(second.directory).not.toBe(first.directory);
  expect(await Bun.file(join(first.directory, "nested/data.bin")).bytes()).toEqual(data);
});

test("cleans up a failed extraction", async () => {
  const response = await post("/api/extract?name=broken.zip", new Blob(["Invalid ZIP data"]));
  expect(response.ok).toBe(false);
  expect((await readdir(outputRoot)).some((name) => name.startsWith("broken-"))).toBe(false);
});

test("rejects duplicate paths and requests from other origins", async () => {
  const duplicate = await post("/api/create", selection("deflate", ["same.txt", "same.txt"]));
  expect(duplicate.status).toBe(400);

  const foreign = await fetch(new URL("/api/create", server.url), {
    method: "POST",
    headers: { Origin: "https://example.com" },
    body: selection("deflate", ["notes.txt"]),
  });
  expect(foreign.status).toBe(403);
});
