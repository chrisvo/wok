import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { createZip, extractZip, extractZipFile, InputError, inspectZip, inspectZipFile, requireNativeZip, saveZipToDisk } from "./archives";
import { runFileAction } from "./file-actions";
import { isFileAction, uploadLimit } from "./shared";
import type { DesktopJob, EngineRequest, EngineResponse } from "./shared";
import page from "./web/index.html";

interface WokOptions {
  port: number;
  outputRoot: string;
}

export function startWok({ port, outputRoot }: WokOptions) {
  return Bun.serve({
    hostname: "127.0.0.1",
    port,
    development: false,
    idleTimeout: 255,
    maxRequestBodySize: uploadLimit + 8 * 1024 * 1024,
    routes: { "/": page },
    async fetch(request, server) {
      const url = new URL(request.url);
      if (request.method !== "POST" || !url.pathname.startsWith("/api/")) {
        return new Response("Page not found", { status: 404 });
      }
      if (request.headers.get("host") !== server.url.host ||
          request.headers.get("origin") !== server.url.origin) {
        return Response.json({ error: "Open Wok at the local address printed in your terminal." }, { status: 403 });
      }

      const headers = { "Cache-Control": "no-store" };
      try {
        switch (url.pathname) {
          case "/api/create":
            return new Response(await createZip(request), {
              headers: { ...headers, "Content-Type": "application/zip" },
            });
          case "/api/inspect":
            return Response.json(await inspectZip(request), { headers });
          case "/api/extract": {
            const name = url.searchParams.get("name") ?? "archive";
            return Response.json(await extractZip(request, outputRoot, name), { headers });
          }
          default:
            return Response.json({ error: "Unknown operation." }, { status: 404, headers });
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : "The ZIP operation failed.";
        const isZipError = error instanceof Error && "code" in error &&
          typeof error.code === "string" && error.code.startsWith("ERR_ZIP_");
        const status = error instanceof InputError ? error.status : isZipError ? 422 : 500;
        return Response.json({ error: message }, { status, headers });
      }
    },
  });
}

function handleDesktopJobs(outputRoot: string) {
  function run(job: DesktopJob) {
    switch (job.kind) {
      case "save": return saveZipToDisk(job);
      case "inspect": return inspectZipFile(job.source);
      case "extract": return extractZipFile(job.source, outputRoot, basename(job.source));
    }
  }

  process.on("message", async ({ id, job }: EngineRequest) => {
    let reply: EngineResponse;
    try {
      reply = { id, result: await run(job) };
    } catch (error) {
      reply = { id, error: error instanceof Error ? error.message : "The ZIP operation failed." };
    }
    if (process.connected) process.send?.(reply, () => {});
  });
}

async function main() {
  await requireNativeZip();
  const [action, ...sources] = process.argv.slice(2);
  if (isFileAction(action)) {
    console.log(await runFileAction(action, sources));
    return;
  }
  const port = Number(process.env.WOK_PORT ?? 4173);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error("Set WOK_PORT to a port between 0 and 65535.");
  }
  const outputRoot = resolve(process.env.WOK_OUTPUT_DIR ?? join(homedir(), "Downloads", "Wok"));
  const server = startWok({ port, outputRoot });
  if (process.connected) {
    handleDesktopJobs(outputRoot);
    process.once("disconnect", () => { void server.stop(true); });
  }
  console.log(`Wok is ready at ${server.url.origin}`);
  console.log(`Extracted folders go to ${outputRoot}`);
  if (process.env.WOK_DESKTOP === "1") {
    // Electron owns this pipe. A closed pipe also handles an unexpected exit.
    process.stdin.once("end", () => { void server.stop(true); });
    process.stdin.resume();
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
