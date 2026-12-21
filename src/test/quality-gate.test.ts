import { describe, expect, it } from "vitest";

import {
  isGeneratedChangedFile,
  isLintableChangedFile,
  isPrettierChangedFile,
  mergeChangedPaths,
  parseNullSeparatedNames,
} from "../../scripts/quality/changed-files.mjs";

describe("Quality gate changed-file discovery", () => {
  it("deduplicates staged, unstaged, and untracked paths", () => {
    expect(
      mergeChangedPaths(
        ["src/routes/auth.tsx", "src/file with spaces.tsx"],
        ["src/routes/auth.tsx", "src/lib/preferences.ts"],
        ["src/file with spaces.tsx", "scripts/quality/run.mjs"],
      ),
    ).toEqual([
      "src/routes/auth.tsx",
      "src/file with spaces.tsx",
      "src/lib/preferences.ts",
      "scripts/quality/run.mjs",
    ]);
  });

  it("parses NUL-separated Git output without splitting filenames", () => {
    expect(parseNullSeparatedNames("src/file with spaces.tsx\0src/routes/auth.tsx\0")).toEqual([
      "src/file with spaces.tsx",
      "src/routes/auth.tsx",
    ]);
  });

  it("applies checks only to relevant implementation files", () => {
    expect(isLintableChangedFile("src/routes/auth.tsx")).toBe(true);
    expect(isLintableChangedFile("README.md")).toBe(false);
    expect(isPrettierChangedFile("scripts/quality/run.mjs")).toBe(true);
    expect(isGeneratedChangedFile("src/routeTree.gen.ts")).toBe(true);
    expect(isPrettierChangedFile("src/routeTree.gen.ts")).toBe(false);
    expect(isGeneratedChangedFile("test-results/.last-run.json")).toBe(true);
    expect(isPrettierChangedFile("test-results/.last-run.json")).toBe(false);
  });
});
