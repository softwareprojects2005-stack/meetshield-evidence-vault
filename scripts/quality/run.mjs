import { spawnSync } from "node:child_process";
import { existsSync as isFile, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  mergeChangedPaths,
  parseNullSeparatedNames,
  isLintableChangedFile,
  isPrettierChangedFile,
} from "./changed-files.mjs";

const node = process.execPath;
const npmExecPath = process.env.npm_execpath;
const npmDir = npmExecPath ? path.dirname(npmExecPath) : null;
const npmCli = npmExecPath && isFile(npmExecPath) ? npmExecPath : null;
const npxCli =
  npmDir && isFile(path.join(npmDir, "npx-cli.js")) ? path.join(npmDir, "npx-cli.js") : null;
const npm = npmCli ? node : process.platform === "win32" ? "npm.cmd" : "npm";
const npmPrefix = npmCli ? [npmCli] : [];
const npx = npxCli ? node : process.platform === "win32" ? "npx.cmd" : "npx";
const npxPrefix = npxCli ? [npxCli] : [];
const playwrightOutput = mkdtempSync(path.join(tmpdir(), "meetshield-quality-playwright-"));

console.log(`[quality] Playwright artifacts will be written to ${playwrightOutput}`);

function run(label, command, args) {
  console.log(`\n[quality] ${label}`);
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    stdio: "inherit",
    env: process.env,
  });
  if (result.error) {
    console.error(`[quality] Unable to start ${label}: ${result.error.message}`);
    return false;
  }
  if (result.status !== 0) {
    console.error(`[quality] FAILED: ${label} (exit ${result.status})`);
    return false;
  }
  console.log(`[quality] PASS: ${label}`);
  return true;
}

function checkUntrackedDiffs(files) {
  console.log("\n[quality] Untracked git diff check");
  let passed = true;
  for (const file of files) {
    const result = spawnSync(
      "git",
      ["-c", "core.safecrlf=false", "diff", "--no-index", "--check", "--", "/dev/null", file],
      {
        cwd: process.cwd(),
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    if (
      result.error ||
      (result.status !== 0 && result.status !== 1) ||
      result.stdout ||
      result.stderr
    ) {
      console.error(`[quality] Untracked diff check failed: ${file}`);
      if (result.error) console.error(result.error.message);
      if (result.stdout) console.error(result.stdout.trimEnd());
      if (result.stderr) console.error(result.stderr.trimEnd());
      passed = false;
    }
  }
  if (passed) console.log("[quality] PASS: Untracked git diff check");
  return passed;
}

function gitOutput(args, nul = false) {
  const result = spawnSync("git", args, {
    cwd: process.cwd(),
    encoding: nul ? null : "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (result.status !== 0) return [];
  if (nul) return parseNullSeparatedNames(result.stdout);
  return result.stdout
    .split(/\r?\n/)
    .map((value) => value.trim())
    .filter(Boolean);
}

const stagedFiles = gitOutput(["diff", "--cached", "--name-only", "-z", "--"], true);
const unstagedFiles = gitOutput(["diff", "--name-only", "-z", "--"], true);
const untrackedFiles = gitOutput(["ls-files", "--others", "--exclude-standard", "-z"], true);
const uniqueChangedFiles = mergeChangedPaths(stagedFiles, unstagedFiles, untrackedFiles).filter(
  (file) => isFile(file),
);
const lintFiles = uniqueChangedFiles.filter(isLintableChangedFile);
const prettierFiles = uniqueChangedFiles.filter(isPrettierChangedFile);

const checks = [
  run("Complete Vitest suite", npm, [
    ...npmPrefix,
    "test",
    "--",
    "--pool=threads",
    "--maxWorkers=1",
  ]),
  run("Source-clock evaluation tests", node, [
    "--experimental-strip-types",
    "--test",
    "scripts/source-clock-evaluation/evaluation-core.test.mjs",
    "scripts/source-clock-evaluation/reference-pipeline.test.mjs",
  ]),
  run("Real-browser Playwright validation", npm, [
    ...npmPrefix,
    "run",
    "test:e2e",
    "--",
    "--output",
    playwrightOutput,
  ]),
  run("TypeScript", npx, [...npxPrefix, "tsc", "--noEmit"]),
  run("Production build", npm, [...npmPrefix, "run", "build"]),
];

if (lintFiles.length > 0) {
  checks.push(
    run("ESLint (changed implementation files)", npx, [...npxPrefix, "eslint", ...lintFiles]),
  );
} else {
  checks.push(run("ESLint (no changed TypeScript files)", npx, [...npxPrefix, "eslint", "."]));
}

if (prettierFiles.length > 0) {
  checks.push(
    run("Prettier (changed formatted files)", npx, [
      ...npxPrefix,
      "prettier",
      "--check",
      ...prettierFiles,
    ]),
  );
} else {
  console.log("\n[quality] Prettier: no changed formatted files");
  checks.push(true);
}

checks.push(
  run("Unstaged git diff check", "git", ["diff", "--check"]),
  run("Staged git diff check", "git", ["diff", "--cached", "--check"]),
  checkUntrackedDiffs(untrackedFiles),
  run("Production dependency audit", npm, [...npmPrefix, "audit", "--omit=dev"]),
);

console.log("\n[quality] Repository-wide baseline diagnostics:");
console.log(
  "[quality] Optional/diagnostic: npm run lint and npx prettier --check . may report pre-existing repository formatting debt.",
);

const passed = checks.every(Boolean);
if (!passed) {
  console.error("\n[quality] QUALITY GATE FAILED");
  process.exit(1);
}
console.log("\n[quality] QUALITY GATE PASSED");
