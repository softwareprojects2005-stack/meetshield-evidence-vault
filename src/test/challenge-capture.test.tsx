import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

import {
  buildChallengeCaptureMetadata,
  createChallengePrompt,
  isChallengePromptActive,
  sha256Blob,
} from "@/lib/challenge-capture";
import { ChallengeCapturePanel } from "@/components/ChallengeCapturePanel";

describe("challenge capture", () => {
  const mediaDevicesDescriptor = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    if (mediaDevicesDescriptor) {
      Object.defineProperty(navigator, "mediaDevices", mediaDevicesDescriptor);
    } else {
      Reflect.deleteProperty(navigator, "mediaDevices");
    }
  });

  it("creates nonce-bound, expiring prompts and rejects replay completion", () => {
    const now = new Date("2026-12-13T12:00:00.000Z");
    const first = createChallengePrompt(now, 300);
    const duplicate = createChallengePrompt(now, 300);

    expect(first.nonce).not.toBe(duplicate.nonce);
    expect(first.id).toBe(`CH-${first.nonce.slice(0, 8).toUpperCase()}`);
    expect(isChallengePromptActive(first, new Date("2026-12-13T12:04:59.000Z"))).toBe(true);
    expect(isChallengePromptActive(first, new Date("2026-12-13T12:05:01.000Z"))).toBe(false);
    expect(isChallengePromptActive({ ...first, completed: true }, now)).toBe(false);
  });

  it("generates challenge instructions using the selected language", () => {
    const prompt = createChallengePrompt(new Date(), 300, "es");

    expect([
      "Mira a la cámara y di: «Respuesta de verificación local de MeetShield».",
      "Gira lentamente hacia la izquierda y luego hacia la derecha.",
      "Cuenta en voz alta del uno al cinco mirando a la cámara.",
    ]).toContain(prompt.instruction);
    expect(prompt.instruction).not.toMatch(/Face the camera|Turn slowly|Count aloud/);
  });

  it("uses browser cryptography for prompt selection and fails closed without it", () => {
    const getRandomValues = vi.spyOn(globalThis.crypto, "getRandomValues");
    const prompt = createChallengePrompt();

    expect(getRandomValues).toHaveBeenCalled();
    expect(prompt.instruction).toBeTruthy();

    vi.stubGlobal("crypto", {});
    expect(() => createChallengePrompt()).toThrow(
      "Secure random challenge generation is unavailable in this browser.",
    );
  });

  it("uses secure random bytes when randomUUID is unavailable", () => {
    const getRandomValues = vi.fn((array: Uint8Array | Uint32Array) => {
      array.fill(7);
      return array;
    });
    vi.stubGlobal("crypto", { getRandomValues });

    const prompt = createChallengePrompt();

    expect(prompt.nonce).toBe("07".repeat(16));
    expect(getRandomValues).toHaveBeenCalledTimes(2);
  });

  it("hashes session media and distinguishes requested from recorded duration", async () => {
    const now = new Date("2026-12-13T12:00:00.000Z");
    const prompt = createChallengePrompt(now, 300);
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: "video/webm" });
    const sha256 = await sha256Blob(blob);

    expect(sha256).toMatch(/^[a-f0-9]{64}$/);
    const metadata = buildChallengeCaptureMetadata(
      prompt,
      blob,
      sha256,
      5,
      new Date("2026-12-13T12:00:05.000Z"),
    );
    expect(metadata.schemaVersion).toBe("meetshield-challenge-v1");
    expect(metadata.challengeId).toBe(prompt.id);
    expect(metadata.nonce).toBe(prompt.nonce);
    expect(metadata.mediaBytes).toBe(3);
    expect(metadata.storage).toBe("SESSION_MEMORY_ONLY");
    expect(metadata.interpretation).toBe("NO_AUTHENTICITY_OR_IDENTITY_INFERENCE");
    expect(metadata.durationSec).toBe(10);
    expect(metadata.requestedDurationSec).toBe(10);
    expect(metadata.recordedDurationSec).toBe(5);
    expect(metadata.recordedDurationBasis).toBe("BROWSER_MONOTONIC_CAPTURE_INTERVAL");
    expect(metadata.actionVerificationStatus).toBe("NOT_PERFORMED");
    expect(() => buildChallengeCaptureMetadata(prompt, blob, sha256, -1)).toThrow(
      "Recorded challenge duration must be a finite non-negative value.",
    );
  });

  it("provides a documented cryptographic boundary", () => {
    vi.stubGlobal("crypto", {});
    expect(sha256Blob(new Blob(["x"]))).rejects.toThrow(
      "Browser cryptographic hashing is unavailable.",
    );
  });

  it("requires explicit consent before attempting unsupported media capture", () => {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: undefined,
    });
    render(<ChallengeCapturePanel language="en" />);
    expect(screen.getByText(/media is not uploaded/i)).toBeInTheDocument();
    expect(screen.getByText(/Session memory only/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Create challenge" }));
    const startCapture = screen.getByRole("button", { name: "Start local capture" });
    expect(startCapture).toBeDisabled();
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "I consent to capture audio and video in this browser session.",
      }),
    );
    expect(startCapture).toBeEnabled();
    fireEvent.click(startCapture);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Camera and microphone capture is not supported",
    );
    expect(
      screen.getByText(
        "Capture records media only; it does not verify whether the requested action or timing occurred.",
      ),
    ).toBeInTheDocument();
  });

  it("records the capture interval without claiming requested-action verification", async () => {
    const stopTrack = vi.fn();
    const stream = { getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream;
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia },
    });

    class MockMediaRecorder {
      static isTypeSupported = () => true;
      state: RecordingState = "inactive";
      mimeType = "video/webm";
      ondataavailable: ((event: BlobEvent) => void) | null = null;
      onstop: ((event: Event) => void) | null = null;
      onerror: ((event: Event) => void) | null = null;

      start() {
        this.state = "recording";
      }

      stop() {
        this.state = "inactive";
        this.ondataavailable?.({
          data: new Blob(["synthetic local response"], { type: "video/webm" }),
        } as BlobEvent);
        this.onstop?.({} as Event);
      }
    }
    vi.stubGlobal("MediaRecorder", MockMediaRecorder);

    render(<ChallengeCapturePanel language="en" />);
    fireEvent.click(screen.getByRole("button", { name: "Create challenge" }));
    const startCapture = screen.getByRole("button", { name: "Start local capture" });
    expect(startCapture).toBeDisabled();
    expect(getUserMedia).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "I consent to capture audio and video in this browser session.",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Start local capture" }));
    await screen.findByRole("button", { name: "Stop capture" });
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true, video: true });

    fireEvent.click(screen.getByRole("button", { name: "Stop capture" }));
    expect(
      await screen.findByText(/Browser capture ran for \d+\.\d{2} of the requested 10 seconds/),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      /Requested action verification: not performed\./,
    );
    expect(stopTrack).toHaveBeenCalledOnce();
  });

  it("stops a stream granted after its challenge expires", async () => {
    vi.useFakeTimers();
    const start = new Date("2026-12-13T12:00:00.000Z");
    vi.setSystemTime(start);
    let resolvePermission!: (stream: MediaStream) => void;
    const permission = new Promise<MediaStream>((resolve) => {
      resolvePermission = resolve;
    });
    const stopTrack = vi.fn();
    const stream = { getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream;
    const getUserMedia = vi.fn(() => permission);
    vi.stubGlobal("MediaRecorder", class {});
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia },
    });

    render(<ChallengeCapturePanel language="en" />);
    fireEvent.click(screen.getByRole("button", { name: "Create challenge" }));
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "I consent to capture audio and video in this browser session.",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Start local capture" }));
    expect(getUserMedia).toHaveBeenCalledOnce();

    await act(async () => {
      vi.setSystemTime(new Date(start.getTime() + 301_000));
      resolvePermission(stream);
      await permission;
    });

    expect(stopTrack).toHaveBeenCalledOnce();
    expect(screen.getByRole("alert")).toHaveTextContent("This challenge expired before capture.");
    expect(screen.queryByRole("button", { name: "Stop capture" })).not.toBeInTheDocument();
  });
});
