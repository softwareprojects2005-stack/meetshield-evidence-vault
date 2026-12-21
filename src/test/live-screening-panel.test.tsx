import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ForensicAnalyzerPanel } from "@/components/ForensicAnalyzerPanel";

class StubResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe("LiveScreeningPanel and ForensicAnalyzerPanel live integration", () => {
  const originalMediaDevices = navigator.mediaDevices;
  const originalResizeObserver = globalThis.ResizeObserver;

  beforeEach(() => {
    globalThis.ResizeObserver = StubResizeObserver as unknown as typeof ResizeObserver;
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    globalThis.ResizeObserver = originalResizeObserver;
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: originalMediaDevices,
    });
    vi.restoreAllMocks();
  });

  it("renders uploaded media by default including audio file support and toggles cleanly to Live capture", async () => {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: vi.fn(),
        getDisplayMedia: vi.fn(),
        enumerateDevices: vi.fn(async () => [
          { deviceId: "cam-1", kind: "videoinput", label: "HD Camera" },
          { deviceId: "mic-1", kind: "audioinput", label: "Desk Mic" },
        ]),
      },
    });

    const { container } = render(
      <ForensicAnalyzerPanel
        savedReport={null}
        legacyReportNeedsReview={false}
        role="ANALYST"
        language="en"
        timezone="UTC"
        onSaveReport={vi.fn(async () => {})}
      />,
    );

    const fileInput = container.querySelector('input[type="file"]');
    expect(fileInput?.getAttribute("accept")).toContain("audio/wav");
    expect(fileInput?.getAttribute("accept")).toContain(".mp3");
    expect(fileInput?.getAttribute("accept")).toContain("video/mp4");

    fireEvent.click(screen.getByRole("button", { name: "Live capture" }));

    expect(
      await screen.findByRole(
        "heading",
        { name: "Live browser media screening" },
        { timeout: 5000 },
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start live screening" })).toBeDisabled();
    expect(screen.getByText(/Visual deepfake classifier/i)).toBeInTheDocument();
    expect(screen.getAllByText("UNAVAILABLE").length).toBeGreaterThanOrEqual(2);
  });

  it("supports authorized live screen capture flow and renders finalized summary and Evidence Review", async () => {
    const track = {
      kind: "video",
      label: "Meeting Tab",
      readyState: "live",
      stop: vi.fn(),
      getSettings: () => ({ width: 800, height: 600 }),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    const fakeStream = {
      getVideoTracks: () => [track],
      getAudioTracks: () => [],
      getTracks: () => [track],
    } as unknown as MediaStream;

    const getDisplayMedia = vi.fn(async () => fakeStream);
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: vi.fn(),
        getDisplayMedia,
        enumerateDevices: vi.fn(async () => []),
      },
    });

    render(
      <ForensicAnalyzerPanel
        savedReport={null}
        legacyReportNeedsReview={false}
        role="ANALYST"
        language="en"
        timezone="UTC"
        onSaveReport={vi.fn(async () => {})}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Live capture" }));
    fireEvent.click(
      await screen.findByRole("button", { name: /Browser tab \/ screen/i }, { timeout: 5000 }),
    );

    expect(
      screen.getByText(/Native Zoom, Teams, or Meet bots are not integrated/i),
    ).toBeInTheDocument();

    const consentBox = screen.getByRole("checkbox", {
      name: /I authorize on-device browser media capture/i,
    });
    fireEvent.click(consentBox);

    const startButton = screen.getByRole("button", { name: "Start live screening" });
    expect(startButton).toBeEnabled();
    fireEvent.click(startButton);

    await waitFor(() => {
      expect(getDisplayMedia).toHaveBeenCalledTimes(1);
    });
    expect(
      await screen.findByRole("button", { name: "Stop & finalize report" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Stop & finalize report" }));

    expect(
      await screen.findByRole("heading", { name: "Exploratory measurements only" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Case analysis summary" })).toBeInTheDocument();
    expect(track.stop).toHaveBeenCalledTimes(1);
  });
});
