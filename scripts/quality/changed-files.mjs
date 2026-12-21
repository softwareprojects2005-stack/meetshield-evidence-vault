export function parseNullSeparatedNames(output) {
  if (!output) return [];
  const text =
    typeof output === "string" ? output : Buffer.isBuffer(output) ? output.toString("utf8") : "";
  return text
    .split("\0")
    .map((value) => value.trim())
    .filter(Boolean);
}

export function normalizeChangedPath(value) {
  return value.replace(/\\/g, "/").replace(/^\.\/+/, "");
}

export function mergeChangedPaths(...groups) {
  const merged = new Set();
  for (const group of groups) {
    for (const value of group ?? []) {
      const normalized = normalizeChangedPath(value);
      if (normalized) merged.add(normalized);
    }
  }
  return [...merged];
}

export function isGeneratedChangedFile(file) {
  return (
    file === "src/routeTree.gen.ts" ||
    file.startsWith("test-results/") ||
    file.startsWith("playwright-report/") ||
    file.startsWith("blob-report/") ||
    file.startsWith(".lovable/") ||
    file.startsWith("public/mediapipe-wasm/") ||
    file.startsWith(".output/") ||
    file.startsWith(".wrangler/")
  );
}

export function isLintableChangedFile(file) {
  return !isGeneratedChangedFile(file) && /\.(ts|tsx|js|mjs|cjs)$/i.test(file);
}

export function isPrettierChangedFile(file) {
  return (
    !isGeneratedChangedFile(file) && /\.(ts|tsx|js|mjs|cjs|json|md|css|html|yml|yaml)$/i.test(file)
  );
}
