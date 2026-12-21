import { createReadStream } from "node:fs";
import { readFile, realpath, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const fixturesArg = args.indexOf("--fixtures");
const candidateArg = args.indexOf("--candidate");
const portArg = args.indexOf("--port");
if (fixturesArg < 0 || !args[fixturesArg + 1] || candidateArg < 0 || !args[candidateArg + 1]) {
  throw new Error(
    "Usage: node scripts/source-clock-evaluation/serve-browser.mjs --fixtures <dir> --candidate <mediabunny-package-dir> [--port 41777]",
  );
}

const fixtureRoot = await realpath(path.resolve(args[fixturesArg + 1]));
const candidateRoot = await realpath(path.resolve(args[candidateArg + 1]));
const port = portArg >= 0 ? Number(args[portArg + 1]) : 41777;
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid local port.");

const manifestPath = path.join(fixtureRoot, "manifest.json");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
const candidatePackagePath = path.join(candidateRoot, "package.json");
const candidatePackage = JSON.parse(await readFile(candidatePackagePath, "utf8"));
if (candidatePackage.name !== "mediabunny") {
  throw new Error("The isolated evaluation candidate must be the Mediabunny package.");
}
const browserBundlePath = path.join(candidateRoot, "dist", "bundles", "mediabunny.min.mjs");
const browserBundleBytes = (await stat(browserBundlePath)).size;

const allowedFixtures = new Set(manifest.fixtures.map((fixture) => fixture.file));
const browserResultPath = path.join(fixtureRoot, "source-clock-browser-results.json");
const allowedStaticFiles = new Map([
  ["/", ["browser-harness.html", "text/html; charset=utf-8"]],
  ["/browser-harness.css", ["browser-harness.css", "text/css; charset=utf-8"]],
  ["/browser-harness.mjs", ["browser-harness.mjs", "text/javascript; charset=utf-8"]],
  ["/evaluation-core.mjs", ["evaluation-core.mjs", "text/javascript; charset=utf-8"]],
]);

function contentType(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  return (
    {
      ".js": "text/javascript; charset=utf-8",
      ".mjs": "text/javascript; charset=utf-8",
      ".json": "application/json; charset=utf-8",
      ".mp4": "video/mp4",
      ".m4a": "audio/mp4",
      ".mkv": "video/x-matroska",
      ".mka": "audio/x-matroska",
      ".webm": "audio/webm",
      ".wav": "audio/wav",
      ".wasm": "application/wasm",
    }[extension] ?? "application/octet-stream"
  );
}

function sendFile(response, filePath, type) {
  stat(filePath)
    .then((fileStat) => {
      response.writeHead(200, {
        "Content-Length": fileStat.size,
        "Content-Type": type ?? contentType(filePath),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      });
      createReadStream(filePath).pipe(response);
    })
    .catch(() => {
      response.writeHead(404);
      response.end("Not found");
    });
}

const server = createServer((request, response) => {
  const requestUrl = new URL(request.url ?? "/", "http://127.0.0.1");
  const pathname = decodeURIComponent(requestUrl.pathname);
  response.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; worker-src 'self' blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'",
  );
  response.setHeader("Cross-Origin-Resource-Policy", "same-origin");

  if (request.method === "POST" && pathname === "/evaluation-results") {
    if (request.headers["content-type"]?.split(";")[0].trim() !== "application/json") {
      response.writeHead(415);
      response.end("Only JSON evaluation metadata is accepted.");
      return;
    }
    const chunks = [];
    let bodyBytes = 0;
    let tooLarge = false;
    request.on("data", (chunk) => {
      bodyBytes += chunk.length;
      if (bodyBytes > 1024 * 1024) {
        tooLarge = true;
        chunks.length = 0;
      } else if (!tooLarge) {
        chunks.push(chunk);
      }
    });
    request.on("end", async () => {
      if (tooLarge) {
        response.writeHead(413);
        response.end("Evaluation metadata exceeds the 1 MiB limit.");
        return;
      }
      try {
        const result = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (
          result?.schemaVersion !== "meetshield-source-clock-browser-result-v1" ||
          !Array.isArray(result.fixtures) ||
          result.fixtures.length > manifest.fixtures.length
        ) {
          response.writeHead(400);
          response.end("Invalid evaluation result shape.");
          return;
        }
        await writeFile(browserResultPath, `${JSON.stringify(result, null, 2)}\n`);
        response.writeHead(201, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ saved: true, file: path.basename(browserResultPath) }));
      } catch {
        response.writeHead(400);
        response.end("Malformed evaluation JSON.");
      }
    });
    return;
  }

  if (request.method !== "GET") {
    response.writeHead(405, { Allow: "GET, POST" });
    response.end(
      "POST is restricted to bounded JSON evaluation metadata; media uploads are not accepted.",
    );
    return;
  }

  if (allowedStaticFiles.has(pathname)) {
    const [file, type] = allowedStaticFiles.get(pathname);
    sendFile(response, path.join(scriptDir, file), type);
    return;
  }

  if (pathname === "/manifest.json") {
    sendFile(response, manifestPath, "application/json; charset=utf-8");
    return;
  }

  if (pathname === "/candidate-version.json") {
    response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    response.end(
      JSON.stringify({
        name: candidatePackage.name,
        version: candidatePackage.version,
        license: candidatePackage.license,
        browserBundle: "dist/bundles/mediabunny.min.mjs",
        browserBundleBytes,
      }),
    );
    return;
  }

  if (pathname.startsWith("/fixtures/")) {
    const file = pathname.slice("/fixtures/".length);
    if (!allowedFixtures.has(file) || path.basename(file) !== file) {
      response.writeHead(404);
      response.end("Fixture not found");
      return;
    }
    sendFile(response, path.join(fixtureRoot, file));
    return;
  }

  if (pathname.startsWith("/candidate/")) {
    const relativePath = pathname.slice("/candidate/".length);
    const filePath = path.resolve(candidateRoot, relativePath);
    if (!filePath.startsWith(`${candidateRoot}${path.sep}`)) {
      response.writeHead(403);
      response.end("Forbidden");
      return;
    }
    sendFile(response, filePath);
    return;
  }

  response.writeHead(404);
  response.end("Not found");
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Local-only evaluation harness: http://127.0.0.1:${port}/`);
  console.log(`Server PID: ${process.pid}`);
  console.log(`Fixtures: ${fixtureRoot}`);
  console.log(
    `Candidate: ${candidatePackage.name}@${candidatePackage.version} (${candidatePackage.license})`,
  );
  console.log(
    "Press Ctrl+C to stop the server. Only a bounded local JSON result save is accepted; media is not uploaded.",
  );
});
