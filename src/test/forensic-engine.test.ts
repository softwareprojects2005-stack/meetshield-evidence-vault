import { afterEach, describe, expect, it, vi } from "vitest";

import {
  assessForensicQuality,
  mapForensicTimeline,
  runBrowserForensicAnalysis,
} from "@/lib/forensic-engine";

type MediaMockOptions = {
  abortOnSeek?: () => void;
  durationSec?: number;
  width?: number;
  height?: number;
  failOnMetadata?: boolean;
};

function installBrowserMediaMocks(options: MediaMockOptions = {}) {
  let assignedSource = "";
  let sampledCanvas: HTMLCanvasElement | null = null;
  const fakeVideo = new EventTarget() as HTMLVideoElement;
  Object.defineProperties(fakeVideo, {
    canPlayType: { value: () => "probably" },
    duration: { get: () => options.durationSec ?? 10 },
    videoWidth: { get: () => options.width ?? 640 },
    videoHeight: { get: () => options.height ?? 360 },
    src: {
      get: () => assignedSource,
      set: (value: string) => {
        assignedSource = value;
        queueMicrotask(() =>
          fakeVideo.dispatchEvent(new Event(options.failOnMetadata ? "error" : "loadedmetadata")),
        );
      },
    },
    currentTime: {
      get: () => 0,
      set: () => {
        if (options.abortOnSeek) {
          options.abortOnSeek();
        } else {
          queueMicrotask(() => fakeVideo.dispatchEvent(new Event("seeked")));
        }
      },
    },
    pause: { value: vi.fn() },
    load: { value: vi.fn() },
    removeAttribute: {
      value: (name: string) => {
        if (name === "src") assignedSource = "";
      },
    },
  });

  const createElementDescriptor = Object.getOwnPropertyDescriptor(document, "createElement");
  const originalCreateElement = document.createElement.bind(document);
  Object.defineProperty(document, "createElement", {
    configurable: true,
    value: ((name: string, ...args: unknown[]) => {
      if (name === "video") return fakeVideo;
      const element = originalCreateElement(name, ...(args as [ElementCreationOptions?]));
      if (name === "canvas") sampledCanvas = element as HTMLCanvasElement;
      return element;
    }) as typeof document.createElement,
  });

  const context = {
    drawImage: vi.fn(),
    getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(160 * 90 * 4).fill(100) })),
  };
  const getContextDescriptor = Object.getOwnPropertyDescriptor(
    HTMLCanvasElement.prototype,
    "getContext",
  );
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
    configurable: true,
    value: () => context as unknown as CanvasRenderingContext2D,
  });

  const createObjectUrlDescriptor = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
  const revokeObjectUrlDescriptor = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
  const createObjectURL = vi.fn(() => "blob:meetshield-local-test");
  const revokeObjectURL = vi.fn();
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });

  const audioContextDescriptor = Object.getOwnPropertyDescriptor(window, "AudioContext");
  Object.defineProperty(window, "AudioContext", { configurable: true, value: undefined });
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);

  return {
    fakeVideo,
    context,
    createObjectURL,
    revokeObjectURL,
    fetchMock,
    get sampledCanvas() {
      return sampledCanvas;
    },
    restore() {
      if (createElementDescriptor)
        Object.defineProperty(document, "createElement", createElementDescriptor);
      else Reflect.deleteProperty(document, "createElement");
      if (getContextDescriptor)
        Object.defineProperty(HTMLCanvasElement.prototype, "getContext", getContextDescriptor);
      else Reflect.deleteProperty(HTMLCanvasElement.prototype, "getContext");
      if (createObjectUrlDescriptor)
        Object.defineProperty(URL, "createObjectURL", createObjectUrlDescriptor);
      else Reflect.deleteProperty(URL, "createObjectURL");
      if (revokeObjectUrlDescriptor)
        Object.defineProperty(URL, "revokeObjectURL", revokeObjectUrlDescriptor);
      else Reflect.deleteProperty(URL, "revokeObjectURL");
      if (audioContextDescriptor)
        Object.defineProperty(window, "AudioContext", audioContextDescriptor);
      else Reflect.deleteProperty(window, "AudioContext");
      vi.unstubAllGlobals();
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("browser-local forensic sampling", () => {
  it("reports unavailable face sampling separately without changing the Phase 1 report outcome", async () => {
    const mocks = installBrowserMediaMocks();
    try {
      const file = new File(
        [new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81])],
        "sample-with-face-foundation.webm",
        { type: "video/webm" },
      );
      let faceResult: import("@/lib/forensic/face-observation").FaceSamplingResult | undefined;
      const report = await runBrowserForensicAnalysis(file, undefined, undefined, (result) => {
        faceResult = result;
      });

      expect(report.interpretation.outcome).toBe("INCONCLUSIVE");
      expect(faceResult).toBeDefined();
      if (!faceResult) throw new Error("Face sampling callback was not invoked.");
      expect(faceResult.quality.status).toBe("UNAVAILABLE");
      expect(faceResult.observations).toHaveLength(14);
      expect(
        faceResult.observations.every(
          (observation) =>
            observation.status === "INVALID_TIMESTAMP" ||
            observation.status === "LANDMARKS_UNAVAILABLE",
        ),
      ).toBe(true);
      expect(mocks.fetchMock).not.toHaveBeenCalled();
    } finally {
      mocks.restore();
    }
  });

  it("releases the local video URL and canvas after successful sampling without network requests", async () => {
    const mocks = installBrowserMediaMocks();
    try {
      const file = new File(
        [new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81])],
        "sample.webm",
        { type: "video/webm" },
      );
      const report = await runBrowserForensicAnalysis(file);

      expect(report.interpretation.outcome).toBe("INCONCLUSIVE");
      expect(report.interpretation.audioVideoSynchronization.status).toBe("UNAVAILABLE");
      expect(report.interpretation.rPPG.status).toBe("UNAVAILABLE");
      expect(report.mediaSpecs.hasAudio).toBe(false);
      expect(report.timeline[0]?.frameChange).toBeNull();
      expect(mocks.createObjectURL).toHaveBeenCalledWith(file);
      expect(mocks.revokeObjectURL).toHaveBeenCalledWith("blob:meetshield-local-test");
      expect(mocks.fakeVideo.pause).toHaveBeenCalledOnce();
      expect(mocks.fakeVideo.load).toHaveBeenCalledOnce();
      expect(mocks.fakeVideo.src).toBe("");
      expect(mocks.sampledCanvas).not.toBeNull();
      expect(mocks.sampledCanvas?.width).toBe(0);
      expect(mocks.sampledCanvas?.height).toBe(0);
      expect(mocks.fetchMock).not.toHaveBeenCalled();
    } finally {
      mocks.restore();
    }
  });

  it("closes AudioContext and clears decoded samples after successful audio sampling", async () => {
    const mocks = installBrowserMediaMocks();
    const audioSamples = new Float32Array(1400).fill(0.5);
    const decodedAudio = {
      duration: 10,
      numberOfChannels: 1,
      sampleRate: 140,
      getChannelData: () => audioSamples,
    } as unknown as AudioBuffer;
    const contexts: Array<{
      state: string;
      decodeAudioData: ReturnType<typeof vi.fn>;
      close: ReturnType<typeof vi.fn>;
    }> = [];
    const encodedAudioBuffers: ArrayBuffer[] = [];
    class TestAudioContext {
      state = "running";
      decodeAudioData = vi.fn(async (buffer: ArrayBuffer) => {
        encodedAudioBuffers.push(buffer);
        return decodedAudio;
      });
      close = vi.fn(async () => {
        this.state = "closed";
      });
      constructor() {
        contexts.push(this);
      }
    }
    Object.defineProperty(window, "AudioContext", { configurable: true, value: TestAudioContext });

    try {
      const file = new File(
        [new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81])],
        "sample.webm",
        { type: "video/webm" },
      );
      const report = await runBrowserForensicAnalysis(file);

      expect(report.mediaSpecs.hasAudio).toBe(true);
      expect(report.measurements.sampledAudioDynamicRangeDb).toBe(0);
      expect(contexts).toHaveLength(1);
      expect(contexts[0]?.close).toHaveBeenCalledOnce();
      expect(contexts[0]?.state).toBe("closed");
      expect(audioSamples.every((sample) => sample === 0)).toBe(true);
      expect(Array.from(new Uint8Array(encodedAudioBuffers[0] ?? new ArrayBuffer(0)))).toEqual(
        new Array(8).fill(0),
      );
    } finally {
      mocks.restore();
    }
  });

  it("reports undecodable audio as unavailable and closes its AudioContext", async () => {
    const mocks = installBrowserMediaMocks();
    const contexts: Array<{ state: string; close: ReturnType<typeof vi.fn> }> = [];
    class TestAudioContext {
      state = "running";
      decodeAudioData = vi.fn(async () => {
        throw new Error("unsupported audio stream");
      });
      close = vi.fn(async () => {
        this.state = "closed";
      });

      constructor() {
        contexts.push(this);
      }
    }
    Object.defineProperty(window, "AudioContext", { configurable: true, value: TestAudioContext });

    try {
      const file = new File(
        [new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81])],
        "video-with-unreadable-audio.webm",
        { type: "video/webm" },
      );
      const report = await runBrowserForensicAnalysis(file);

      expect(report.mediaSpecs.hasAudio).toBe(false);
      expect(report.measurements.sampledAudioDynamicRangeDb).toBeNull();
      expect(
        report.quality.findings.find(({ code }) => code === "AUDIO_UNAVAILABLE")?.message,
      ).toContain("unsupported audio stream");
      expect(contexts[0]?.close).toHaveBeenCalledOnce();
      expect(contexts[0]?.state).toBe("closed");
    } finally {
      mocks.restore();
    }
  });

  it("closes AudioContext when cancellation interrupts audio decoding", async () => {
    const controller = new AbortController();
    const mocks = installBrowserMediaMocks();
    const contexts: Array<{ state: string; close: ReturnType<typeof vi.fn> }> = [];
    const encodedAudioBuffers: ArrayBuffer[] = [];
    class TestAudioContext {
      state = "running";
      decodeAudioData = vi.fn((buffer: ArrayBuffer) => {
        encodedAudioBuffers.push(buffer);
        controller.abort();
        return new Promise<AudioBuffer>(() => {});
      });
      close = vi.fn(async () => {
        this.state = "closed";
      });

      constructor() {
        contexts.push(this);
      }
    }
    Object.defineProperty(window, "AudioContext", { configurable: true, value: TestAudioContext });

    try {
      const file = new File(
        [new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81])],
        "sample.webm",
        { type: "video/webm" },
      );
      await expect(
        runBrowserForensicAnalysis(file, undefined, controller.signal),
      ).rejects.toMatchObject({
        name: "AbortError",
      });
      expect(contexts[0]?.close).toHaveBeenCalledOnce();
      expect(contexts[0]?.state).toBe("closed");
      expect(Array.from(new Uint8Array(encodedAudioBuffers[0] ?? new ArrayBuffer(0)))).toEqual(
        new Array(8).fill(0),
      );
      expect(mocks.revokeObjectURL).toHaveBeenCalledWith("blob:meetshield-local-test");
    } finally {
      mocks.restore();
    }
  });

  it("cancels during frame seeking and still releases the media URL and canvas", async () => {
    const controller = new AbortController();
    const mocks = installBrowserMediaMocks({ abortOnSeek: () => controller.abort() });
    try {
      const file = new File(
        [new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81])],
        "sample.webm",
        { type: "video/webm" },
      );
      await expect(
        runBrowserForensicAnalysis(file, undefined, controller.signal),
      ).rejects.toMatchObject({
        name: "AbortError",
      });

      expect(mocks.revokeObjectURL).toHaveBeenCalledWith("blob:meetshield-local-test");
      expect(mocks.fakeVideo.pause).toHaveBeenCalledOnce();
      expect(mocks.fakeVideo.src).toBe("");
      expect(mocks.sampledCanvas?.width).toBe(0);
      expect(mocks.sampledCanvas?.height).toBe(0);
    } finally {
      mocks.restore();
    }
  });

  it("rejects over-duration media before hashing or allocating a sampling canvas", async () => {
    const mocks = installBrowserMediaMocks({ durationSec: 121 });
    const digestSpy = vi.spyOn(globalThis.crypto.subtle, "digest");
    try {
      const file = new File(
        [new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81])],
        "long.webm",
        { type: "video/webm" },
      );
      await expect(runBrowserForensicAnalysis(file)).rejects.toThrow(/120-second analysis limit/);

      expect(digestSpy).not.toHaveBeenCalled();
      expect(mocks.context.drawImage).not.toHaveBeenCalled();
      expect(mocks.revokeObjectURL).toHaveBeenCalledWith("blob:meetshield-local-test");
      expect(mocks.fakeVideo.src).toBe("");
    } finally {
      mocks.restore();
      digestSpy.mockRestore();
    }
  });

  it("rejects over-resolution media before hashing or allocating a sampling canvas", async () => {
    const mocks = installBrowserMediaMocks({ width: 1921 });
    const digestSpy = vi.spyOn(globalThis.crypto.subtle, "digest");
    try {
      const file = new File(
        [new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81])],
        "wide.webm",
        { type: "video/webm" },
      );
      await expect(runBrowserForensicAnalysis(file)).rejects.toThrow(/1920x1080 analysis limit/);

      expect(digestSpy).not.toHaveBeenCalled();
      expect(mocks.context.drawImage).not.toHaveBeenCalled();
      expect(mocks.revokeObjectURL).toHaveBeenCalledWith("blob:meetshield-local-test");
      expect(mocks.fakeVideo.src).toBe("");
    } finally {
      mocks.restore();
      digestSpy.mockRestore();
    }
  });

  it("releases the media URL when the browser decoder fails", async () => {
    const mocks = installBrowserMediaMocks({ failOnMetadata: true });
    try {
      const file = new File(
        [new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81])],
        "corrupt-video.webm",
        { type: "video/webm" },
      );
      await expect(runBrowserForensicAnalysis(file)).rejects.toThrow(
        /Browser media decoder reported an error/,
      );

      expect(mocks.revokeObjectURL).toHaveBeenCalledWith("blob:meetshield-local-test");
      expect(mocks.fakeVideo.pause).toHaveBeenCalledOnce();
      expect(mocks.fakeVideo.src).toBe("");
      expect(mocks.context.drawImage).not.toHaveBeenCalled();
    } finally {
      mocks.restore();
    }
  });

  it("keeps insufficient and unavailable signals inconclusive with source-timestamped gaps", () => {
    const quality = assessForensicQuality({
      durationSec: 2,
      width: 160,
      height: 120,
      averageLuminance: 8,
      averageSampledMotion: null,
      hasAudio: false,
      audioDurationSec: null,
      clippingSampleFraction: null,
      silentWindowFraction: null,
      audioUnavailableReason: "Audio decoder unavailable.",
    });
    const timeline = mapForensicTimeline([0.357, 2.143], [0.28, 1.71], [0.5, null], [null, 0.25]);

    expect(quality.status).toBe("LIMITED");
    expect(quality.findings.map(({ code }) => code)).toEqual(
      expect.arrayContaining([
        "LOW_VIDEO_RESOLUTION",
        "SHORT_VIDEO_DURATION",
        "LOW_BRIGHTNESS",
        "AUDIO_UNAVAILABLE",
      ]),
    );
    expect(quality.audio.clippingSampleFraction).toBeNull();
    expect(quality.video.averageSampledMotion).toBeNull();
    expect(timeline.map(({ timestampSec }) => timestampSec)).toEqual([0.357, 2.143]);
    expect(timeline.map(({ audioTimestampSec }) => audioTimestampSec)).toEqual([0.28, 1.71]);
    expect(timeline[0]?.frameChange).toBeNull();
    expect(timeline[1]?.audioEnergy).toBeNull();
  });

  it("flags clipped or mostly silent audio without treating it as manipulation", () => {
    const quality = assessForensicQuality({
      durationSec: 8,
      width: 640,
      height: 360,
      averageLuminance: 120,
      averageSampledMotion: 0.05,
      hasAudio: true,
      audioDurationSec: 8,
      clippingSampleFraction: 0.02,
      silentWindowFraction: 0.9,
    });

    expect(quality.status).toBe("LIMITED");
    expect(quality.findings.map(({ code }) => code)).toEqual(
      expect.arrayContaining(["AUDIO_CLIPPING", "AUDIO_MOSTLY_SILENT"]),
    );
    expect(quality.findings.every(({ message }) => !/manipulat|authentic/i.test(message))).toBe(
      true,
    );
    expect(quality.video.averageSampledMotion).toBe(0.05);
  });
});
