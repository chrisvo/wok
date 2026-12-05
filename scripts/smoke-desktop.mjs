import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright-core";

const executable = process.argv[2];
assert.ok(executable, "Pass the path to a packaged Wok executable.");

const temp = await mkdtemp(join(tmpdir(), "wok-desktop-test-"));
const contents = Buffer.from([0, 1, 127, 128, 255]);
const source = join(temp, "input.bin");
const archive = join(temp, "test.zip");
const output = join(temp, "Extracted");
await writeFile(source, contents);

let app;
try {
  app = await electron.launch({
    executablePath: resolve(executable),
    args: [`--user-data-dir=${join(temp, "Profile")}`],
    env: { ...process.env, WOK_OUTPUT_DIR: output },
    timeout: 25_000,
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(15_000);
  await page.getByRole("heading", { name: "ZIP workbench" }).waitFor();
  await page.locator("#files-input").setInputFiles(source);

  const uploads = [];
  page.on("request", (request) => {
    if (request.method() === "POST") uploads.push(request.url());
  });
  await app.evaluate(({ dialog }, destination) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: destination });
  }, archive);
  await page.getByRole("button", { name: "Create and save" }).click();
  await page.getByText(/^Saved ZIP/).waitFor();
  assert.deepEqual((await readFile(archive)).subarray(0, 4), Buffer.from([80, 75, 3, 4]));

  await page.getByRole("button", { name: "Open ZIP", exact: true }).click();
  await page.locator("#zip-input").setInputFiles(archive);
  await page.getByRole("cell", { name: "input.bin" }).waitFor();
  await page.getByRole("button", { name: "Extract to disk" }).click();
  await page.getByText("Extracted 1 entry.", { exact: true }).waitFor();
  const directory = await page.locator("#extraction-path").textContent();
  assert.ok(directory?.startsWith(join(output, "test-")));
  assert.deepEqual(await readFile(join(directory, "input.bin")), contents);
  assert.deepEqual(uploads, [], "Desktop ZIP actions should pass paths to Bun without an HTTP upload.");
  console.log("The packaged Wok window created, opened, and extracted a ZIP byte for byte.");
} finally {
  try {
    await app?.close();
  } finally {
    await rm(temp, { recursive: true, force: true, maxRetries: 4 });
  }
}
