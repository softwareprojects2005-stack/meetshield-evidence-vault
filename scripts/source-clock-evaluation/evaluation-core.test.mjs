import assert from "node:assert/strict";
import test from "node:test";

import { compareGaps, compareTimestamp, summarizeSegments } from "./evaluation-core.mjs";

test("timestamp checks use a declared tolerance and report signed error", () => {
  assert.deepEqual(compareTimestamp(1.25, 1.2505, 0.001), {
    status: "PASS",
    errorSec: 0.0004999999999999449,
    toleranceSec: 0.001,
    reason: null,
  });
  assert.equal(compareTimestamp(1.25, 1.252, 0.001).status, "FAIL");
});

test("missing and invalid timestamps abstain instead of substituting zero", () => {
  assert.equal(compareTimestamp(null, 0, 0.001).status, "ABSTAINED");
  assert.equal(compareTimestamp(0, Number.NaN, 0.001).status, "ABSTAINED");
});

test("segment summaries retain explicit timestamp gaps", () => {
  const result = summarizeSegments([
    { timestampSec: 1, durationSec: 0.5 },
    { timestampSec: 1.75, durationSec: 0.25 },
  ]);
  assert.equal(result.status, "AVAILABLE");
  assert.equal(result.startSec, 1);
  assert.equal(result.endSec, 2);
  assert.deepEqual(result.gaps, [{ afterSegment: 0, beforeSegment: 1, durationSec: 0.25 }]);
  assert.deepEqual(
    summarizeSegments(
      [
        { timestampSec: 0, durationSec: 1 },
        { timestampSec: 1.00001, durationSec: 1 },
      ],
      0.001,
    ).gaps,
    [],
  );
});

test("invalid segment times and inconsistent presentation order abstain", () => {
  assert.equal(summarizeSegments([{ timestampSec: 1, durationSec: 0 }]).status, "ABSTAINED");
  assert.equal(
    summarizeSegments([
      { timestampSec: 2, durationSec: 0.5 },
      { timestampSec: 1, durationSec: 0.5 },
    ]).status,
    "ABSTAINED",
  );
});

test("gap comparison rejects missing, additional, or out-of-tolerance gaps", () => {
  assert.equal(compareGaps(null, [], 0.001).status, "ABSTAINED");
  assert.equal(compareGaps([{ durationSec: 0.5 }], [], 0.001).status, "FAIL");
  assert.equal(compareGaps([{ durationSec: 0.5 }], [{ durationSec: 0.502 }], 0.001).status, "FAIL");
});
