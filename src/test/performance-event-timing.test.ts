import { describe, expect, it } from "vitest";

import {
  buildEventTimingMeasurement,
  groupEventTimingEntries,
  type EventTimingEntrySnapshot,
  type EventTimingWindow,
} from "../../tests/e2e/performance-event-timing";

function entry(
  interactionId: number,
  overrides: Partial<EventTimingEntrySnapshot> = {},
): EventTimingEntrySnapshot {
  return {
    name: "click",
    startTime: 20,
    duration: 18,
    processingStart: 21,
    processingEnd: 24,
    interactionId,
    ...overrides,
  };
}

function window(overrides: Partial<EventTimingWindow> = {}): EventTimingWindow {
  return {
    apiSupported: true,
    observerEnabled: true,
    durationThresholdMs: 16,
    observerError: null,
    entries: [],
    ...overrides,
  };
}

describe("browser Event Timing observations", () => {
  it("groups valid event entries by positive interactionId and preserves the longest event duration", () => {
    const groups = groupEventTimingEntries([
      entry(8, { name: "pointerdown", startTime: 19, duration: 17 }),
      entry(8, { name: "click", startTime: 20, duration: 23 }),
      entry(3, { name: "keydown", startTime: 12, duration: 18 }),
    ]);

    expect(groups).toEqual([
      {
        interactionId: 3,
        eventCount: 1,
        eventNames: ["keydown"],
        startTimeMs: 12,
        maxEventDurationMs: 18,
      },
      {
        interactionId: 8,
        eventCount: 2,
        eventNames: ["click", "pointerdown"],
        startTimeMs: 19,
        maxEventDurationMs: 23,
      },
    ]);
  });

  it("keeps interactionId zero as a valid entry without attributing it to a group", () => {
    const measurement = buildEventTimingMeasurement(window({ entries: [entry(0), entry(-1)] }));

    expect(measurement.status).toBe("events-without-interaction-id");
    expect(measurement.validEntryCount).toBe(1);
    expect(measurement.invalidEntryCount).toBe(1);
    expect(measurement.interactionGroups).toEqual([]);
  });

  it("reports unsupported APIs and threshold-filtered empty observations without latency values", () => {
    const unsupported = buildEventTimingMeasurement(
      window({
        apiSupported: false,
        observerEnabled: false,
        durationThresholdMs: null,
      }),
    );
    const noEntries = buildEventTimingMeasurement(window());

    expect(unsupported.status).toBe("unsupported");
    expect(noEntries.status).toBe("no-events-at-threshold");
    expect(noEntries.validEntryCount).toBe(0);
    expect(noEntries.interactionGroups).toEqual([]);
  });

  it("reports an observer failure without converting it into an empty successful measurement", () => {
    const measurement = buildEventTimingMeasurement(
      window({
        observerEnabled: false,
        durationThresholdMs: null,
        observerError: "TypeError: unsupported durationThreshold",
      }),
    );

    expect(measurement.status).toBe("observer-unavailable");
    expect(measurement.observerError).toContain("unsupported durationThreshold");
  });

  it("reports valid events without positive interaction IDs separately", () => {
    const measurement = buildEventTimingMeasurement(window({ entries: [entry(0)] }));

    expect(measurement.status).toBe("events-without-interaction-id");
    expect(measurement.validEntryCount).toBe(1);
    expect(measurement.invalidEntryCount).toBe(0);
  });

  it("distinguishes malformed entries from a threshold window with no entries", () => {
    const measurement = buildEventTimingMeasurement(
      window({ entries: [entry(2, { processingEnd: Number.NaN })] }),
    );

    expect(measurement.status).toBe("invalid-event-entries");
    expect(measurement.validEntryCount).toBe(0);
    expect(measurement.invalidEntryCount).toBe(1);
  });
});
