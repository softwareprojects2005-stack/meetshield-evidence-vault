import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ForensicAnalyzerPanel } from "@/components/ForensicAnalyzerPanel";
import { runBrowserForensicAnalysis } from "@/lib/forensic-engine";

vi.mock("@/lib/forensic-engine", () => ({
  runBrowserForensicAnalysis: vi.fn(
    (_file: File, _progress: unknown, signal: AbortSignal) =>
      new Promise((_, reject) => {
        signal.addEventListener(
          "abort",
          () => {
            const error = new Error("Media analysis was cancelled.");
            error.name = "AbortError";
            reject(error);
          },
          { once: true },
        );
      }),
  ),
}));

describe("ForensicAnalyzerPanel local media cleanup", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("revokes the local preview URL and clears the selected file on cancellation", async () => {
    const createObjectURLDescriptor = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
    const revokeObjectURLDescriptor = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
    const createObjectURL = vi.fn(() => "blob:local-preview");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});

    try {
      const onSelectedLocalFile = vi.fn();
      render(
        <ForensicAnalyzerPanel
          savedReport={null}
          legacyReportNeedsReview={false}
          role="ANALYST"
          language="en"
          timezone="UTC"
          onSaveReport={vi.fn()}
          onSelectedLocalFile={onSelectedLocalFile}
        />,
      );

      const file = new File([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])], "sample.webm", {
        type: "video/webm",
      });
      fireEvent.change(screen.getByLabelText("Analyze local media"), { target: { files: [file] } });

      expect(await screen.findByLabelText("Local media preview")).toBeInTheDocument();
      expect(createObjectURL).toHaveBeenCalledWith(file);
      expect(onSelectedLocalFile).toHaveBeenLastCalledWith(file);

      fireEvent.click(screen.getByRole("button", { name: "Cancel analysis" }));

      await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith("blob:local-preview"));
      expect(onSelectedLocalFile).toHaveBeenLastCalledWith(null);
      expect(screen.queryByLabelText("Local media preview")).not.toBeInTheDocument();
    } finally {
      if (createObjectURLDescriptor)
        Object.defineProperty(URL, "createObjectURL", createObjectURLDescriptor);
      else Reflect.deleteProperty(URL, "createObjectURL");
      if (revokeObjectURLDescriptor)
        Object.defineProperty(URL, "revokeObjectURL", revokeObjectURLDescriptor);
      else Reflect.deleteProperty(URL, "revokeObjectURL");
    }
  });

  it("aborts active processing and releases the preview when the panel unmounts", async () => {
    const createObjectURLDescriptor = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
    const revokeObjectURLDescriptor = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
    const createObjectURL = vi.fn(() => "blob:local-preview-unmount");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});

    try {
      const { unmount } = render(
        <ForensicAnalyzerPanel
          savedReport={null}
          legacyReportNeedsReview={false}
          role="ANALYST"
          language="en"
          timezone="UTC"
          onSaveReport={vi.fn()}
        />,
      );
      const file = new File([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])], "sample.webm", {
        type: "video/webm",
      });
      fireEvent.change(screen.getByLabelText("Analyze local media"), { target: { files: [file] } });

      await screen.findByLabelText("Local media preview");
      const signal = vi.mocked(runBrowserForensicAnalysis).mock.calls[0]?.[2];
      unmount();

      expect(signal?.aborted).toBe(true);
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:local-preview-unmount");
    } finally {
      if (createObjectURLDescriptor)
        Object.defineProperty(URL, "createObjectURL", createObjectURLDescriptor);
      else Reflect.deleteProperty(URL, "createObjectURL");
      if (revokeObjectURLDescriptor)
        Object.defineProperty(URL, "revokeObjectURL", revokeObjectURLDescriptor);
      else Reflect.deleteProperty(URL, "revokeObjectURL");
    }
  });
});
