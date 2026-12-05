import { $ } from "bun";
import { requireNativeZip } from "../src/archives";

await requireNativeZip();

const bun = process.execPath;
const engine = process.platform === "win32" ? ".desktop/wok-engine.exe" : ".desktop/wok-engine";

await $`${bun} build desktop/main.ts --target=node --format=cjs --external=electron --outfile=.desktop/main.cjs`;
await $`${bun} build desktop/preload.ts --target=node --format=cjs --external=electron --outfile=.desktop/preload.cjs`;
await $`${bun} build src/server.ts --compile --no-compile-autoload-dotenv --no-compile-autoload-bunfig --outfile=${engine}`;
