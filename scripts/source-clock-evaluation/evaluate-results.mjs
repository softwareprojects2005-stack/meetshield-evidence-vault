import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { compareGaps, compareTimestamp, summarizeSegments } from "./evaluation-core.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);

function option(name, required = true) {
  const index = args.indexOf(name);
  if (index < 0 || !args[index + 1]) {
    if (required) throw new Error(`Missing ${name}.`);
    return null;
  }
  return args[index + 1];
}

const fixtureDir = path.resolve(option("--fixtures"));
const browserResultPath = path.resolve(option("--browser-results"));
const outputPathValue = option("--out", false);
const manifest = JSON.parse(await readFile(path.join(fixtureDir, "manifest.json"), "utf8"));
const browserResult = JSON.parse(await readFile(browserResultPath, "utf8"));

function rationalToSeconds(value) {
  if (
    !value ||
    !Number.isInteger(value.numerator) ||
    !Number.isInteger(value.denominator) ||
    value.denominator === 0
  ) {
    return null;
  }
  return value.numerator / value.denominator;
}

function timeBaseSeconds(value) {
  const match = /^(-?\d+)\/(\d+)$/.exec(value ?? "");
  return match ? Number(match[1]) / Number(match[2]) : null;
}

function firstTimestamp(values) {
  const valid = values.filter((value) => Number.isFinite(value.timestampSec));
  return valid.length ? Math.min(...valid.map((value) => value.timestampSec)) : null;
}

function repeatabilityCheck(first, second, kind, tickToleranceSec) {
  if (!first || !second) {
    return { status: "ABSTAINED", reason: "A repeat run is unavailable." };
  }
  if (first.canDecode !== second.canDecode) {
    return { status: "FAIL", reason: "Decoder availability differed between repeat runs." };
  }

  const checks = {
    trackStart: compareTimestamp(
      first.firstTimestampSec,
      second.firstTimestampSec,
      tickToleranceSec,
    ),
  };
  const firstPacket = firstTimestamp(first.packets ?? []);
  const secondPacket = firstTimestamp(second.packets ?? []);
  checks.firstPacket = compareTimestamp(firstPacket, secondPacket, tickToleranceSec);

  if (kind === "audio" && first.timeline && second.timeline) {
    const sampleRateHz = first.segments?.[0]?.sampleRateHz;
    const toleranceSec =
      Number.isFinite(sampleRateHz) && sampleRateHz > 0 && tickToleranceSec !== null
        ? 1 / sampleRateHz + tickToleranceSec
        : null;
    checks.decodedStart = compareTimestamp(
      first.timeline.startSec,
      second.timeline.startSec,
      toleranceSec,
    );
    checks.decodedEnd = compareTimestamp(
      first.timeline.endSec,
      second.timeline.endSec,
      toleranceSec,
    );
    checks.gaps = compareGaps(first.timeline.gaps, second.timeline.gaps, toleranceSec);
    if (first.resampling?.status === "PASS" && second.resampling?.status === "PASS") {
      checks.resamplingDuration = compareTimestamp(
        first.resampling.outputDurationSec,
        second.resampling.outputDurationSec,
        toleranceSec,
      );
    }
  }
  if (kind === "video") {
    const firstTimeline = summarizeSegments(
      first.decodedSamples?.samples ?? [],
      tickToleranceSec ?? 0,
    );
    const secondTimeline = summarizeSegments(
      second.decodedSamples?.samples ?? [],
      tickToleranceSec ?? 0,
    );
    checks.decodedStart = compareTimestamp(
      firstTimeline.startSec,
      secondTimeline.startSec,
      tickToleranceSec,
    );
    checks.decodedEnd = compareTimestamp(
      firstTimeline.endSec,
      secondTimeline.endSec,
      tickToleranceSec,
    );
  }

  const statuses = Object.values(checks).map((check) => check.status);
  return {
    status: statuses.includes("FAIL")
      ? "FAIL"
      : statuses.includes("ABSTAINED")
        ? "ABSTAINED"
        : "PASS",
    checks,
  };
}

const evaluatedFixtures = manifest.fixtures.map((fixture) => {
  const observed = browserResult.fixtures.find((result) => result.id === fixture.id);
  const runs = observed?.runs ?? (observed ? [observed] : []);
  const primaryRun = runs[0];
  const fixtureResult = {
    id: fixture.id,
    kind: fixture.kind,
    referenceClock: fixture.referenceClock,
    expectedOutcome: fixture.expectedOutcome,
    observedOutcome: observed?.status ?? "ABSTAINED",
    overallStatus: "ABSTAINED",
    file: fixture.file,
    referenceSha256: fixture.sha256,
    observedSha256: primaryRun?.sha256 ?? null,
    sizeBytes: primaryRun?.sizeBytes ?? null,
    referenceContainer: fixture.container ?? null,
    runTimingMs: runs.map((run) => ({ runIndex: run.runIndex, elapsedMs: run.elapsedMs })),
    tracks: [],
    error: primaryRun?.error ?? "No browser result was produced for this fixture.",
  };
  if (!primaryRun) return fixtureResult;

  for (const referenceTrack of fixture.tracks ?? []) {
    const primaryTrack = primaryRun.tracks.find(
      (track) => track.kind === referenceTrack.type && track.index === 0,
    );
    if (!primaryTrack) continue;

    const tickToleranceSec = timeBaseSeconds(referenceTrack.timeBase);
    const referencePacketStartSec = referenceTrack.firstPacket?.timestampSec ?? null;
    const observedPacketStartSec = firstTimestamp(primaryTrack.packets ?? []);
    const hasCodecPriming =
      Number(referenceTrack.codecDelaySamples) > 0 ||
      Number(referenceTrack.firstPacket?.skipSamples) > 0;
    const expectedFirstTimestampSec = hasCodecPriming
      ? referencePacketStartSec
      : (referenceTrack.startTimeSec ?? referencePacketStartSec);
    const trackEvaluation = {
      kind: referenceTrack.type,
      codec: referenceTrack.codec,
      reference: {
        trackStartSec: referenceTrack.startTimeSec ?? referencePacketStartSec,
        firstTimestampComparisonSec: expectedFirstTimestampSec,
        firstPacketPtsSec: referencePacketStartSec,
        firstDecodedFrame: referenceTrack.firstDecodedFrame ?? null,
        codecDelaySamples: referenceTrack.codecDelaySamples ?? null,
        codecDelaySec: referenceTrack.codecDelaySec ?? null,
        timeBase: referenceTrack.timeBase,
        packetGaps: referenceTrack.packetGaps ?? [],
      },
      observed: {
        trackStartSec: primaryTrack.firstTimestampSec,
        firstPacketPtsSec: observedPacketStartSec,
        packetCount: primaryTrack.packets?.length ?? 0,
        packetBoundExceeded: primaryTrack.packetBoundExceeded ?? false,
        decoderDurationSec: primaryTrack.durationSec ?? null,
        canDecode: primaryTrack.canDecode,
        decodeError: primaryTrack.decodeError,
      },
      checks: {},
    };

    trackEvaluation.checks.trackStart = compareTimestamp(
      expectedFirstTimestampSec,
      primaryTrack.firstTimestampSec,
      tickToleranceSec,
    );
    trackEvaluation.checks.firstPacketPts = compareTimestamp(
      referencePacketStartSec,
      observedPacketStartSec,
      tickToleranceSec,
    );

    if (referenceTrack.type === "audio" && Array.isArray(primaryTrack.segments)) {
      const observedTimeline = summarizeSegments(
        primaryTrack.segments,
        primaryTrack.segments[0]?.sampleRateHz ? 1 / primaryTrack.segments[0].sampleRateHz : 0,
      );
      const expectedStartSec = rationalToSeconds(fixture.requestedInputOffsetsSec?.audio);
      const expectedDurationSec = fixture.sourceSignalDurationSec?.audio;
      const sampleRateHz = primaryTrack.segments[0]?.sampleRateHz;
      const sampleToleranceSec =
        Number.isFinite(sampleRateHz) && sampleRateHz > 0 ? 1 / sampleRateHz : null;
      const decodedToleranceSec =
        sampleToleranceSec !== null && tickToleranceSec !== null
          ? sampleToleranceSec + tickToleranceSec
          : null;
      const expectedEndSec =
        expectedStartSec !== null && Number.isFinite(expectedDurationSec)
          ? expectedStartSec + expectedDurationSec
          : null;
      const expectedPacketGaps = (referenceTrack.packetGaps ?? [])
        .filter((gap) => gap.durationSec > (tickToleranceSec ?? Infinity))
        .map((gap) => ({ durationSec: gap.durationSec }));

      trackEvaluation.observed.decodedTimeline = observedTimeline;
      trackEvaluation.checks.decodedReferenceStart = compareTimestamp(
        expectedStartSec,
        observedTimeline.startSec,
        decodedToleranceSec,
      );
      trackEvaluation.checks.decodedReferenceEnd = compareTimestamp(
        expectedEndSec,
        observedTimeline.endSec,
        decodedToleranceSec,
      );
      trackEvaluation.checks.discontinuities = compareGaps(
        expectedPacketGaps,
        observedTimeline.gaps,
        decodedToleranceSec,
      );
      if (primaryTrack.resampling) {
        trackEvaluation.observed.resampling = primaryTrack.resampling;
        trackEvaluation.checks.sampleRateConversion = {
          status:
            primaryTrack.resampling.status === "PASS"
              ? "PASS"
              : primaryTrack.resampling.status === "FAIL"
                ? "FAIL"
                : "ABSTAINED",
          durationErrorSec: primaryTrack.resampling.durationErrorSec ?? null,
          toleranceSec: primaryTrack.resampling.toleranceSec ?? null,
          reason: primaryTrack.resampling.error ?? null,
        };
      }
    } else if (referenceTrack.type === "video") {
      const observedTimeline = summarizeSegments(
        primaryTrack.decodedSamples?.samples ?? [],
        tickToleranceSec ?? 0,
      );
      const firstSample = observedTimeline.startSec;
      const expectedStartSec = rationalToSeconds(fixture.requestedInputOffsetsSec?.video);
      const expectedDurationSec = fixture.sourceSignalDurationSec?.video;
      const expectedEndSec =
        expectedStartSec !== null && Number.isFinite(expectedDurationSec)
          ? expectedStartSec + expectedDurationSec
          : null;
      trackEvaluation.observed.decodedTimeline = observedTimeline;
      trackEvaluation.observed.firstDecodedSampleSec = firstSample ?? null;
      trackEvaluation.checks.decodedReferenceStart = compareTimestamp(
        expectedStartSec,
        firstSample,
        tickToleranceSec,
      );
      trackEvaluation.checks.decodedReferenceEnd = compareTimestamp(
        expectedEndSec,
        observedTimeline.endSec,
        tickToleranceSec,
      );
    }

    const repeatedTrack = runs[1]?.tracks.find(
      (track) => track.kind === referenceTrack.type && track.index === 0,
    );
    trackEvaluation.checks.repeatability = repeatabilityCheck(
      primaryTrack,
      repeatedTrack,
      referenceTrack.type,
      tickToleranceSec,
    );
    fixtureResult.tracks.push(trackEvaluation);
  }

  fixtureResult.checks = {
    fixtureHash: {
      status: primaryRun.sha256 && primaryRun.sha256 === fixture.sha256 ? "PASS" : "FAIL",
      expected: fixture.sha256,
      observed: primaryRun.sha256 ?? null,
    },
  };
  const expectedOutcomeStatus =
    fixture.expectedOutcome === "ABSTAINED"
      ? observed.status === "ABSTAINED"
        ? "PASS"
        : "FAIL"
      : observed.status === "ABSTAINED"
        ? "ABSTAINED"
        : "PASS";
  fixtureResult.checks.expectedOutcome = {
    status: expectedOutcomeStatus,
    expected: fixture.expectedOutcome,
    observed: observed.status,
  };

  if (fixture.kind === "audiovisual") {
    const audio = fixtureResult.tracks.find((track) => track.kind === "audio");
    const video = fixtureResult.tracks.find((track) => track.kind === "video");
    const actualAudioStart = audio?.observed.decodedTimeline?.startSec;
    const actualVideoStart = video?.observed.firstDecodedSampleSec;
    const expectedAudioStart = rationalToSeconds(fixture.requestedInputOffsetsSec?.audio);
    const expectedVideoStart = rationalToSeconds(fixture.requestedInputOffsetsSec?.video);
    const audioSampleRateHz = primaryRun.tracks.find((track) => track.kind === "audio")
      ?.segments?.[0]?.sampleRateHz;
    const audioSampleToleranceSec =
      Number.isFinite(audioSampleRateHz) && audioSampleRateHz > 0 ? 1 / audioSampleRateHz : null;
    const videoToleranceSec = timeBaseSeconds(
      fixture.tracks.find((track) => track.type === "video")?.timeBase,
    );
    const offsetToleranceSec =
      audioSampleToleranceSec !== null && videoToleranceSec !== null
        ? audioSampleToleranceSec + videoToleranceSec
        : null;
    fixtureResult.checks.knownOffsetReproduction = compareTimestamp(
      expectedAudioStart - expectedVideoStart,
      actualAudioStart - actualVideoStart,
      offsetToleranceSec,
    );
  }

  const statuses = [
    fixtureResult.checks.expectedOutcome.status,
    ...fixtureResult.tracks.flatMap((track) =>
      Object.values(track.checks).map((check) => check.status),
    ),
    ...(fixtureResult.checks.knownOffsetReproduction
      ? [fixtureResult.checks.knownOffsetReproduction.status]
      : []),
  ];
  fixtureResult.overallStatus = statuses.includes("FAIL")
    ? "FAIL"
    : statuses.includes("ABSTAINED")
      ? "ABSTAINED"
      : "PASS";
  fixtureResult.error = primaryRun.error ?? null;
  return fixtureResult;
});

const canClaimKnownOffset = evaluatedFixtures.some(
  (fixture) =>
    fixture.kind === "audiovisual" &&
    fixture.overallStatus === "PASS" &&
    fixture.checks?.knownOffsetReproduction?.status === "PASS",
);
const result = {
  schemaVersion: "meetshield-source-clock-evaluation-v1",
  tools: manifest.tools,
  browser: browserResult.browser,
  candidate: browserResult.candidate,
  limits: browserResult.limits,
  acceptance: manifest.acceptance,
  negativeControls: browserResult.negativeControls.map((negativeCase) => ({
    ...negativeCase,
    status: negativeCase.actualOutcome === negativeCase.expectedOutcome ? "PASS" : "FAIL",
  })),
  fixtures: evaluatedFixtures,
  summary: {
    pass: evaluatedFixtures.filter((fixture) => fixture.overallStatus === "PASS").length,
    fail: evaluatedFixtures.filter((fixture) => fixture.overallStatus === "FAIL").length,
    abstained: evaluatedFixtures.filter((fixture) => fixture.overallStatus === "ABSTAINED").length,
    mappingEstablished: canClaimKnownOffset,
    repeatRuns: Math.max(0, ...browserResult.fixtures.map((fixture) => fixture.runs?.length ?? 0)),
  },
};

const text = `${JSON.stringify(result, null, 2)}\n`;
if (outputPathValue) {
  const outputPath = path.resolve(outputPathValue);
  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, text);
  console.log(`Wrote evaluation: ${outputPath}`);
  console.log(JSON.stringify(result.summary, null, 2));
} else {
  console.log(text);
}
