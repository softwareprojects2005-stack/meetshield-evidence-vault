import { readFile } from "node:fs/promises";

import { expect, test, type Locator, type Page } from "@playwright/test";
import type { EvidenceBundle } from "../../src/lib/forensic/evidence-schema";

import { FIXTURE_CASE_ID, installSimulatedSupabase, supabaseOrigin } from "./simulated-supabase";

const viewports = [
  { width: 320, height: 740 },
  { width: 375, height: 812 },
  { width: 375, height: 800 },
  { width: 768, height: 1024 },
  { width: 768, height: 800 },
  { width: 1280, height: 800 },
] as const;
const intermediateViewports = [
  { width: 375, height: 800 },
  { width: 768, height: 800 },
] as const;

type FaceWorkerLifecycleSnapshot = {
  created: number;
  initialized: number[];
  transferRequests: Array<{
    workerId: number;
    captureSequence: number;
    transferCount: number;
    requestId: string;
  }>;
  processResponses: Array<{
    workerId: number;
    captureSequence: number;
    requestId: string;
  }>;
  heldInitializations: number[];
  heldResponses: Array<{
    workerId: number;
    captureSequence: number;
    requestId: string;
  }>;
  events: Array<{
    workerId: number;
    kind: "close-request" | "close-ack" | "terminated";
  }>;
  closeRequests: number[];
  closeAcknowledgements: number[];
  workerErrors: Array<{ workerId: number; requestId: string; message: string }>;
  workerFailures: Array<{
    workerId: number;
    eventType: "error" | "messageerror";
    message: string;
  }>;
  terminations: number[];
  postMessageFailures: Array<{ workerId: number; kind: string; message: string }>;
  staleInitializationsReleased: number[];
  staleResponsesReleased: number[];
  holdInitializationWorkerId: number | null;
  holdCaptureSequence: number | null;
};

async function installFaceWorkerLifecycleProbe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const storageKey = "meetshield-e2e-face-worker-lifecycle";
    const initialState = {
      created: 0,
      initialized: [],
      transferRequests: [],
      processResponses: [],
      heldInitializations: [],
      heldResponses: [],
      events: [],
      closeRequests: [],
      closeAcknowledgements: [],
      workerErrors: [],
      workerFailures: [],
      terminations: [],
      postMessageFailures: [],
      staleInitializationsReleased: [],
      staleResponsesReleased: [],
      holdInitializationWorkerId: null,
      holdCaptureSequence: null,
    };
    const state = JSON.parse(
      sessionStorage.getItem(storageKey) ?? JSON.stringify(initialState),
    ) as FaceWorkerLifecycleSnapshot;
    const heldMessages: Array<{
      workerId: number;
      handler: ((event: MessageEvent) => void) | null;
      event: MessageEvent;
    }> = [];
    const heldInitializationMessages: Array<{
      workerId: number;
      handler: ((event: MessageEvent) => void) | null;
      event: MessageEvent;
    }> = [];
    const publish = () => {
      if (document.documentElement) {
        document.documentElement.dataset.faceWorkerLifecycle = JSON.stringify(state);
      }
      sessionStorage.setItem(storageKey, JSON.stringify(state));
    };

    window.addEventListener("meetshield-e2e:hold-face-worker-result", (event) => {
      state.holdCaptureSequence = (
        event as CustomEvent<{ captureSequence: number }>
      ).detail.captureSequence;
      publish();
    });
    window.addEventListener("meetshield-e2e:hold-face-worker-initialization", (event) => {
      state.holdInitializationWorkerId = (
        event as CustomEvent<{ workerId: number }>
      ).detail.workerId;
      publish();
    });
    window.addEventListener("meetshield-e2e:release-face-worker-initialization", (event) => {
      const { workerId } = (event as CustomEvent<{ workerId: number }>).detail;
      const heldForWorker = heldInitializationMessages.filter(
        (message) => message.workerId === workerId,
      );
      for (const message of heldForWorker) {
        const index = heldInitializationMessages.indexOf(message);
        if (index >= 0) heldInitializationMessages.splice(index, 1);
        state.staleInitializationsReleased.push(workerId);
        publish();
        message.handler?.(message.event);
      }
    });
    window.addEventListener("meetshield-e2e:release-face-worker-result", (event) => {
      const { workerId } = (event as CustomEvent<{ workerId: number }>).detail;
      const heldForWorker = heldMessages.filter((message) => message.workerId === workerId);
      for (const message of heldForWorker) {
        const index = heldMessages.indexOf(message);
        if (index >= 0) heldMessages.splice(index, 1);
        state.staleResponsesReleased.push(workerId);
        publish();
        message.handler?.(message.event);
      }
    });

    const NativeWorker = window.Worker;
    window.Worker = new Proxy(NativeWorker, {
      construct(target, args) {
        const options = args[1] as WorkerOptions | undefined;
        if (options?.name !== "meetshield-face-landmarks") {
          return Reflect.construct(target, args);
        }

        const workerId = ++state.created;
        const nativeWorker = Reflect.construct(target, args) as Worker;
        let messageHandler: ((event: MessageEvent) => void) | null = null;
        publish();

        return new Proxy(nativeWorker, {
          get(targetWorker, property) {
            if (property === "postMessage") {
              return (message: unknown, transfer?: Transferable[]) => {
                const request = message as {
                  kind?: string;
                  captureSequence?: number;
                  requestId?: string;
                };
                if (request.kind === "process") {
                  state.transferRequests.push({
                    workerId,
                    captureSequence: request.captureSequence ?? -1,
                    transferCount: transfer?.length ?? 0,
                    requestId: request.requestId ?? "",
                  });
                } else if (request.kind === "close") {
                  state.closeRequests.push(workerId);
                  state.events.push({ workerId, kind: "close-request" });
                }
                publish();
                try {
                  return transfer
                    ? targetWorker.postMessage(message, transfer)
                    : targetWorker.postMessage(message);
                } catch (error) {
                  state.postMessageFailures.push({
                    workerId,
                    kind: request.kind ?? "unknown",
                    message: error instanceof Error ? error.message : String(error),
                  });
                  publish();
                  throw error;
                }
              };
            }
            if (property === "terminate") {
              return () => {
                targetWorker.terminate();
                state.terminations.push(workerId);
                state.events.push({ workerId, kind: "terminated" });
                publish();
              };
            }
            return Reflect.get(targetWorker, property, targetWorker);
          },
          set(targetWorker, property, value) {
            if (property === "onmessage") {
              messageHandler = value as ((event: MessageEvent) => void) | null;
              targetWorker.onmessage = (event) => {
                const response = event.data as {
                  kind?: string;
                  requestId?: string;
                  faceObservation?: { captureSequence?: number };
                };
                if (response.kind === "initialized") {
                  state.initialized.push(workerId);
                  if (state.holdInitializationWorkerId === workerId) {
                    state.holdInitializationWorkerId = null;
                    state.heldInitializations.push(workerId);
                    heldInitializationMessages.push({
                      workerId,
                      handler: messageHandler,
                      event,
                    });
                    publish();
                    return;
                  }
                }
                if (response.kind === "processed") {
                  const captureSequence = response.faceObservation?.captureSequence ?? -1;
                  const requestId = response.requestId ?? "";
                  state.processResponses.push({ workerId, captureSequence, requestId });
                  if (state.holdCaptureSequence === captureSequence) {
                    state.holdCaptureSequence = null;
                    state.heldResponses.push({ workerId, captureSequence, requestId });
                    heldMessages.push({ workerId, handler: messageHandler, event });
                    publish();
                    return;
                  }
                }
                if (response.kind === "closed") {
                  state.closeAcknowledgements.push(workerId);
                  state.events.push({ workerId, kind: "close-ack" });
                }
                if (response.kind === "error") {
                  state.workerErrors.push({
                    workerId,
                    requestId: response.requestId ?? "",
                    message: String((response as { message?: unknown }).message ?? ""),
                  });
                }
                publish();
                messageHandler?.(event);
              };
              return true;
            }
            if (property === "onerror") {
              const errorHandler = value as ((event: ErrorEvent) => void) | null;
              targetWorker.onerror = (event) => {
                state.workerFailures.push({
                  workerId,
                  eventType: "error",
                  message: event.message,
                });
                publish();
                errorHandler?.(event);
              };
              return true;
            }
            if (property === "onmessageerror") {
              const messageErrorHandler = value as ((event: MessageEvent) => void) | null;
              targetWorker.onmessageerror = (event) => {
                state.workerFailures.push({
                  workerId,
                  eventType: "messageerror",
                  message: "Worker response could not be deserialized.",
                });
                publish();
                messageErrorHandler?.(event);
              };
              return true;
            }
            return Reflect.set(targetWorker, property, value, targetWorker);
          },
        });
      },
    });
    publish();
  });
}

async function getFaceWorkerLifecycle(page: Page): Promise<FaceWorkerLifecycleSnapshot> {
  return page.evaluate(() => {
    const snapshot = document.documentElement.dataset.faceWorkerLifecycle;
    if (!snapshot) throw new Error("Face-worker lifecycle probe did not initialize.");
    return JSON.parse(snapshot) as FaceWorkerLifecycleSnapshot;
  });
}

async function armFaceWorkerResultHold(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.dispatchEvent(
      new CustomEvent("meetshield-e2e:hold-face-worker-result", {
        detail: { captureSequence: 2 },
      }),
    );
  });
}

async function armFaceWorkerInitializationHold(page: Page, workerId: number): Promise<void> {
  await page.evaluate((id) => {
    window.dispatchEvent(
      new CustomEvent("meetshield-e2e:hold-face-worker-initialization", {
        detail: { workerId: id },
      }),
    );
  }, workerId);
}

async function releaseFaceWorkerInitialization(page: Page, workerId: number): Promise<void> {
  await page.evaluate((id) => {
    window.dispatchEvent(
      new CustomEvent("meetshield-e2e:release-face-worker-initialization", {
        detail: { workerId: id },
      }),
    );
  }, workerId);
}

async function releaseFaceWorkerResult(page: Page, workerId: number): Promise<void> {
  await page.evaluate((id) => {
    window.dispatchEvent(
      new CustomEvent("meetshield-e2e:release-face-worker-result", {
        detail: { workerId: id },
      }),
    );
  }, workerId);
}

async function waitForFaceWorkerMilestone(
  page: Page,
  workerId: number,
  milestone: "initialization-held" | "result-held" | "terminated",
): Promise<void> {
  await page.waitForFunction(
    ({ id, expectedMilestone }) => {
      const snapshot = document.documentElement.dataset.faceWorkerLifecycle;
      if (!snapshot) return false;
      const state = JSON.parse(snapshot) as FaceWorkerLifecycleSnapshot;
      if (expectedMilestone === "initialization-held") {
        return state.heldInitializations.includes(id);
      }
      if (expectedMilestone === "result-held") {
        return state.heldResponses.some(
          ({ workerId: responseWorkerId, captureSequence }) =>
            responseWorkerId === id && captureSequence === 2,
        );
      }
      return state.terminations.includes(id);
    },
    { id: workerId, expectedMilestone: milestone },
    { timeout: milestone === "result-held" ? 60_000 : 5_000 },
  );
}

async function expectNoHorizontalOverflow(page: Page, width: number): Promise<void> {
  const { documentWidth, viewportWidth } = await page.evaluate(() => ({
    documentWidth: document.documentElement.scrollWidth,
    viewportWidth: document.documentElement.clientWidth,
  }));
  expect(documentWidth - viewportWidth, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(1);
}

async function expectDialogWithinViewport(dialog: Locator): Promise<void> {
  const bounds = await dialog.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
    };
  });

  expect(bounds.left).toBeGreaterThanOrEqual(-1);
  expect(bounds.top).toBeGreaterThanOrEqual(-1);
  expect(bounds.right).toBeLessThanOrEqual(bounds.viewportWidth + 1);
  expect(bounds.bottom).toBeLessThanOrEqual(bounds.viewportHeight + 1);

  const scrolling = await dialog.evaluate((element) => ({
    overflowY: getComputedStyle(element).overflowY,
    clientHeight: element.clientHeight,
    viewportHeight: window.innerHeight,
  }));
  expect(scrolling.overflowY).toBe("auto");
  expect(scrolling.clientHeight).toBeLessThanOrEqual(scrolling.viewportHeight);
}

test.describe("browser workflows with simulated Supabase responses", () => {
  test("opens the analyst workspace and preserves case search, filters, and URL pagination", async ({
    page,
  }) => {
    const backend = await openAuthenticatedPage(page, "/cases?page=2");
    await expect(page.getByRole("heading", { name: "Case files" })).toBeVisible();
    await expect(
      page.locator('a[title="MeetShield home"] img[src="/meetshield-logo.png"]'),
    ).toBeVisible();
    await expect(page.getByText("Showing 13–24 of 25")).toBeVisible();
    expect(
      backend.mockedRequests.filter(({ path }) => path === "/rest/v1/cases"),
      `case requests for ${page.url()}`,
    ).toContainEqual(expect.objectContaining({ offset: "12", limit: "12" }));
    await expect(page.getByRole("link", { name: /Synthetic investigation 13/ })).toBeVisible();

    await page.getByRole("button", { name: "Next" }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("page")).toBe("3");
    await expect(page.getByText("Showing 25–25 of 25")).toBeVisible();
    await expect(page.getByRole("link", { name: /Synthetic investigation 25/ })).toBeVisible();

    await page.getByRole("button", { name: "Closed" }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("status")).toBe("CLOSED");
    await expect(page.getByRole("button", { name: "Closed" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByRole("status")).toContainText("7 cases found");
    await expect(page.getByRole("region", { name: "Case results" }).getByRole("link")).toHaveCount(
      7,
    );

    await page.getByRole("button", { name: "All cases" }).click();
    const search = page.getByRole("searchbox", { name: "Search case titles" });
    await search.fill("Synthetic investigation 2");
    await expect
      .poll(() => new URL(page.url()).searchParams.get("q"))
      .toBe("Synthetic investigation 2");
    await expect(page.getByRole("link", { name: /Synthetic investigation 20/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Synthetic investigation 01/ })).toHaveCount(0);

    for (const viewport of intermediateViewports) {
      await page.setViewportSize(viewport);
      await page.goto("/cases?page=2", { waitUntil: "domcontentloaded" });
      await expect(page.getByText("Showing 13–24 of 25")).toBeVisible({ timeout: 30_000 });
      const brandLogo =
        viewport.width < 768
          ? page.locator('a[aria-label="MeetShield home"] img[src="/meetshield-logo.png"]')
          : page.locator('a[title="MeetShield home"] img[src="/meetshield-logo.png"]');
      await expect(brandLogo).toBeVisible();

      const responsiveSearch = page.getByRole("searchbox", { name: "Search case titles" });
      await responsiveSearch.fill("Synthetic investigation 2");
      await expect
        .poll(() => new URL(page.url()).searchParams.get("q"))
        .toBe("Synthetic investigation 2");
      await expect(page.getByRole("link", { name: /Synthetic investigation 20/ })).toBeVisible();
      await responsiveSearch.fill("");
      await expect.poll(() => new URL(page.url()).searchParams.get("q") ?? "").toBe("");

      await page.getByRole("button", { name: "Closed" }).click();
      await expect(page.getByRole("status")).toContainText("7 cases found");
      await page.getByRole("button", { name: "All cases" }).click();
      await page.getByRole("button", { name: "Next" }).click();
      await expect.poll(() => new URL(page.url()).searchParams.get("page")).toBe("2");
      await expect(page.getByText("Showing 13–24 of 25")).toBeVisible();

      const { documentWidth, viewportWidth } = await page.evaluate(() => ({
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: document.documentElement.clientWidth,
      }));
      expect(
        documentWidth - viewportWidth,
        `case inventory overflow at ${viewport.width}px`,
      ).toBeLessThanOrEqual(1);
      const navigationName = viewport.width < 768 ? "Mobile navigation" : "Main navigation";
      await expect(page.getByRole("navigation", { name: navigationName })).toBeVisible();
    }

    expect(backend.unexpectedRequests).toEqual([]);
    expect(
      backend.mockedRequests.every(({ method }) => ["GET", "HEAD", "OPTIONS"].includes(method)),
    ).toBe(true);
    expect(backend.cases).toHaveLength(25);
  });

  test("supports authenticated skip-link focus, mobile navigation, and dialog focus restoration", async ({
    page,
  }) => {
    await openAuthenticatedPage(page, "/cases");
    for (const viewport of [{ width: 320, height: 740 }, ...intermediateViewports]) {
      await page.setViewportSize(viewport);
      await page.goto("/cases", { waitUntil: "domcontentloaded" });
      await expect(page.getByText("Initializing forensic vault")).toBeHidden({ timeout: 30_000 });
      await expect(page.locator("#main-content")).toBeVisible({ timeout: 30_000 });

      const skipLink = page.getByRole("link", { name: "Skip to main content" });
      await page.keyboard.press("Tab");
      await expect(skipLink).toBeFocused();
      await page.keyboard.press("Enter");
      await expect
        .poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.id))
        .toBe("main-content");

      const navigationName = viewport.width < 768 ? "Mobile navigation" : "Main navigation";
      const navigation = page.getByRole("navigation", { name: navigationName });
      await expect(navigation.getByRole("link", { name: "Case files" })).toBeVisible();
    }

    await page.setViewportSize({ width: 320, height: 740 });

    const newCase = page.getByRole("button", { name: "New case" }).first();
    await newCase.click();
    const dialog = page.getByRole("dialog", { name: "Create a case file" });
    await expect(dialog).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Case title" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
    await expect(newCase).toBeFocused();
  });

  test("keeps authenticated case layouts usable at supported viewport widths", async ({ page }) => {
    test.setTimeout(60_000);
    await openAuthenticatedPage(page, `/cases/${FIXTURE_CASE_ID}`);
    await expect(page.getByRole("heading", { name: "Synthetic investigation 01" })).toBeVisible();

    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      await expect(page.getByRole("heading", { name: "Synthetic investigation 01" })).toBeVisible();
      const { documentWidth, viewportWidth, offenders } = await page.evaluate(() => ({
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: document.documentElement.clientWidth,
        offenders: Array.from(document.querySelectorAll<HTMLElement>("body *"))
          .filter((element) => {
            const rect = element.getBoundingClientRect();
            return rect.right > document.documentElement.clientWidth + 1 || rect.left < -1;
          })
          .slice(0, 12)
          .map((element) => ({
            tag: element.tagName,
            text: (element.textContent ?? "").trim().slice(0, 60),
            className: typeof element.className === "string" ? element.className : "",
            rect: {
              left: Math.round(element.getBoundingClientRect().left),
              right: Math.round(element.getBoundingClientRect().right),
              width: Math.round(element.getBoundingClientRect().width),
            },
          })),
      }));
      expect(
        documentWidth - viewportWidth,
        `horizontal overflow at ${viewport.width}px: ${JSON.stringify(offenders)}`,
      ).toBeLessThanOrEqual(1);

      const expectedNavigation = viewport.width < 768 ? "Mobile navigation" : "Main navigation";
      await expect(page.getByRole("navigation", { name: expectedNavigation })).toBeVisible();
    }
  });

  test("runs synthetic audio/video analysis locally and reviews filtered, paginated evidence", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(180_000);
    const externalRequests: string[] = [];
    const mutatingRequests: string[] = [];
    const localAssetResponses: { path: string; status: number }[] = [];

    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.protocol === "http:" || url.protocol === "https:") {
        const appOrigin = new URL(baseURL ?? "http://127.0.0.1:4179").origin;
        if (url.origin !== appOrigin && url.origin !== supabaseOrigin) {
          externalRequests.push(`${request.method()} ${url.origin}${url.pathname}`);
        }
      }
      if (!["GET", "HEAD", "OPTIONS"].includes(request.method())) {
        mutatingRequests.push(`${request.method()} ${url.origin}${url.pathname}`);
      }
    });
    page.on("response", (response) => {
      const url = new URL(response.url());
      if (
        url.origin === new URL(baseURL ?? "http://127.0.0.1:4179").origin &&
        (url.pathname.includes("face-landmarks.worker") ||
          url.pathname.endsWith(".wasm") ||
          url.pathname === "/models/face_landmarker.task")
      ) {
        localAssetResponses.push({ path: url.pathname, status: response.status() });
      }
    });

    const backend = await openAuthenticatedPage(page, `/cases/${FIXTURE_CASE_ID}`);
    await expect(page.getByRole("heading", { name: "Synthetic investigation 01" })).toBeVisible();
    await page.getByRole("tab", { name: /Forensic Analysis/ }).click();

    const syntheticMedia = await readFile(
      new URL("./fixtures/synthetic-tone-and-shapes.webm", import.meta.url),
    );
    await page.getByLabel("Analyze local media").setInputFiles({
      name: "synthetic-tone-and-shapes.webm",
      mimeType: "video/webm",
      buffer: syntheticMedia,
    });

    await expect(page.getByRole("heading", { name: "Exploratory measurements only" })).toBeVisible({
      timeout: 120_000,
    });
    await expect(page.getByRole("heading", { name: "Case analysis summary" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Normalized evidence timeline" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "rPPG engineering spectrum" })).toBeVisible();
    await expect(page.getByText("Audio decoded: available")).toBeVisible();
    await expect(page.getByText("Evidence contract (meetshield-evidence-v1)")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Evidence Review & Explainability" }),
    ).toBeVisible();
    await page.setViewportSize({ width: 320, height: 740 });
    const spatialAssessment = page.getByRole("region", { name: "Spatial ROI stability" });
    await expect(spatialAssessment).toContainText("Spatial quality insufficient");
    await expect(spatialAssessment).toContainText(
      "Face landmarks remain in the browser; only aggregate measurements are included.",
    );
    const signalProcessing = page.getByRole("region", { name: "rPPG signal processing" });
    await expect(signalProcessing).toContainText("INSUFFICIENT QUALITY");
    await expect(signalProcessing).toContainText(
      "No processed signal or supported spectrum is available.",
    );

    const boundary = page.getByRole("note", { name: "Human review boundary" });
    await expect(boundary).toContainText("NO_FACE does not establish manipulation.");
    await expect(boundary).toContainText("MeetShield does not verify identity");

    const branchFilter = page.getByRole("combobox", { name: "Filter evidence by branch" });
    const branchFilterControl = page.locator('[aria-label="Filter evidence by branch"]');
    await expect(branchFilter).toHaveAttribute("aria-label", "Filter evidence by branch");
    await branchFilter.focus();
    await page.keyboard.press("Space");
    await expect(branchFilterControl).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Home");
    await expect(page.getByRole("option", { name: "All branches" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(
      page.getByRole("option", { name: "Face observations (FACE_MOTION)" }),
    ).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("option", { name: "Audio frames (AUDIO_SIGNAL)" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(branchFilter).toContainText("Audio frames (AUDIO_SIGNAL)");
    await expect(branchFilter).toHaveAttribute("aria-expanded", "false");

    const selectedDetails = page.locator('article[aria-label^="Details for "]');
    await expect(selectedDetails).toContainText("AUDIO_SIGNAL");
    await expect(selectedDetails).toContainText("Origin: UNSPECIFIED");

    const evidenceCount = page
      .getByRole("status")
      .filter({ hasText: /Showing \d+–\d+ of \d+; page \d+ of \d+/ });
    await expect(evidenceCount).toBeVisible();
    const firstRecord = page
      .getByRole("list", { name: "Evidence records list" })
      .getByRole("button")
      .first();
    const recordId = (await firstRecord.innerText()).split("\n")[0];
    await firstRecord.focus();
    await page.keyboard.press("Enter");
    await expect(selectedDetails).toHaveAttribute("aria-label", `Details for ${recordId}`);

    const evidencePagination = page.getByRole("navigation", { name: "Evidence record pages" });
    const nextEvidencePage = evidencePagination.getByRole("button", { name: "Next page" });
    await nextEvidencePage.focus();
    await page.keyboard.press("Enter");
    await expect(nextEvidencePage).toBeFocused();
    await expect(evidenceCount).toContainText("page 2 of");
    const pageTwoFirstRecord = page
      .getByRole("list", { name: "Evidence records list" })
      .getByRole("button")
      .first();
    const pageTwoRecordId = (await pageTwoFirstRecord.innerText()).split("\n")[0];
    await expect(pageTwoFirstRecord).toHaveAttribute("aria-pressed", "true");
    await expect(selectedDetails).toHaveAttribute("aria-label", `Details for ${pageTwoRecordId}`);

    await branchFilter.focus();
    await page.keyboard.press("Space");
    await expect(branchFilterControl).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Home");
    await expect(page.getByRole("option", { name: "All branches" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(
      page.getByRole("option", { name: "Face observations (FACE_MOTION)" }),
    ).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("option", { name: "Audio frames (AUDIO_SIGNAL)" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("option", { name: "rPPG evidence (RPPG)" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(branchFilter).toContainText("rPPG evidence (RPPG)");
    await expect(evidenceCount).toContainText("Showing 1–10 of");
    await expect(evidenceCount).toContainText("page 1 of");
    await nextEvidencePage.click();
    await nextEvidencePage.click();
    const rppgFrameRecord = page
      .getByRole("list", { name: "Evidence records list" })
      .getByRole("button")
      .filter({ hasText: "rPPG acquisition frame" })
      .first();
    await expect(rppgFrameRecord).toBeVisible();
    await rppgFrameRecord.focus();
    await page.keyboard.press("Enter");
    await expect(rppgFrameRecord).toHaveAttribute("aria-pressed", "true");
    await expect(selectedDetails).toContainText("video-html-media-timeline");
    await expect(selectedDetails).toContainText("INSUFFICIENT_QUALITY");
    await expect(selectedDetails).toContainText("Requested timestamp");
    await expect(selectedDetails).toContainText("Actual source timestamp");
    await expect(selectedDetails).toContainText("ROI kind");
    await expect(selectedDetails).toContainText("Per-frame assessment / rejection reason");
    await expect(selectedDetails).toContainText("FRAME_OPTICAL_VALIDITY");
    await expect(selectedDetails).toContainText(
      "The attempted frame was rejected during optical acquisition",
    );

    const rppgRecordId = (await rppgFrameRecord.innerText()).split("\n")[0];
    if (!rppgRecordId) throw new Error("The selected rPPG frame has no record identity.");
    const evidenceSearch = page.getByRole("search", { name: "Search evidence records" });
    const evidenceSearchInput = evidenceSearch.getByRole("searchbox", {
      name: "Search evidence records",
    });
    const inspectorTab = page.getByRole("tab", { name: /Observation Inspector/ });
    const timelineTab = page.getByRole("tab", { name: /Chronological Timeline/ });
    await evidenceSearchInput.fill(rppgRecordId);
    await evidenceSearchInput.press("Enter");
    await expect(evidenceCount).toContainText("Showing 1–1 of 1; page 1 of 1");
    await expect(selectedDetails).toHaveAttribute("aria-label", `Details for ${rppgRecordId}`);
    await expect(
      page.getByRole("list", { name: "Evidence records list" }).getByRole("button"),
    ).toHaveCount(1);

    const locateInTimeline = page.getByRole("button", {
      name: `Locate record ${rppgRecordId} in timeline`,
    });
    await locateInTimeline.focus();
    await page.keyboard.press("Enter");
    await expect(timelineTab).toHaveAttribute("aria-selected", "true");
    const placedTimelineAction = page
      .getByRole("list", { name: "Chronological observations by source clock" })
      .getByRole("button", { name: new RegExp(`^Inspect evidence ${rppgRecordId} at `) });
    const unplacedTimelineAction = page
      .getByRole("list", { name: "Unplaced observations without actual timestamp" })
      .getByRole("button", { name: new RegExp(`^Inspect unplaced evidence ${rppgRecordId};`) });
    const selectedTimelineAction =
      (await placedTimelineAction.count()) > 0 ? placedTimelineAction : unplacedTimelineAction;
    await expect(selectedTimelineAction).toBeFocused();
    await expect(selectedTimelineAction).toHaveAttribute("aria-current", "true");
    await expect(page.getByRole("status").filter({ hasText: rppgRecordId })).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(inspectorTab).toHaveAttribute("aria-selected", "true");
    await expect(selectedDetails).toHaveAttribute("aria-label", `Details for ${rppgRecordId}`);
    await expect(evidenceSearchInput).toHaveValue(rppgRecordId);
    await expect(branchFilter).toContainText("rPPG evidence (RPPG)");

    const clearEvidenceSearch = evidenceSearch.getByRole("button", { name: "Clear search" });
    await clearEvidenceSearch.focus();
    await page.keyboard.press("Enter");
    await expect(evidenceSearchInput).toHaveValue("");
    await expect(evidenceSearchInput).toBeFocused();
    await expect(evidenceCount).toContainText("page 1 of");
    await expect(branchFilter).toContainText("rPPG evidence (RPPG)");

    await inspectorTab.focus();
    await page.keyboard.press("ArrowRight");
    await expect(timelineTab).toHaveAttribute("aria-selected", "true");
    const timelinePagination = page.getByRole("navigation", { name: "Timeline pages" });
    const previousTimelinePage = timelinePagination.getByRole("button", { name: "Previous page" });
    while (!(await previousTimelinePage.isDisabled())) {
      await previousTimelinePage.focus();
      await page.keyboard.press("Enter");
    }
    await expect(previousTimelinePage).toBeDisabled();
    const nextTimelinePage = timelinePagination.getByRole("button", { name: "Next page" });
    await nextTimelinePage.focus();
    await page.keyboard.press("Enter");
    await expect(nextTimelinePage).toBeFocused();
    await expect(timelinePagination.getByRole("status")).toContainText("page 2 of");
    const firstTimelineInspect = page
      .getByRole("list", { name: "Chronological observations by source clock" })
      .getByRole("button", { name: /^Inspect evidence / })
      .first();
    const inspectLabel = await firstTimelineInspect.getAttribute("aria-label");
    const inspectedRecordId = inspectLabel?.match(/^Inspect evidence (.+) at /)?.[1];
    if (!inspectedRecordId)
      throw new Error("The timeline inspection action has no record identity.");
    await firstTimelineInspect.focus();
    await page.keyboard.press("Enter");
    await expect(inspectorTab).toHaveAttribute("aria-selected", "true");
    await expect(selectedDetails).toHaveAttribute("aria-label", `Details for ${inspectedRecordId}`);
    await expect(inspectorTab).toBeFocused();
    await expect(branchFilter).toContainText("All branches");

    const acquisition = page.getByRole("region", { name: "rPPG acquisition" });
    const frameAudit = acquisition.locator("summary");
    const frameAuditDetails = acquisition.locator("details");
    await frameAudit.focus();
    await page.keyboard.press("Enter");
    await expect(frameAuditDetails).toHaveAttribute("open", "");
    await page.keyboard.press("Space");
    await expect(frameAuditDetails).not.toHaveAttribute("open");
    await page.keyboard.press("Space");
    await expect(frameAuditDetails).toHaveAttribute("open", "");
    const auditScrollRegion = acquisition.getByRole("region", {
      name: "Rejected frame table scroll area",
    });
    await auditScrollRegion.focus();
    const initialAuditScroll = await auditScrollRegion.evaluate((element) => element.scrollLeft);
    await page.keyboard.press("ArrowRight");
    await expect
      .poll(() => auditScrollRegion.evaluate((element) => element.scrollLeft))
      .toBeGreaterThan(initialAuditScroll);

    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      const { documentWidth, viewportWidth } = await page.evaluate(() => ({
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: document.documentElement.clientWidth,
      }));
      expect(
        documentWidth - viewportWidth,
        `analyzer overflow at ${viewport.width}px`,
      ).toBeLessThanOrEqual(1);
      await expect(
        page.getByRole("heading", { name: "Evidence Review & Explainability" }),
      ).toBeVisible();
      await expect(branchFilter).toBeVisible();
      await expect(branchFilter).toContainText("All branches");
      await expect(page.getByRole("searchbox", { name: "Search evidence records" })).toBeVisible();
      await expect(selectedDetails).toBeVisible();
      await inspectorTab.focus();
      await page.keyboard.press("ArrowRight");
      await expect(timelineTab).toHaveAttribute("aria-selected", "true");
      const viewportInspect = page
        .getByRole("list", { name: "Chronological observations by source clock" })
        .getByRole("button", { name: /^Inspect evidence / })
        .first();
      await expect(viewportInspect).toBeVisible();
      const viewportInspectLabel = await viewportInspect.getAttribute("aria-label");
      const viewportRecordId = viewportInspectLabel?.match(/^Inspect evidence (.+) at /)?.[1];
      if (!viewportRecordId)
        throw new Error("The responsive timeline action has no record identity.");
      await viewportInspect.focus();
      await page.keyboard.press("Enter");
      await expect(inspectorTab).toHaveAttribute("aria-selected", "true");
      await expect(selectedDetails).toHaveAttribute(
        "aria-label",
        `Details for ${viewportRecordId}`,
      );
      await expect(inspectorTab).toBeFocused();
      await expect(branchFilter).toContainText("All branches");
    }

    await page.getByRole("tab", { name: /Rule Traces/ }).click();
    await expect(page.getByText(/ABSTAINED|INCONCLUSIVE/).first()).toBeVisible();
    await page.getByRole("button", { name: "Release preview file" }).click();
    await expect(page.getByLabel("Local media preview")).not.toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Exploratory measurements only" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Evidence Review & Explainability" }),
    ).toBeVisible();

    const [metadataDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export metadata JSON" }).click(),
    ]);
    const metadataPath = await metadataDownload.path();
    if (!metadataPath) throw new Error("The metadata JSON download did not produce a file.");
    const metadataJson = await readFile(metadataPath, "utf8");
    const metadataBundle = JSON.parse(metadataJson) as EvidenceBundle;
    const frameEvidence = metadataBundle.evidence.filter(
      (record) => record.category === "rppg_acquisition_observation",
    );
    expect(frameEvidence.length).toBeGreaterThan(0);
    expect(
      frameEvidence.some(
        (record) =>
          record.status === "INSUFFICIENT_QUALITY" &&
          record.measurement.value === null &&
          record.quality.conditions.some((condition) => condition.status === "FAIL"),
      ),
    ).toBe(true);
    expect(
      frameEvidence.some(
        (record) => record.sourceInterval?.timeBase.clockId === "video-html-media-timeline",
      ),
    ).toBe(true);
    expect(JSON.stringify(frameEvidence)).not.toMatch(
      /"(redMean|greenMean|blueMean|usablePixelFraction|luminanceMean|saturationMean|clippedPixelFraction|xmin|ymin|xmax|ymax|faces|landmarks)"/,
    );

    const exportButton = page.getByRole("button", { name: "Export Case Summary" });
    await exportButton.click();
    const pdfDialog = page.getByRole("dialog", { name: "Case Summary PDF Preview" });
    await expect(pdfDialog).toContainText("Browser-session only (not persisted)");
    await page.keyboard.press("Escape");
    await expect(pdfDialog).not.toBeVisible();

    await page.goto("/cases/00000000-0000-4000-8000-000000000102", {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByText("Initializing forensic vault")).toBeHidden({ timeout: 30_000 });
    await expect(page.getByRole("heading", { name: "Synthetic investigation 02" })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByText("No signal sample recorded yet")).toBeVisible();

    expect(
      localAssetResponses.some(
        ({ path, status }) => path.includes("face-landmarks.worker") && status === 200,
      ),
    ).toBe(true);
    expect(
      localAssetResponses.some(({ path, status }) => path.endsWith(".wasm") && status === 200),
    ).toBe(true);
    expect(
      localAssetResponses.some(
        ({ path, status }) => path === "/models/face_landmarker.task" && status === 200,
      ),
    ).toBe(true);
    expect(externalRequests).toEqual([]);
    expect(mutatingRequests).toEqual([]);
    expect(backend.unexpectedRequests).toEqual([]);
  });

  test("cancels real face-worker results, shuts down, and recovers after restart and navigation", async ({
    page,
    baseURL,
  }, testInfo) => {
    test.setTimeout(240_000);
    await installFaceWorkerLifecycleProbe(page);

    const consoleMessages: string[] = [];
    const externalRequests: string[] = [];
    const mutatingRequests: string[] = [];
    const localAssetResponses: { path: string; status: number }[] = [];
    page.on("console", (message) => consoleMessages.push(`${message.type()}: ${message.text()}`));
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.protocol === "http:" || url.protocol === "https:") {
        const appOrigin = new URL(baseURL ?? "http://127.0.0.1:4179").origin;
        if (url.origin !== appOrigin && url.origin !== supabaseOrigin) {
          externalRequests.push(`${request.method()} ${url.origin}${url.pathname}`);
        }
      }
      if (!["GET", "HEAD", "OPTIONS"].includes(request.method())) {
        mutatingRequests.push(`${request.method()} ${url.origin}${url.pathname}`);
      }
    });
    page.on("response", (response) => {
      const url = new URL(response.url());
      if (
        url.origin === new URL(baseURL ?? "http://127.0.0.1:4179").origin &&
        (url.pathname.includes("face-landmarks.worker") ||
          url.pathname.endsWith(".wasm") ||
          url.pathname === "/models/face_landmarker.task")
      ) {
        localAssetResponses.push({ path: url.pathname, status: response.status() });
      }
    });

    try {
      const backend = await openAuthenticatedPage(page, `/cases/${FIXTURE_CASE_ID}`);
      await page.setViewportSize({ width: 320, height: 740 });
      await expect(page.getByRole("heading", { name: "Synthetic investigation 01" })).toBeVisible();
      await page.getByRole("tab", { name: /Forensic Analysis/ }).click();

      const syntheticMedia = await readFile(
        new URL("./fixtures/synthetic-tone-and-shapes.webm", import.meta.url),
      );
      const uploadMedia = async () =>
        page.getByLabel("Analyze local media").setInputFiles({
          name: "synthetic-tone-and-shapes.webm",
          mimeType: "video/webm",
          buffer: syntheticMedia,
        });
      const startUntilWorkerResultIsPending = async (workerId: number) => {
        await armFaceWorkerResultHold(page);
        await uploadMedia();
        await waitForFaceWorkerMilestone(page, workerId, "result-held");
        await expect(page.getByRole("button", { name: "Cancel analysis" })).toBeVisible();

        const lifecycle = await getFaceWorkerLifecycle(page);
        expect(
          lifecycle.processResponses
            .filter(({ workerId: responseWorkerId }) => responseWorkerId === workerId)
            .map(({ captureSequence }) => captureSequence),
        ).toContain(0);
        expect(
          lifecycle.processResponses
            .filter(({ workerId: responseWorkerId }) => responseWorkerId === workerId)
            .map(({ captureSequence }) => captureSequence),
        ).toContain(1);
        expect(lifecycle.transferRequests).toContainEqual(
          expect.objectContaining({
            workerId,
            captureSequence: 2,
            transferCount: 1,
          }),
        );
        expect(lifecycle.heldResponses).toContainEqual(
          expect.objectContaining({ workerId, captureSequence: 2 }),
        );
        expect(lifecycle.initialized).toContain(workerId);
      };
      const expectCancelledUiReady = async () => {
        await expect(page.getByRole("button", { name: "Cancel analysis" })).not.toBeVisible();
        await expect(page.getByLabel("Analyze local media")).toBeEnabled();
        await expect(
          page.getByRole("heading", { name: "Exploratory measurements only" }),
        ).toHaveCount(0);
        await expectNoHorizontalOverflow(page, 320);
      };
      const cancelAndWaitForWorkerShutdown = async (workerId: number) => {
        await page.getByRole("button", { name: "Cancel analysis" }).click();
        await expectCancelledUiReady();
        await waitForFaceWorkerMilestone(page, workerId, "terminated");
        const lifecycle = await getFaceWorkerLifecycle(page);
        expect(lifecycle.closeRequests.filter((id) => id === workerId)).toHaveLength(1);
        expect(lifecycle.closeAcknowledgements.filter((id) => id === workerId)).toHaveLength(1);
        expect(lifecycle.terminations.filter((id) => id === workerId)).toHaveLength(1);
        expect(lifecycle.workerErrors.filter(({ workerId: id }) => id === workerId)).toEqual([]);
        expect(lifecycle.workerFailures.filter(({ workerId: id }) => id === workerId)).toEqual([]);
        expect(lifecycle.postMessageFailures.filter(({ workerId: id }) => id === workerId)).toEqual(
          [],
        );
        expect(
          lifecycle.events.filter(({ workerId: id }) => id === workerId).map(({ kind }) => kind),
        ).toEqual(["close-request", "close-ack", "terminated"]);
      };

      await startUntilWorkerResultIsPending(1);
      await cancelAndWaitForWorkerShutdown(1);

      await startUntilWorkerResultIsPending(2);
      await releaseFaceWorkerResult(page, 1);
      await expect(page.getByRole("button", { name: "Cancel analysis" })).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Exploratory measurements only" }),
      ).toHaveCount(0);
      let lifecycle = await getFaceWorkerLifecycle(page);
      expect(lifecycle.staleResponsesReleased).toContain(1);
      expect(lifecycle.terminations).not.toContain(2);
      await cancelAndWaitForWorkerShutdown(2);
      await releaseFaceWorkerResult(page, 2);

      await startUntilWorkerResultIsPending(3);
      await page.setViewportSize({ width: 1280, height: 800 });
      await page
        .getByRole("navigation", { name: "Main navigation" })
        .getByRole("link", { name: "Case files" })
        .click();
      await expect.poll(() => new URL(page.url()).pathname).toBe("/cases");
      await expect(page.getByRole("heading", { name: "Case files" })).toBeVisible({
        timeout: 30_000,
      });
      await waitForFaceWorkerMilestone(page, 3, "terminated");
      await releaseFaceWorkerResult(page, 3);

      await page.getByRole("link", { name: /Synthetic investigation 01/ }).click();
      await expect(page.getByRole("heading", { name: "Synthetic investigation 01" })).toBeVisible();
      await page.getByRole("tab", { name: /Forensic Analysis/ }).click();
      await page.setViewportSize({ width: 320, height: 740 });
      await uploadMedia();

      await expect(
        page.getByRole("heading", { name: "Exploratory measurements only" }),
      ).toBeVisible({ timeout: 120_000 });
      await expect(page.getByText("Audio decoded: available")).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Evidence Review & Explainability" }),
      ).toBeVisible();
      const spatialAssessment = page.getByRole("region", { name: "Spatial ROI stability" });
      await expect(spatialAssessment).toContainText("Spatial quality insufficient");
      const signalProcessing = page.getByRole("region", { name: "rPPG signal processing" });
      await expect(signalProcessing).toContainText("INSUFFICIENT QUALITY");
      await expect(signalProcessing).toContainText(
        "No processed signal or supported spectrum is available.",
      );
      await page.getByRole("tab", { name: /Rule Traces/ }).click();
      await expect(page.getByText(/ABSTAINED|INCONCLUSIVE/).first()).toBeVisible();
      await expectNoHorizontalOverflow(page, 320);

      await waitForFaceWorkerMilestone(page, 4, "terminated");
      lifecycle = await getFaceWorkerLifecycle(page);
      expect(lifecycle.created).toBe(4);
      expect(lifecycle.initialized).toEqual([1, 2, 3, 4]);
      for (const workerId of [1, 2, 3, 4]) {
        expect(lifecycle.closeRequests.filter((id) => id === workerId)).toHaveLength(1);
        expect(lifecycle.closeAcknowledgements.filter((id) => id === workerId)).toHaveLength(1);
        expect(lifecycle.terminations.filter((id) => id === workerId)).toHaveLength(1);
        expect(lifecycle.workerErrors.filter(({ workerId: id }) => id === workerId)).toEqual([]);
        expect(lifecycle.workerFailures.filter(({ workerId: id }) => id === workerId)).toEqual([]);
        expect(lifecycle.postMessageFailures.filter(({ workerId: id }) => id === workerId)).toEqual(
          [],
        );
        expect(
          lifecycle.events.filter(({ workerId: id }) => id === workerId).map(({ kind }) => kind),
        ).toEqual(["close-request", "close-ack", "terminated"]);
      }
      expect(
        lifecycle.closeAcknowledgements.every((id) => lifecycle.terminations.includes(id)),
      ).toBe(true);
      expect(lifecycle.staleResponsesReleased).toEqual([1, 2, 3]);
      expect(
        lifecycle.processResponses.filter(({ workerId }) => workerId === 4).length,
      ).toBeGreaterThan(2);

      expect(
        localAssetResponses.some(
          ({ path, status }) => path.includes("face-landmarks.worker") && status === 200,
        ),
      ).toBe(true);
      expect(
        localAssetResponses.some(({ path, status }) => path.endsWith(".wasm") && status === 200),
      ).toBe(true);
      expect(
        localAssetResponses.some(
          ({ path, status }) => path === "/models/face_landmarker.task" && status === 200,
        ),
      ).toBe(true);
      expect(externalRequests).toEqual([]);
      expect(mutatingRequests).toEqual([]);
      expect(backend.unexpectedRequests).toEqual([]);
    } catch (error) {
      const lifecycle = await getFaceWorkerLifecycle(page).catch(() => null);
      await testInfo.attach("face-worker-cancellation-diagnostics.json", {
        body: Buffer.from(JSON.stringify({ lifecycle, consoleMessages }, null, 2)),
        contentType: "application/json",
      });
      throw error;
    }
  });

  test("keeps a late face-worker initialization from reviving a cancelled run", async ({
    page,
    baseURL,
  }, testInfo) => {
    test.setTimeout(240_000);
    await installFaceWorkerLifecycleProbe(page);

    const consoleMessages: string[] = [];
    const externalRequests: string[] = [];
    const mutatingRequests: string[] = [];
    const localAssetResponses: { path: string; status: number }[] = [];
    page.on("console", (message) => consoleMessages.push(`${message.type()}: ${message.text()}`));
    page.on("request", (request) => {
      const url = new URL(request.url());
      const appOrigin = new URL(baseURL ?? "http://127.0.0.1:4179").origin;
      if (
        (url.protocol === "http:" || url.protocol === "https:") &&
        url.origin !== appOrigin &&
        url.origin !== supabaseOrigin
      ) {
        externalRequests.push(`${request.method()} ${url.origin}${url.pathname}`);
      }
      if (!["GET", "HEAD", "OPTIONS"].includes(request.method())) {
        mutatingRequests.push(`${request.method()} ${url.origin}${url.pathname}`);
      }
    });
    page.on("response", (response) => {
      const url = new URL(response.url());
      if (
        url.origin === new URL(baseURL ?? "http://127.0.0.1:4179").origin &&
        (url.pathname.includes("face-landmarks.worker") ||
          url.pathname.endsWith(".wasm") ||
          url.pathname === "/models/face_landmarker.task")
      ) {
        localAssetResponses.push({ path: url.pathname, status: response.status() });
      }
    });

    try {
      const backend = await openAuthenticatedPage(page, `/cases/${FIXTURE_CASE_ID}`);
      await page.setViewportSize({ width: 320, height: 740 });
      await page.getByRole("tab", { name: /Forensic Analysis/ }).click();
      const syntheticMedia = await readFile(
        new URL("./fixtures/synthetic-tone-and-shapes.webm", import.meta.url),
      );
      const uploadMedia = async () =>
        page.getByLabel("Analyze local media").setInputFiles({
          name: "synthetic-tone-and-shapes.webm",
          mimeType: "video/webm",
          buffer: syntheticMedia,
        });

      await armFaceWorkerInitializationHold(page, 1);
      await uploadMedia();
      await waitForFaceWorkerMilestone(page, 1, "initialization-held");
      await expect(page.getByRole("button", { name: "Cancel analysis" })).toBeVisible();
      let lifecycle = await getFaceWorkerLifecycle(page);
      expect(lifecycle.initialized).toContain(1);
      expect(lifecycle.heldInitializations).toEqual([1]);
      expect(lifecycle.transferRequests.filter(({ workerId }) => workerId === 1)).toHaveLength(0);

      await page.getByRole("button", { name: "Cancel analysis" }).click();
      await expect(page.getByRole("button", { name: "Cancel analysis" })).not.toBeVisible();
      await expect(page.getByLabel("Analyze local media")).toBeEnabled();
      await waitForFaceWorkerMilestone(page, 1, "terminated");
      lifecycle = await getFaceWorkerLifecycle(page);
      expect(
        lifecycle.events.filter(({ workerId }) => workerId === 1).map(({ kind }) => kind),
      ).toEqual(["close-request", "close-ack", "terminated"]);
      expect(lifecycle.closeAcknowledgements.filter((id) => id === 1)).toHaveLength(1);

      await releaseFaceWorkerInitialization(page, 1);
      await expect(
        page.getByRole("heading", { name: "Exploratory measurements only" }),
      ).toHaveCount(0);
      await expect(page.getByLabel("Analyze local media")).toBeEnabled();
      await expectNoHorizontalOverflow(page, 320);
      lifecycle = await getFaceWorkerLifecycle(page);
      expect(lifecycle.staleInitializationsReleased).toEqual([1]);
      expect(lifecycle.terminations).toContain(1);

      await uploadMedia();
      await expect(page.getByRole("button", { name: "Cancel analysis" })).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Exploratory measurements only" }),
      ).toBeVisible({ timeout: 120_000 });
      await expect(
        page.getByRole("heading", { name: "Evidence Review & Explainability" }),
      ).toBeVisible();
      const signalProcessing = page.getByRole("region", { name: "rPPG signal processing" });
      await expect(signalProcessing).toContainText("INSUFFICIENT QUALITY");
      await expect(signalProcessing).toContainText(
        "No processed signal or supported spectrum is available.",
      );
      await expectNoHorizontalOverflow(page, 320);
      await waitForFaceWorkerMilestone(page, 2, "terminated");

      lifecycle = await getFaceWorkerLifecycle(page);
      expect(lifecycle.created).toBe(2);
      expect(lifecycle.initialized).toEqual([1, 2]);
      expect(lifecycle.staleInitializationsReleased).toEqual([1]);
      expect(
        lifecycle.processResponses.filter(({ workerId }) => workerId === 2).length,
      ).toBeGreaterThan(2);
      for (const workerId of [1, 2]) {
        expect(
          lifecycle.events.filter(({ workerId: id }) => id === workerId).map(({ kind }) => kind),
        ).toEqual(["close-request", "close-ack", "terminated"]);
      }
      expect(
        localAssetResponses.some(
          ({ path, status }) => path.includes("face-landmarks.worker") && status === 200,
        ),
      ).toBe(true);
      expect(
        localAssetResponses.some(({ path, status }) => path.endsWith(".wasm") && status === 200),
      ).toBe(true);
      expect(
        localAssetResponses.some(
          ({ path, status }) => path === "/models/face_landmarker.task" && status === 200,
        ),
      ).toBe(true);
      expect(externalRequests).toEqual([]);
      expect(mutatingRequests).toEqual([]);
      expect(backend.unexpectedRequests).toEqual([]);
    } catch (error) {
      const lifecycle = await getFaceWorkerLifecycle(page).catch(() => null);
      await testInfo.attach("face-worker-initialization-cancellation-diagnostics.json", {
        body: Buffer.from(
          JSON.stringify({ lifecycle, consoleMessages, localAssetResponses }, null, 2),
        ),
        contentType: "application/json",
      });
      throw error;
    }
  });

  test("cancels actual model loading and completes a fresh analysis", async ({
    page,
    context,
    baseURL,
  }, testInfo) => {
    test.setTimeout(240_000);
    await installFaceWorkerLifecycleProbe(page);

    const consoleMessages: string[] = [];
    const externalRequests: string[] = [];
    const mutatingRequests: string[] = [];
    const localAssetResponses: { path: string; status: number }[] = [];
    let holdModelRequest = true;
    let signalModelRequest = () => {};
    let releaseModelResponse = () => {};
    const modelRequestHeld = new Promise<void>((resolve) => {
      signalModelRequest = resolve;
    });
    const modelResponseGate = new Promise<void>((resolve) => {
      releaseModelResponse = resolve;
    });
    await context.route("**/models/face_landmarker.task", async (route) => {
      if (holdModelRequest) {
        holdModelRequest = false;
        signalModelRequest();
        await modelResponseGate;
      }
      await route.continue().catch(() => {
        // Cancelled/aborted requests cannot be continued after worker termination.
      });
    });
    page.on("console", (message) => consoleMessages.push(`${message.type()}: ${message.text()}`));
    page.on("request", (request) => {
      const url = new URL(request.url());
      const appOrigin = new URL(baseURL ?? "http://127.0.0.1:4179").origin;
      if (
        (url.protocol === "http:" || url.protocol === "https:") &&
        url.origin !== appOrigin &&
        url.origin !== supabaseOrigin
      ) {
        externalRequests.push(`${request.method()} ${url.origin}${url.pathname}`);
      }
      if (!["GET", "HEAD", "OPTIONS"].includes(request.method())) {
        mutatingRequests.push(`${request.method()} ${url.origin}${url.pathname}`);
      }
    });
    page.on("response", (response) => {
      const url = new URL(response.url());
      if (
        url.origin === new URL(baseURL ?? "http://127.0.0.1:4179").origin &&
        (url.pathname.includes("face-landmarks.worker") ||
          url.pathname.endsWith(".wasm") ||
          url.pathname === "/models/face_landmarker.task")
      ) {
        localAssetResponses.push({ path: url.pathname, status: response.status() });
      }
    });

    try {
      const backend = await openAuthenticatedPage(page, `/cases/${FIXTURE_CASE_ID}`);
      await page.setViewportSize({ width: 320, height: 740 });
      await page.getByRole("tab", { name: /Forensic Analysis/ }).click();
      const syntheticMedia = await readFile(
        new URL("./fixtures/synthetic-tone-and-shapes.webm", import.meta.url),
      );
      const uploadMedia = async () =>
        page.getByLabel("Analyze local media").setInputFiles({
          name: "synthetic-tone-and-shapes.webm",
          mimeType: "video/webm",
          buffer: syntheticMedia,
        });

      await uploadMedia();
      await modelRequestHeld;
      await expect(page.getByRole("button", { name: "Cancel analysis" })).toBeVisible();
      let lifecycle = await getFaceWorkerLifecycle(page);
      expect(lifecycle.created).toBe(1);
      expect(lifecycle.initialized).toEqual([]);
      expect(
        localAssetResponses.some(({ path, status }) => path.endsWith(".wasm") && status === 200),
      ).toBe(true);

      await page.getByRole("button", { name: "Cancel analysis" }).click();
      await waitForFaceWorkerMilestone(page, 1, "terminated");
      releaseModelResponse();
      await expect(page.getByRole("button", { name: "Cancel analysis" })).not.toBeVisible();
      await expect(page.getByLabel("Analyze local media")).toBeEnabled();
      expect(localAssetResponses.some(({ path }) => path === "/models/face_landmarker.task")).toBe(
        false,
      );
      await expect(
        page.getByRole("heading", { name: "Exploratory measurements only" }),
      ).toHaveCount(0);
      await expectNoHorizontalOverflow(page, 320);
      lifecycle = await getFaceWorkerLifecycle(page);
      expect(lifecycle.initialized).not.toContain(1);
      expect(
        lifecycle.events.filter(({ workerId }) => workerId === 1).map(({ kind }) => kind),
      ).toEqual(["close-request", "close-ack", "terminated"]);

      await uploadMedia();
      await expect(page.getByRole("button", { name: "Cancel analysis" })).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Exploratory measurements only" }),
      ).toBeVisible({ timeout: 120_000 });
      await expect(
        page.getByRole("heading", { name: "Evidence Review & Explainability" }),
      ).toBeVisible();
      await expectNoHorizontalOverflow(page, 320);
      await waitForFaceWorkerMilestone(page, 2, "terminated");

      lifecycle = await getFaceWorkerLifecycle(page);
      expect(lifecycle.created).toBe(2);
      expect(lifecycle.initialized).toEqual([2]);
      expect(
        lifecycle.processResponses.filter(({ workerId }) => workerId === 2).length,
      ).toBeGreaterThan(2);
      for (const workerId of [1, 2]) {
        expect(
          lifecycle.events.filter(({ workerId: id }) => id === workerId).map(({ kind }) => kind),
        ).toEqual(["close-request", "close-ack", "terminated"]);
      }
      expect(
        localAssetResponses.some(
          ({ path, status }) => path.includes("face-landmarks.worker") && status === 200,
        ),
      ).toBe(true);
      expect(
        localAssetResponses.some(({ path, status }) => path.endsWith(".wasm") && status === 200),
      ).toBe(true);
      expect(
        localAssetResponses.some(
          ({ path, status }) => path === "/models/face_landmarker.task" && status === 200,
        ),
      ).toBe(true);
      expect(externalRequests).toEqual([]);
      expect(mutatingRequests).toEqual([]);
      expect(backend.unexpectedRequests).toEqual([]);
    } catch (error) {
      const lifecycle = await getFaceWorkerLifecycle(page).catch(() => null);
      await testInfo.attach("face-worker-model-load-cancellation-diagnostics.json", {
        body: Buffer.from(
          JSON.stringify({ lifecycle, consoleMessages, localAssetResponses }, null, 2),
        ),
        contentType: "application/json",
      });
      throw error;
    } finally {
      releaseModelResponse();
    }
  });

  test("terminates a non-settling model initialization and recovers with a fresh worker", async ({
    page,
    context,
    baseURL,
  }, testInfo) => {
    test.setTimeout(240_000);
    await installFaceWorkerLifecycleProbe(page);

    const consoleMessages: string[] = [];
    const externalRequests: string[] = [];
    const mutatingRequests: string[] = [];
    const localAssetResponses: { path: string; status: number }[] = [];
    let holdModelRequest = true;
    let signalModelRequest = () => {};
    let signalModelRouteContinued = () => {};
    let releaseModelResponse = () => {};
    const modelRequestHeld = new Promise<void>((resolve) => {
      signalModelRequest = resolve;
    });
    const modelRouteContinued = new Promise<void>((resolve) => {
      signalModelRouteContinued = resolve;
    });
    const modelResponseGate = new Promise<void>((resolve) => {
      releaseModelResponse = resolve;
    });
    await context.route("**/models/face_landmarker.task", async (route) => {
      if (holdModelRequest) {
        holdModelRequest = false;
        signalModelRequest();
        await modelResponseGate;
        try {
          await route.continue();
        } finally {
          signalModelRouteContinued();
        }
        return;
      }
      await route.continue();
    });
    page.on("console", (message) => consoleMessages.push(`${message.type()}: ${message.text()}`));
    page.on("request", (request) => {
      const url = new URL(request.url());
      const appOrigin = new URL(baseURL ?? "http://127.0.0.1:4179").origin;
      if (
        (url.protocol === "http:" || url.protocol === "https:") &&
        url.origin !== appOrigin &&
        url.origin !== supabaseOrigin
      ) {
        externalRequests.push(`${request.method()} ${url.origin}${url.pathname}`);
      }
      if (!["GET", "HEAD", "OPTIONS"].includes(request.method())) {
        mutatingRequests.push(`${request.method()} ${url.origin}${url.pathname}`);
      }
    });
    page.on("response", (response) => {
      const url = new URL(response.url());
      if (
        url.origin === new URL(baseURL ?? "http://127.0.0.1:4179").origin &&
        (url.pathname.includes("face-landmarks.worker") ||
          url.pathname.endsWith(".wasm") ||
          url.pathname === "/models/face_landmarker.task")
      ) {
        localAssetResponses.push({ path: url.pathname, status: response.status() });
      }
    });

    try {
      const backend = await openAuthenticatedPage(page, `/cases/${FIXTURE_CASE_ID}`);
      await page.setViewportSize({ width: 320, height: 740 });
      await page.getByRole("tab", { name: /Forensic Analysis/ }).click();
      const syntheticMedia = await readFile(
        new URL("./fixtures/synthetic-tone-and-shapes.webm", import.meta.url),
      );
      const uploadMedia = async () =>
        page.getByLabel("Analyze local media").setInputFiles({
          name: "synthetic-tone-and-shapes.webm",
          mimeType: "video/webm",
          buffer: syntheticMedia,
        });

      await uploadMedia();
      await modelRequestHeld;
      await expect(page.getByRole("button", { name: "Cancel analysis" })).toBeVisible();
      let lifecycle = await getFaceWorkerLifecycle(page);
      expect(lifecycle.created).toBe(1);
      expect(lifecycle.initialized).not.toContain(1);

      await page.getByRole("button", { name: "Cancel analysis" }).click();
      await expect(page.getByRole("button", { name: "Cancel analysis" })).not.toBeVisible();
      await expect(page.getByLabel("Analyze local media")).toBeEnabled();
      await expect(
        page.getByRole("heading", { name: "Exploratory measurements only" }),
      ).toHaveCount(0);
      await waitForFaceWorkerMilestone(page, 1, "terminated");
      lifecycle = await getFaceWorkerLifecycle(page);
      expect(
        lifecycle.events.filter(({ workerId }) => workerId === 1).map(({ kind }) => kind),
      ).toEqual(["close-request", "close-ack", "terminated"]);
      expect(lifecycle.closeAcknowledgements).toContain(1);

      releaseModelResponse();
      await modelRouteContinued;
      lifecycle = await getFaceWorkerLifecycle(page);
      expect(lifecycle.initialized).not.toContain(1);
      expect(lifecycle.workerErrors.filter(({ workerId }) => workerId === 1)).toHaveLength(0);

      await uploadMedia();
      await expect(page.getByRole("button", { name: "Cancel analysis" })).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Exploratory measurements only" }),
      ).toBeVisible({ timeout: 120_000 });
      await expect(
        page.getByRole("heading", { name: "Evidence Review & Explainability" }),
      ).toBeVisible();
      const acquisition = page.getByRole("region", { name: "rPPG acquisition" });
      const frameAudit = acquisition.getByText(/Acquisition frame audit:/);
      await expect(frameAudit).toBeVisible();
      await frameAudit.click();
      const auditTable = page.getByRole("table", { name: "Rejected frame observations" });
      await expect(auditTable).toBeVisible();
      await expect(auditTable).toContainText("No face was detected in the frame.");
      await expectNoHorizontalOverflow(page, 320);
      await waitForFaceWorkerMilestone(page, 2, "terminated");

      lifecycle = await getFaceWorkerLifecycle(page);
      expect(lifecycle.created).toBe(2);
      expect(lifecycle.initialized).toEqual([2]);
      expect(
        lifecycle.processResponses.filter(({ workerId }) => workerId === 2).length,
      ).toBeGreaterThan(2);
      expect(
        lifecycle.events.filter(({ workerId }) => workerId === 2).map(({ kind }) => kind),
      ).toEqual(["close-request", "close-ack", "terminated"]);
      expect(externalRequests).toEqual([]);
      expect(mutatingRequests).toEqual([]);
      expect(backend.unexpectedRequests).toEqual([]);
      expect(
        localAssetResponses.some(
          ({ path, status }) => path.includes("face-landmarks.worker") && status === 200,
        ),
      ).toBe(true);
      expect(
        localAssetResponses.some(({ path, status }) => path.endsWith(".wasm") && status === 200),
      ).toBe(true);
      expect(
        localAssetResponses.some(
          ({ path, status }) => path === "/models/face_landmarker.task" && status === 200,
        ),
      ).toBe(true);
    } catch (error) {
      const lifecycle = await getFaceWorkerLifecycle(page).catch(() => null);
      await testInfo.attach("face-worker-close-timeout-diagnostics.json", {
        body: Buffer.from(
          JSON.stringify({ lifecycle, consoleMessages, localAssetResponses }, null, 2),
        ),
        contentType: "application/json",
      });
      throw error;
    } finally {
      releaseModelResponse();
    }
  });

  test("shows local WASM and model initialization failures and recovers after retries", async ({
    page,
    context,
    baseURL,
  }, testInfo) => {
    test.setTimeout(300_000);
    await installFaceWorkerLifecycleProbe(page);

    const consoleMessages: string[] = [];
    const externalRequests: string[] = [];
    const mutatingRequests: string[] = [];
    const localAssetResponses: { path: string; status: number }[] = [];
    let failedModelRequests = 0;
    let rejectWasmLoads = true;
    let failedWasmRequests = 0;
    await context.route("**/*.wasm", async (route) => {
      if (rejectWasmLoads) {
        failedWasmRequests++;
        await route.fulfill({
          status: 404,
          contentType: "text/plain",
          body: "Deterministic local WASM-load failure.",
        });
        return;
      }
      await route.continue();
    });
    await context.route("**/models/face_landmarker.task", async (route) => {
      if (failedModelRequests++ === 0) {
        await route.fulfill({
          status: 404,
          contentType: "text/plain",
          body: "Deterministic local model-load failure.",
        });
        return;
      }
      await route.continue();
    });
    page.on("console", (message) => consoleMessages.push(`${message.type()}: ${message.text()}`));
    page.on("request", (request) => {
      const url = new URL(request.url());
      const appOrigin = new URL(baseURL ?? "http://127.0.0.1:4179").origin;
      if (
        (url.protocol === "http:" || url.protocol === "https:") &&
        url.origin !== appOrigin &&
        url.origin !== supabaseOrigin
      ) {
        externalRequests.push(`${request.method()} ${url.origin}${url.pathname}`);
      }
      if (!["GET", "HEAD", "OPTIONS"].includes(request.method())) {
        mutatingRequests.push(`${request.method()} ${url.origin}${url.pathname}`);
      }
    });
    page.on("response", (response) => {
      const url = new URL(response.url());
      if (
        url.origin === new URL(baseURL ?? "http://127.0.0.1:4179").origin &&
        (url.pathname.includes("face-landmarks.worker") ||
          url.pathname.endsWith(".wasm") ||
          url.pathname === "/models/face_landmarker.task")
      ) {
        localAssetResponses.push({ path: url.pathname, status: response.status() });
      }
    });

    try {
      const backend = await openAuthenticatedPage(page, `/cases/${FIXTURE_CASE_ID}`);
      await page.setViewportSize({ width: 320, height: 740 });
      await page.getByRole("tab", { name: /Forensic Analysis/ }).click();
      const syntheticMedia = await readFile(
        new URL("./fixtures/synthetic-tone-and-shapes.webm", import.meta.url),
      );
      const uploadMedia = async () =>
        page.getByLabel("Analyze local media").setInputFiles({
          name: "synthetic-tone-and-shapes.webm",
          mimeType: "video/webm",
          buffer: syntheticMedia,
        });
      const faceStatus = page.locator('section[aria-labelledby="face-quality-heading"]');

      await uploadMedia();
      await expect(
        page.getByRole("heading", { name: "Exploratory measurements only" }),
      ).toBeVisible({ timeout: 120_000 });
      await expect(faceStatus).toContainText("UNAVAILABLE");
      await expect(faceStatus).toContainText("Processor: failed");
      await expect(page.getByRole("button", { name: "Cancel analysis" })).not.toBeVisible();
      await expect(page.getByRole("button", { name: "Re-run scan" })).toBeEnabled();
      await expect(page.getByLabel("Analyze local media")).toBeEnabled();
      await expectNoHorizontalOverflow(page, 320);

      let lifecycle = await getFaceWorkerLifecycle(page);
      expect(lifecycle.created).toBe(1);
      expect(lifecycle.initialized).toEqual([]);
      expect(lifecycle.workerErrors).toHaveLength(1);
      expect(lifecycle.workerErrors[0]?.message).not.toBe("");
      expect(
        lifecycle.events.filter(({ workerId }) => workerId === 1).map(({ kind }) => kind),
      ).toEqual(["close-request", "close-ack", "terminated"]);
      rejectWasmLoads = false;

      await page.getByRole("button", { name: "Re-run scan" }).click();
      await expect(page.getByRole("button", { name: "Cancel analysis" })).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Exploratory measurements only" }),
      ).toBeVisible({ timeout: 120_000 });
      await expect(faceStatus).toContainText("UNAVAILABLE");
      await expect(faceStatus).toContainText("Processor: failed");
      await expect(page.getByRole("button", { name: "Cancel analysis" })).not.toBeVisible();
      await expect(page.getByRole("button", { name: "Re-run scan" })).toBeEnabled();

      lifecycle = await getFaceWorkerLifecycle(page);
      expect(lifecycle.created).toBe(2);
      expect(lifecycle.initialized).toEqual([]);
      expect(lifecycle.workerErrors).toHaveLength(2);
      expect(lifecycle.workerErrors[1]?.message).not.toBe("");
      expect(
        lifecycle.events.filter(({ workerId }) => workerId === 2).map(({ kind }) => kind),
      ).toEqual(["close-request", "close-ack", "terminated"]);

      await page.getByRole("button", { name: "Re-run scan" }).click();
      await expect(page.getByRole("button", { name: "Cancel analysis" })).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Exploratory measurements only" }),
      ).toBeVisible({ timeout: 120_000 });
      await expect(faceStatus).toContainText("Processor: available");
      await expect(
        page.getByRole("heading", { name: "Evidence Review & Explainability" }),
      ).toBeVisible();
      await expectNoHorizontalOverflow(page, 320);
      await waitForFaceWorkerMilestone(page, 3, "terminated");

      lifecycle = await getFaceWorkerLifecycle(page);
      expect(failedWasmRequests).toBeGreaterThan(0);
      expect(failedModelRequests).toBe(2);
      expect(lifecycle.created).toBe(3);
      expect(lifecycle.initialized).toEqual([3]);
      expect(lifecycle.workerErrors).toHaveLength(2);
      expect(
        lifecycle.processResponses.filter(({ workerId }) => workerId === 3).length,
      ).toBeGreaterThan(2);
      expect(
        localAssetResponses
          .filter(({ path }) => path === "/models/face_landmarker.task")
          .map(({ status }) => status),
      ).toEqual([404, 200]);
      expect(
        localAssetResponses.some(({ path, status }) => path.endsWith(".wasm") && status === 404),
      ).toBe(true);
      expect(
        localAssetResponses.some(({ path, status }) => path.endsWith(".wasm") && status === 200),
      ).toBe(true);
      for (const workerId of [1, 2, 3]) {
        expect(
          lifecycle.events.filter(({ workerId: id }) => id === workerId).map(({ kind }) => kind),
        ).toEqual(["close-request", "close-ack", "terminated"]);
      }
      expect(externalRequests).toEqual([]);
      expect(mutatingRequests).toEqual([]);
      expect(backend.unexpectedRequests).toEqual([]);
    } catch (error) {
      const lifecycle = await getFaceWorkerLifecycle(page).catch(() => null);
      await testInfo.attach("face-worker-initialization-retry-diagnostics.json", {
        body: Buffer.from(
          JSON.stringify({ lifecycle, consoleMessages, localAssetResponses }, null, 2),
        ),
        contentType: "application/json",
      });
      throw error;
    }
  });

  test("preserves retention inventory search, status filtering, and URL pagination across pages", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const backend = await openAuthenticatedPage(page, "/retention?page=2");
    await expect(page.getByRole("heading", { name: "Media Retention Snapshot" })).toBeVisible();
    await expect(page.getByText("Showing 13–24 of 25")).toBeVisible();
    expect(backend.mockedRequests.filter(({ path }) => path === "/rest/v1/cases")).toContainEqual(
      expect.objectContaining({ offset: "12", limit: "12" }),
    );
    await expect(page.getByRole("link", { name: "Synthetic investigation 13" })).toBeVisible();

    await page.getByRole("button", { name: "Next" }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("page")).toBe("3");
    await expect(page.getByText("Showing 25–25 of 25")).toBeVisible();
    await expect(page.getByRole("link", { name: "Synthetic investigation 25" })).toBeVisible();

    await page.getByRole("button", { name: "Closed" }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("status")).toBe("CLOSED");
    await expect(page.getByRole("button", { name: "Closed" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByRole("status").filter({ hasText: "7 cases found" })).toBeVisible();

    await page.getByRole("button", { name: "All cases" }).click();
    const search = page.getByRole("searchbox", { name: "Search case titles" });
    await search.fill("Synthetic investigation 2");
    await expect
      .poll(() => new URL(page.url()).searchParams.get("q"))
      .toBe("Synthetic investigation 2");
    await expect(page.getByRole("link", { name: "Synthetic investigation 20" })).toBeVisible();

    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(page.getByRole("button", { name: "All cases" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByRole("searchbox", { name: "Search case titles" })).toHaveValue("");
    await expect(page.getByRole("button", { name: "Clear filters" })).not.toBeVisible();
    await expect.poll(() => new URL(page.url()).searchParams.get("q") ?? "").toBe("");
    await expect(page.getByText("Showing 1–12 of 25")).toBeVisible();

    for (const viewport of [
      { width: 320, height: 740 },
      { width: 1280, height: 800 },
    ]) {
      await page.setViewportSize(viewport);
      const { documentWidth, viewportWidth } = await page.evaluate(() => ({
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: document.documentElement.clientWidth,
      }));
      expect(
        documentWidth - viewportWidth,
        `retention overflow at ${viewport.width}px`,
      ).toBeLessThanOrEqual(1);
    }

    expect(backend.unexpectedRequests).toEqual([]);
    expect(
      backend.mockedRequests.every(({ method }) => ["GET", "HEAD", "OPTIONS"].includes(method)),
    ).toBe(true);
  });

  const inventoryLocales = [
    {
      language: "en",
      caseTitle: "Case Files",
      caseResultsRegion: "Case results",
      searchLabel: "Search case titles",
      allCases: "All cases",
      closedStatus: "Closed",
      countAnnouncement: "25 cases found",
      firstPageSummary: "Showing 1–12 of 25",
      secondPageSummary: "Showing 13–24 of 25",
      nextPage: "Next",
      newCase: "New case",
      createDialog: "Create a case file",
      titleField: "Case title",
      retentionTitle: "Evidence Vault",
      retentionPageHeading: "Media Retention Snapshot",
      retentionHeading: "Case Retention Inventory",
      cloudNote: "Owner scope configured; Cloud unverified",
    },
    {
      language: "es",
      caseTitle: "Expedientes",
      caseResultsRegion: "Resultados de expedientes",
      searchLabel: "Buscar títulos de expedientes",
      allCases: "Todos los expedientes",
      closedStatus: "Cerrado",
      countAnnouncement: "25 expedientes encontrados",
      firstPageSummary: "Mostrando 1–12 de 25",
      secondPageSummary: "Mostrando 13–24 de 25",
      nextPage: "Siguiente",
      newCase: "Nuevo expediente",
      createDialog: "Crear expediente",
      titleField: "Título del expediente",
      retentionTitle: "Archivo de evidencias",
      retentionPageHeading: "Resumen de conservación de medios",
      retentionHeading: "Inventario de conservación de expedientes",
      cloudNote: "Ámbito del propietario configurado; Cloud sin verificar",
    },
  ] as const;

  for (const locale of inventoryLocales) {
    test(`localizes case creation and retention inventory in ${locale.language}`, async ({
      page,
    }) => {
      test.setTimeout(45_000);
      await page.setViewportSize({ width: 320, height: 740 });
      const backend = await openAuthenticatedPage(page, "/cases", locale.language);

      await expect(page.locator("html")).toHaveAttribute("lang", locale.language);
      await expect(page.getByRole("heading", { name: locale.caseTitle })).toBeVisible();
      await expect(page.getByRole("searchbox", { name: locale.searchLabel })).toBeVisible();
      await expect(page.getByRole("button", { name: locale.allCases })).toBeVisible();
      await expect(page.getByRole("status")).toHaveText(locale.countAnnouncement);
      await expect(
        page
          .getByRole("link", { name: /Synthetic investigation 01/ })
          .getByText(locale.closedStatus),
      ).toBeVisible();
      await expect(page.getByText(locale.firstPageSummary)).toBeVisible();
      await expect(page).toHaveTitle(`${locale.caseTitle} | MeetShield`);

      const search = page.getByRole("searchbox", { name: locale.searchLabel });
      await search.fill("Synthetic investigation 2");
      await expect
        .poll(() => new URL(page.url()).searchParams.get("q"))
        .toBe("Synthetic investigation 2");
      await expect(page.getByRole("link", { name: /Synthetic investigation 20/ })).toBeVisible();
      await search.fill("");
      await expect.poll(() => new URL(page.url()).searchParams.get("q") ?? "").toBe("");
      await expect(page.getByRole("status")).toHaveText(locale.countAnnouncement);

      const closedFilter = page.getByRole("button", { name: locale.closedStatus });
      await closedFilter.click();
      await expect.poll(() => new URL(page.url()).searchParams.get("status")).toBe("CLOSED");
      await expect(closedFilter).toHaveAttribute("aria-pressed", "true");
      await expect(
        page.getByRole("region", { name: locale.caseResultsRegion }).getByRole("link"),
      ).toHaveCount(7);
      await page.getByRole("button", { name: locale.allCases }).click();
      await expect.poll(() => new URL(page.url()).searchParams.get("status") ?? "ALL").toBe("ALL");
      await expect(page.getByRole("status")).toHaveText(locale.countAnnouncement);

      const nextPage = page.getByRole("button", { name: locale.nextPage });
      await expect(nextPage).toBeVisible();
      await expect(nextPage).toBeEnabled();
      await nextPage.click();
      await expect.poll(() => new URL(page.url()).searchParams.get("page")).toBe("2");
      await expect(page.getByText(locale.secondPageSummary)).toBeVisible();

      const newCase = page.getByRole("button", { name: locale.newCase }).first();
      await newCase.click();
      const dialog = page.getByRole("dialog", { name: locale.createDialog });
      await expect(dialog).toBeVisible();
      await expectDialogWithinViewport(dialog);
      await expect(dialog.getByRole("textbox", { name: locale.titleField })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(dialog).not.toBeVisible();
      await expect(newCase).toBeFocused();

      await page.goto("/retention", { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { name: locale.retentionPageHeading })).toBeVisible({
        timeout: 30_000,
      });
      await expect(page.getByRole("heading", { name: locale.retentionHeading })).toBeVisible();
      await expect(page.getByText(locale.cloudNote)).toBeVisible();
      await expect(page).toHaveTitle(`${locale.retentionTitle} | MeetShield`);

      const { documentWidth, viewportWidth } = await page.evaluate(() => ({
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: document.documentElement.clientWidth,
      }));
      expect(
        documentWidth - viewportWidth,
        `${locale.language} inventory overflow at 320px`,
      ).toBeLessThanOrEqual(1);
      expect(backend.unexpectedRequests).toEqual([]);
      expect(
        backend.mockedRequests.every(({ method }) => ["GET", "HEAD", "OPTIONS"].includes(method)),
      ).toBe(true);
    });
  }

  test("shows a localized retention error and retries after a storage read failure", async ({
    page,
  }) => {
    const backend = await openAuthenticatedPage(page, "/cases", "es");
    const requestMethods: string[] = [];
    let failStorageReads = true;
    page.on("request", (request) => requestMethods.push(request.method()));
    await page.route("**/storage/v1/object/**", async (route) => {
      if (failStorageReads) {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({
            statusCode: "500",
            error: "Internal Server Error",
            message: "Synthetic storage read failure.",
          }),
        });
        return;
      }
      await route.fallback();
    });

    await page.goto("/retention", { waitUntil: "domcontentloaded" });
    const errorPanel = page.getByRole("alert");
    await expect(errorPanel).toContainText("No se pudo cargar el inventario de conservación", {
      timeout: 30_000,
    });
    await expect(errorPanel.getByRole("button", { name: "Reintentar" })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "No hay expedientes en el archivo" }),
    ).not.toBeVisible();

    failStorageReads = false;
    await errorPanel.getByRole("button", { name: "Reintentar" }).click();
    await expect(page.getByRole("link", { name: "Synthetic investigation 01" })).toBeVisible();

    expect(backend.unexpectedRequests).toEqual([]);
    expect(requestMethods.every((method) => ["GET", "HEAD", "OPTIONS"].includes(method))).toBe(
      true,
    );
  });

  const dashboardLocales = [
    {
      language: "en",
      title: "Dashboard",
      welcome: "Welcome back, Browser Fixture",
      recently: "Recently updated",
      allCases: "All case files",
      custody: "Private case custody",
    },
    {
      language: "es",
      title: "Resumen",
      welcome: "Bienvenido de nuevo, Browser Fixture",
      recently: "Actualizados recientemente",
      allCases: "Todos los expedientes",
      custody: "Custodia privada del expediente",
    },
  ] as const;

  for (const locale of dashboardLocales) {
    test(`localizes dashboard in ${locale.language}`, async ({ page }) => {
      const backend = await openAuthenticatedPage(page, "/dashboard", locale.language);
      await page.setViewportSize({ width: 320, height: 740 });

      await expect(page.locator("html")).toHaveAttribute("lang", locale.language);
      await expect(page).toHaveTitle(`${locale.title} | MeetShield`);
      await expect(page.getByRole("heading", { name: locale.welcome })).toBeVisible();
      await expect(page.getByRole("heading", { name: locale.recently })).toBeVisible();
      await expect(page.getByRole("heading", { name: locale.custody })).toBeVisible();
      await expect(page.getByRole("link", { name: locale.allCases })).toBeVisible();

      const { documentWidth, viewportWidth } = await page.evaluate(() => ({
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: document.documentElement.clientWidth,
      }));
      expect(
        documentWidth - viewportWidth,
        `${locale.language} dashboard overflow at 320px`,
      ).toBeLessThanOrEqual(1);
      expect(backend.unexpectedRequests).toEqual([]);
      expect(
        backend.mockedRequests.every(({ method }) => ["GET", "HEAD", "OPTIONS"].includes(method)),
      ).toBe(true);
    });
  }

  const caseDetailLocales = [
    {
      language: "en",
      title: "Case Record",
      editButton: "Edit details",
      editDialog: "Edit case file",
      titleField: "Case title",
      evidenceHeading: "Evidence Review & Explainability",
      evidenceEmpty: "No evidence bundle loaded",
      forensicTab: "Forensic Analysis",
      retentionTab: "Retention & Custody",
      retentionHeading: "Retention Metadata Snapshot",
      reviewTab: "Review Decisions",
      reviewHeading: "Record Human Disposition",
      analyzerHeading: "On-Device Signal Sampler",
      challengeTab: "Challenge capture",
      createChallenge: "Create challenge",
      challengeConsent: "I consent to capture audio and video in this browser session.",
      startChallenge: "Start local capture",
      challengePrompt: /^(?:Face the camera and state:|Turn slowly|Count aloud)/,
    },
    {
      language: "es",
      title: "Registro del expediente",
      editButton: "Editar detalles",
      editDialog: "Editar expediente",
      titleField: "Título del expediente",
      evidenceHeading: "Revisión de evidencias y explicabilidad",
      evidenceEmpty: "No hay ningún paquete de evidencias cargado",
      forensicTab: "Análisis forense",
      retentionTab: "Conservación y custodia",
      retentionHeading: "Instantánea de metadatos de conservación",
      reviewTab: "Decisiones de revisión",
      reviewHeading: "Registrar disposición humana",
      analyzerHeading: "Muestreador de señales en el dispositivo",
      challengeTab: "Captura de desafío",
      createChallenge: "Crear desafío",
      challengeConsent:
        "Doy mi consentimiento para capturar audio y video en esta sesión del navegador.",
      startChallenge: "Iniciar captura local",
      challengePrompt: /^(?:Mira a la cámara y di:|Gira lentamente|Cuenta en voz alta)/,
    },
  ] as const;

  for (const locale of caseDetailLocales) {
    test(`localizes case detail and Evidence Review in ${locale.language}`, async ({ page }) => {
      const backend = await openAuthenticatedPage(
        page,
        `/cases/${FIXTURE_CASE_ID}`,
        locale.language,
      );
      await page.setViewportSize({ width: 320, height: 740 });

      await expect(page.locator("html")).toHaveAttribute("lang", locale.language);
      await expect(page).toHaveTitle(`${locale.title} | MeetShield`);
      await expect(page.getByRole("heading", { name: "Synthetic investigation 01" })).toBeVisible();
      await expect(page.getByRole("tab", { name: locale.forensicTab })).toBeVisible();
      await expect(page.getByRole("heading", { name: locale.evidenceHeading })).toBeVisible({
        timeout: 30_000,
      });
      await expect(page.getByText(locale.evidenceEmpty)).toBeVisible();

      await page.getByRole("tab", { name: locale.retentionTab }).click();
      await expect(page.getByRole("heading", { name: locale.retentionHeading })).toBeVisible();
      await page.getByRole("tab", { name: new RegExp(locale.reviewTab) }).click();
      await expect(page.getByRole("heading", { name: locale.reviewHeading })).toBeVisible();
      await page.getByRole("tab", { name: locale.forensicTab }).click();
      await expect(page.getByRole("heading", { name: locale.analyzerHeading })).toBeVisible();
      await page.getByRole("tab", { name: locale.challengeTab }).click();
      await expect(
        page.getByRole("heading", {
          name:
            locale.language === "en"
              ? "Local challenge-response capture"
              : "Captura local de respuesta a desafío",
        }),
      ).toBeVisible();

      await page.getByRole("button", { name: locale.createChallenge }).click();
      const startChallengeButton = page.getByRole("button", { name: locale.startChallenge });
      await expect(startChallengeButton).toBeDisabled();
      await expect(page.getByText(locale.challengePrompt)).toBeVisible();
      const challengeConsent = page.getByRole("checkbox", { name: locale.challengeConsent });
      await challengeConsent.focus();
      await page.keyboard.press("Space");
      await expect(challengeConsent).toHaveAttribute("aria-checked", "true");
      await expect(startChallengeButton).toBeEnabled();

      const editButton = page.getByRole("button", { name: locale.editButton });
      await editButton.click();
      const dialog = page.getByRole("dialog", { name: locale.editDialog });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole("textbox", { name: locale.titleField })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(dialog).not.toBeVisible();
      await expect(editButton).toBeFocused();

      const { documentWidth, viewportWidth } = await page.evaluate(() => ({
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: document.documentElement.clientWidth,
      }));
      expect(
        documentWidth - viewportWidth,
        `${locale.language} case-detail/Evidence Review overflow at 320px`,
      ).toBeLessThanOrEqual(1);
      expect(backend.unexpectedRequests).toEqual([]);
      expect(
        backend.mockedRequests.every(({ method }) => ["GET", "HEAD", "OPTIONS"].includes(method)),
      ).toBe(true);
    });
  }

  test("restores focus to case-detail dialog triggers and keeps profile and settings responsive", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    await openAuthenticatedPage(page, `/cases/${FIXTURE_CASE_ID}`);

    const editButton = page.getByRole("button", { name: "Edit details" });
    await editButton.click();
    const editDialog = page.getByRole("dialog", { name: "Edit case file" });
    await expect(editDialog).toBeVisible();
    await expectDialogWithinViewport(editDialog);
    await page.keyboard.press("Escape");
    await expect(editDialog).not.toBeVisible();
    await expect(editButton).toBeFocused();

    const exportButton = page.getByRole("button", { name: "Export Case Summary" });
    await exportButton.click();
    const pdfDialog = page.getByRole("dialog", { name: "Case Summary PDF Preview" });
    await expect(pdfDialog).toBeVisible();
    await expectDialogWithinViewport(pdfDialog);
    await page.keyboard.press("Escape");
    await expect(pdfDialog).not.toBeVisible();
    await expect(exportButton).toBeFocused();

    for (const viewport of intermediateViewports) {
      await page.setViewportSize(viewport);

      await editButton.click();
      await expect(editDialog).toBeVisible();
      await expectDialogWithinViewport(editDialog);
      await page.keyboard.press("Escape");
      await expect(editDialog).not.toBeVisible();
      await expect(editButton).toBeFocused();

      await exportButton.click();
      await expect(pdfDialog).toBeVisible();
      await expectDialogWithinViewport(pdfDialog);
      await page.keyboard.press("Escape");
      await expect(pdfDialog).not.toBeVisible();
      await expect(exportButton).toBeFocused();
    }

    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto("/settings", { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Initializing forensic vault")).toBeHidden({ timeout: 30_000 });
    const avatarTrigger = page.getByRole("button", { name: /Upload photo|Change photo/ }).first();
    await avatarTrigger.focus();
    await page.keyboard.press("Enter");
    const avatarDialog = page.getByRole("dialog", { name: "Upload & crop avatar" });
    await expect(avatarDialog).toBeVisible();
    await expect(avatarDialog.getByRole("group", { name: "Avatar crop position" })).toBeFocused();
    const fileChooserPromise = page.waitForEvent("filechooser");
    await page.keyboard.press("Enter");
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles({
      name: "avatar.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      ),
    });
    await expect(avatarDialog.getByRole("group", { name: "Avatar crop position" })).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(avatarDialog.locator("#avatar-crop-position")).toContainText(
      "Horizontal position 8",
    );
    await page.keyboard.press("Escape");
    await expect(avatarDialog).not.toBeVisible();
    await expect(avatarTrigger).toBeFocused();

    for (const routePath of ["/settings", "/profile"]) {
      await page.goto(routePath, { waitUntil: "domcontentloaded" });
      await expect(page.getByText("Initializing forensic vault")).toBeHidden({ timeout: 30_000 });
      await expect(page.locator("#main-content").getByRole("heading", { level: 1 })).toBeVisible({
        timeout: 30_000,
      });
      const { documentWidth, viewportWidth } = await page.evaluate(() => ({
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: document.documentElement.clientWidth,
      }));
      expect(documentWidth - viewportWidth, `${routePath} overflow at 320px`).toBeLessThanOrEqual(
        1,
      );
    }
  });

  test("hides sidebar scrollbar across themes/states while scrolling works and formats authenticated tab titles", async ({
    page,
  }) => {
    await openAuthenticatedPage(page, "/dashboard");
    await page.setViewportSize({ width: 1280, height: 420 });

    const nav = page.locator(".app-sidebar .sidebar-scroll");
    await expect(nav).toBeVisible();

    const checkSidebarScrollbar = async (label: string) => {
      const metrics = await nav.evaluate((el) => {
        el.scrollTop = 0;
        const style = getComputedStyle(el);
        const canScroll = el.scrollHeight > el.clientHeight;
        el.scrollTop = 64;
        return {
          scrollbarWidth: style.scrollbarWidth,
          gutterWidth: el.offsetWidth - el.clientWidth,
          canScroll,
          scrolledTop: el.scrollTop,
        };
      });
      expect(metrics.scrollbarWidth, `${label} scrollbarWidth`).toBe("none");
      expect(metrics.gutterWidth, `${label} scrollbar gutter`).toBe(0);
      if (metrics.canScroll) {
        expect(metrics.scrolledTop, `${label} scrollTop`).toBeGreaterThan(0);
      }
    };

    await checkSidebarScrollbar("dark-expanded");

    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await checkSidebarScrollbar("dark-collapsed");

    await page.getByRole("button", { name: /Theme:/i }).click();
    await page.getByRole("menuitemradio", { name: "Light theme" }).click();
    await expect(page.locator("html")).toHaveClass(/light/);
    await checkSidebarScrollbar("light-collapsed");

    await page.getByRole("button", { name: "Expand sidebar" }).click();
    await checkSidebarScrollbar("light-expanded");

    await page.setViewportSize({ width: 1280, height: 800 });
    const expectedTitles: Array<[string, string, string]> = [
      ["Overview", "/dashboard", "Dashboard | MeetShield"],
      ["Case files", "/cases", "Case Files | MeetShield"],
      ["Retention vault", "/retention", "Evidence Vault | MeetShield"],
      ["Profile", "/profile", "Profile | MeetShield"],
      ["Settings", "/settings", "Settings | MeetShield"],
    ];
    for (const [linkName, routePath, expectedTitle] of expectedTitles) {
      await page
        .getByRole("navigation", { name: "Main navigation" })
        .getByRole("link", { name: linkName })
        .click();
      await expect.poll(() => new URL(page.url()).pathname).toBe(routePath);
      await expect(page.locator("#main-content")).toBeVisible({ timeout: 30_000 });
      await expect(page).toHaveTitle(expectedTitle, { timeout: 30_000 });
    }
  });

  test("localizes authenticated settings, avatar dialog, profile, and mobile navigation", async ({
    page,
  }) => {
    const backend = await openAuthenticatedPage(page, "/settings", "es");
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    await expect(page.getByRole("heading", { name: "Configuración de la cuenta" })).toBeVisible();
    await expect(page).toHaveTitle("Configuración | MeetShield");
    await expect(page.getByRole("tab", { name: "Preferencias" })).toBeVisible();
    await page.getByRole("tab", { name: "Preferencias" }).click();
    await page.locator("#pref-language").click();
    await expect(page.getByRole("option")).toHaveCount(2);
    await expect(page.getByRole("option", { name: "English (US)" })).toBeVisible();
    await expect(page.getByRole("option", { name: "Español" })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("tab", { name: "Perfil" }).click();

    const avatarOpener = page.getByRole("button", { name: "Subir foto" });
    await avatarOpener.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Subir y recortar avatar" })).toBeVisible();
    await page.getByLabel("Elegir imagen de avatar").setInputFiles({
      name: "avatar.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      ),
    });
    await expect(page.getByRole("slider", { name: "Zoom del recorte del avatar" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(avatarOpener).toBeFocused();

    await page.goto("/profile", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Perfil del investigador" })).toBeVisible();
    await expect(page).toHaveTitle("Perfil | MeetShield");
    await expect(page.locator("html")).toHaveAttribute("lang", "es");

    await page.setViewportSize({ width: 320, height: 740 });
    await expect(page.getByRole("navigation", { name: "Navegación móvil" })).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Navegación móvil" }).getByRole("link", {
        name: "Expedientes",
      }),
    ).toBeVisible();
    const width = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(width, "Spanish profile overflow at 320px").toBeLessThanOrEqual(1);
    expect(backend.unexpectedRequests).toEqual([]);
    expect(
      backend.mockedRequests.every(({ method }) => ["GET", "HEAD", "OPTIONS"].includes(method)),
    ).toBe(true);
  });

  test("authorizes live browser capture, streams telemetry cleanly, and finalizes an inconclusive dossier", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const createSyntheticStream = (label: string) => {
        const canvas = document.createElement("canvas");
        canvas.width = 320;
        canvas.height = 180;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.fillStyle = "#164e63";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.fillStyle = "#e2e8f0";
          ctx.fillRect(40, 40, 80, 80);
        }
        const stream = canvas.captureStream(5);
        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack) {
          Object.defineProperty(videoTrack, "label", { value: label, configurable: true });
        }
        return stream;
      };

      const mediaDevices = {
        enumerateDevices: async () => [
          {
            deviceId: "mock-cam-1",
            kind: "videoinput",
            label: "Simulated Studio Camera",
            groupId: "g1",
          },
          {
            deviceId: "mock-mic-1",
            kind: "audioinput",
            label: "Simulated USB Mic",
            groupId: "g1",
          },
        ],
        getUserMedia: async () => createSyntheticStream("Simulated Studio Camera"),
        getDisplayMedia: async () => createSyntheticStream("Simulated Browser Tab"),
      };
      Object.defineProperty(navigator, "mediaDevices", {
        value: mediaDevices,
        configurable: true,
      });
    });

    const backend = await openAuthenticatedPage(page, `/cases/${FIXTURE_CASE_ID}`);
    await page.setViewportSize({ width: 375, height: 800 });
    await page.getByRole("tab", { name: /Forensic Analysis/ }).click();
    await page.getByRole("button", { name: "Live capture" }).click();

    await expect(page.getByRole("heading", { name: "Live browser media screening" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Start live screening" })).toBeDisabled();

    await page.getByRole("button", { name: /Browser tab \/ screen/i }).click();
    await expect(
      page.getByText(/Native Zoom, Teams, or Meet bots are not integrated/i),
    ).toBeVisible();

    await page
      .getByRole("checkbox", {
        name: /I authorize on-device browser media capture/i,
      })
      .click();
    await page.getByRole("button", { name: "Start live screening" }).click();

    await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
    await page.getByRole("button", { name: "Pause" }).click();
    await expect(page.getByRole("button", { name: "Resume" })).toBeVisible();
    await page.getByRole("button", { name: "Resume" }).click();

    await page.getByRole("button", { name: "Stop & finalize report" }).click();
    await expect(
      page.getByRole("heading", { name: "Exploratory measurements only" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Case analysis summary" })).toBeVisible();
    await expect(page.getByText(/Pretrained screening models/i)).toBeVisible();
    await expectNoHorizontalOverflow(page, 375);

    expect(backend.unexpectedRequests).toEqual([]);
    expect(
      backend.mockedRequests.every(({ method }) => ["GET", "HEAD", "OPTIONS"].includes(method)),
    ).toBe(true);
  });
});

async function openAuthenticatedPage(
  page: import("@playwright/test").Page,
  path: string,
  language: import("@/lib/preferences").SupportedLanguage = "en",
) {
  const backend = await installSimulatedSupabase(page, language);
  await page.goto(path, { waitUntil: "domcontentloaded" });
  await expect(page.locator("#main-content")).toBeVisible({ timeout: 30_000 });
  const sessionProbe = await page.evaluate(async (expectedSupabaseOrigin) => {
    const clientModule = (await import("/src/integrations/supabase/client.ts")) as {
      supabase: {
        auth: { storageKey: string; url: string };
      };
    };
    const { storageKey, url } = clientModule.supabase.auth;
    const storedSession = localStorage.getItem(storageKey);
    const userId =
      storedSession && (JSON.parse(storedSession) as { user?: { id?: string } }).user?.id;
    return {
      configuredOrigin: new URL(url).origin,
      configuredOriginMatches: new URL(url).origin === expectedSupabaseOrigin,
      storageKey,
      sessionPresent: storedSession !== null,
      userId: userId ?? null,
    };
  }, supabaseOrigin);
  if (
    !sessionProbe.configuredOriginMatches ||
    !sessionProbe.sessionPresent ||
    sessionProbe.userId !== "00000000-0000-4000-8000-000000000001"
  ) {
    throw new Error(`Simulated auth storage was not initialized: ${JSON.stringify(sessionProbe)}`);
  }
  return backend;
}
