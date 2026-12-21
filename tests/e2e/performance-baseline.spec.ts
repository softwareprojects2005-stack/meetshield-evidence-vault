import { performance } from "node:perf_hooks";

import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type TestInfo,
} from "@playwright/test";

import { installSimulatedSupabase, supabaseOrigin } from "./simulated-supabase";
import {
  buildEventTimingMeasurement,
  eventTimingThresholdMs,
  type EventTimingEntrySnapshot,
  type EventTimingMeasurement,
  type EventTimingWindow,
} from "./performance-event-timing";

const sampleCount = 3;
const viewports = [
  { id: "desktop1280", width: 1280, height: 800 },
  { id: "css320", width: 320, height: 800 },
  { id: "css375", width: 375, height: 800 },
  { id: "css768", width: 768, height: 800 },
] as const;

const routes = [
  { id: "landing", path: "/", authenticated: false },
  { id: "dashboard", path: "/dashboard", authenticated: true },
  { id: "caseInventory", path: "/cases", authenticated: true },
] as const;

const iteration25Configurations = [
  { id: "light-en", theme: "light", locale: "en", language: "en" },
  { id: "dark-en", theme: "dark", locale: "en", language: "en" },
  { id: "light-es", theme: "light", locale: "es", language: "es" },
  { id: "dark-es", theme: "dark", locale: "es", language: "es" },
] as const;

type BaselineConfiguration = (typeof iteration25Configurations)[number];
type RouteId = (typeof routes)[number]["id"];
type BaselineViewport = (typeof viewports)[number];
type NavigationPhase = "freshContext" | "sameContextRepeat";

type NavigationSample = {
  iteration: number;
  phase: NavigationPhase;
  documentStatus: number | null;
  pageGotoMs: number;
  contentReadyWallMs: number;
  splashVisibleAfterContentReady: boolean;
  splashWaitMs: number;
  splashDurationMs: number | null;
  documentTtfbMs: number | null;
  documentDownloadMs: number | null;
  domContentLoadedMs: number | null;
  loadEventMs: number | null;
  fcpMs: number | null;
  lcpMs: number | null;
  cls: number | null;
  metricSupport: {
    fcp: boolean;
    lcp: boolean;
    cls: boolean;
    longTasks: boolean;
  };
  longTasks: {
    supported: boolean;
    count: number | null;
    totalMs: number | null;
    maxMs: number | null;
  };
  resources: {
    sameOriginCount: number;
    sameOriginScriptCount: number;
    sameOriginTransferBytes: number;
    sameOriginScriptTransferBytes: number;
    externalCount: number;
    scriptLoadDurationTotalMs: number;
  };
  layout: {
    viewportClientWidth: number;
    documentScrollWidth: number;
    horizontalOverflowPx: number;
  };
};

type InteractionSample = {
  iteration: number;
  phase: NavigationPhase;
  measurementSet: "phaseMatched" | "workflowSweep" | "viewportSupplement";
  kind:
    "landingAnchor" | "landingMenuToggle" | "dashboardToCases" | "casesToDashboard" | "caseSearch";
  completionMs: number;
  eventTiming: EventTimingMeasurement;
};

type RouteBaseline = {
  route: RouteId;
  viewport: BaselineViewport;
  freshContext: NavigationSample[];
  sameContextRepeat: NavigationSample[];
  interactions: InteractionSample[];
};

type InteractionMeasurements = {
  samples: InteractionSample[];
};

type SplashMeasurement = {
  splashVisibleAfterContentReady: boolean;
  splashWaitMs: number;
};

type MeasurementContext = {
  context: BrowserContext;
  page: Page;
  backend: Awaited<ReturnType<typeof installSimulatedSupabase>> | null;
  anonymousRequests: string[];
};

for (const route of routes) {
  for (const viewport of viewports) {
    test(`measures repeatable browser performance for ${route.id} at ${viewport.width}px`, async ({
      browser,
      baseURL,
    }, testInfo) => {
      test.setTimeout(240_000);
      await runRouteBaseline(browser, baseURL, route, viewport, testInfo);
    });
  }
}

for (const route of routes) {
  for (const viewport of [viewports[2], viewports[3]]) {
    for (const configuration of iteration25Configurations) {
      test(`measures Iteration 25 ${configuration.id} browser performance for ${route.id} at ${viewport.width}px`, async ({
        browser,
        baseURL,
      }, testInfo) => {
        test.setTimeout(240_000);
        await runRouteBaseline(browser, baseURL, route, viewport, testInfo, configuration);
      });
    }
  }
}

async function runRouteBaseline(
  browser: Browser,
  baseURL: string | undefined,
  route: (typeof routes)[number],
  viewport: BaselineViewport,
  testInfo: TestInfo,
  configuration: BaselineConfiguration = iteration25Configurations[0],
): Promise<void> {
  if (!baseURL) {
    throw new Error("The performance baseline requires a configured local base URL.");
  }

  const appOrigin = new URL(baseURL).origin;
  const baseline: RouteBaseline = {
    route: route.id,
    viewport,
    freshContext: [],
    sameContextRepeat: [],
    interactions: [],
  };
  const unexpectedOrigins: string[] = [];
  const mutatingRequests: string[] = [];
  let retainedContext: BrowserContext | null = null;
  let retainedPage: Page | null = null;
  let retainedBackend: Awaited<ReturnType<typeof installSimulatedSupabase>> | null = null;
  let retainedAnonymousRequests: string[] = [];

  try {
    const warmup = await createMeasurementContext(
      browser,
      appOrigin,
      route,
      viewport,
      unexpectedOrigins,
      mutatingRequests,
      configuration,
    );
    try {
      await measureNavigation(warmup.page, baseURL, route, 0, "freshContext", configuration);
      assertReadOnlyFixture(warmup.backend, warmup.anonymousRequests);
    } finally {
      await warmup.context.close();
    }

    for (let iteration = 1; iteration <= sampleCount; iteration += 1) {
      const session = await createMeasurementContext(
        browser,
        appOrigin,
        route,
        viewport,
        unexpectedOrigins,
        mutatingRequests,
        configuration,
      );
      const { context, page, backend, anonymousRequests } = session;
      let retainContext = false;

      try {
        const freshContext = await measureNavigation(
          page,
          baseURL,
          route,
          iteration,
          "freshContext",
          configuration,
        );
        const freshContextInteraction = await measureMatchedInteraction(
          page,
          route,
          viewport,
          iteration,
          "freshContext",
          configuration,
        );
        const sameContextRepeat = await measureNavigation(
          page,
          baseURL,
          route,
          iteration,
          "sameContextRepeat",
          configuration,
        );
        const sameContextInteraction = await measureMatchedInteraction(
          page,
          route,
          viewport,
          iteration,
          "sameContextRepeat",
          configuration,
        );

        baseline.freshContext.push(freshContext);
        baseline.sameContextRepeat.push(sameContextRepeat);
        baseline.interactions.push(...freshContextInteraction, ...sameContextInteraction);

        expect(freshContext.documentStatus, `${route.id} fresh-context document status`).toBe(200);
        expect(sameContextRepeat.documentStatus, `${route.id} repeat document status`).toBe(200);
        expect(freshContext.domContentLoadedMs).not.toBeNull();
        expect(freshContext.loadEventMs).not.toBeNull();
        expect(sameContextRepeat.domContentLoadedMs).not.toBeNull();
        expect(sameContextRepeat.loadEventMs).not.toBeNull();
        expect(
          freshContext.layout.horizontalOverflowPx,
          `${route.id} fresh-context document overflow at ${viewport.width}px`,
        ).toBeLessThanOrEqual(1);
        expect(
          sameContextRepeat.layout.horizontalOverflowPx,
          `${route.id} repeat document overflow at ${viewport.width}px`,
        ).toBeLessThanOrEqual(1);
        assertReadOnlyFixture(backend, anonymousRequests);

        if (iteration === sampleCount) {
          retainedContext = context;
          retainedPage = page;
          retainedBackend = backend;
          retainedAnonymousRequests = anonymousRequests;
          retainContext = true;
        }
      } finally {
        if (!retainContext) {
          await context.close();
        }
      }
    }

    if (!retainedContext || !retainedPage) {
      throw new Error(`Could not retain the final ${route.id} context for interaction sampling.`);
    }

    const interactions = await measureInteractions(retainedPage, route.id, viewport, configuration);
    baseline.interactions.push(...interactions.samples);
    expect(interactions.samples).toHaveLength(
      route.id === "dashboard"
        ? sampleCount * 2
        : route.id === "landing" || route.id === "caseInventory"
          ? 5
          : sampleCount,
    );
    assertReadOnlyFixture(retainedBackend, retainedAnonymousRequests);

    expect(unexpectedOrigins).toEqual([]);
    expect(mutatingRequests).toEqual([]);
    expect(baseline.freshContext).toHaveLength(sampleCount);
    expect(baseline.sameContextRepeat).toHaveLength(sampleCount);
    for (const phase of ["freshContext", "sameContextRepeat"] as const) {
      expect(
        baseline.interactions.filter(
          (sample) => sample.phase === phase && sample.measurementSet === "phaseMatched",
        ),
      ).toHaveLength(sampleCount);
      expect(
        baseline.interactions.filter(
          (sample) => sample.phase === phase && sample.measurementSet === "viewportSupplement",
        ),
      ).toHaveLength(route.id === "landing" && viewport.width < 1024 ? sampleCount : 0);
    }
    for (const interaction of baseline.interactions) {
      expect(interaction.eventTiming.validEntryCount).toBe(interaction.eventTiming.entries.length);
      expect(interaction.eventTiming.durationThresholdMs).toBe(
        interaction.eventTiming.observerEnabled ? eventTimingThresholdMs : null,
      );
    }

    const report = {
      capturedAt: new Date().toISOString(),
      environment: {
        mode: "Existing Playwright Vite development server",
        baseURL,
        browser: `Chromium ${browser.version()}`,
        node: process.version,
        platform: process.platform,
        viewport: { width: viewport.width, height: viewport.height },
        viewportLabel: viewport.id,
        deviceScaleFactor: 1,
        isMobile: false,
        hasTouch: false,
        locale: configuration.locale === "es" ? "es-ES" : "en-US",
        timezone: "UTC",
        colorScheme: configuration.theme,
        reducedMotion: "no-preference",
        fixture: `${configuration.locale === "es" ? "Spanish" : "English"} ${configuration.theme}-theme authenticated fixture; 25 deterministic synthetic case records; read-only Supabase responses`,
        repetitionsPerRouteAndPhase: sampleCount,
        navigationPhases: {
          freshContext: "First document navigation in a new browser context",
          sameContextRepeat: "Second full-document navigation in that same context",
        },
        measurementWindow:
          "Playwright navigation start through route content-ready state and two animation frames; browser, server, context, and fixture setup excluded",
        splash: {
          freshContext: summarizeSplash(baseline.freshContext),
          sameContextRepeat: summarizeSplash(baseline.sameContextRepeat),
          timing:
            "Browser-realm DOM observer measures splash insertion to removal; Playwright residual wait is separately reported and includes test-driver overhead",
        },
        interactionTiming:
          "Playwright wall-clock from action to expected visible/URL state; not INP or a field-user metric",
        viewportSpecificInteractions:
          viewport.width < 1024
            ? "Mobile landing-menu opening is recorded separately before the matched anchor click; workflow-sweep anchor actions include opening the mobile menu."
            : null,
        eventTiming: summarizeEventTiming(baseline.interactions),
        warmup:
          "One unmeasured route-ready navigation per route and CSS viewport warms Vite transforms; each measured first navigation still uses a new browser context",
        privacy: {
          unexpectedOrigins,
          mutatingRequests,
          supabaseOrigin: "intercepted by deterministic test fixtures",
        },
      },
      summary: summarizeBaseline(baseline),
      samples: baseline,
    };

    await testInfo.attach(`browser-performance-${route.id}-${viewport.width}px.json`, {
      body: Buffer.from(JSON.stringify(report, null, 2)),
      contentType: "application/json",
    });
    console.log(`MEETSHIELD_PERFORMANCE_BASELINE ${JSON.stringify(report)}`);
  } finally {
    await retainedContext?.close();
  }
}

async function measureNavigation(
  page: Page,
  baseURL: string,
  route: (typeof routes)[number],
  iteration: number,
  phase: NavigationPhase,
  configuration: BaselineConfiguration = iteration25Configurations[0],
): Promise<NavigationSample> {
  const startedAt = performance.now();
  const response = await page.goto(new URL(route.path, baseURL).toString(), { waitUntil: "load" });
  const pageGotoMs = performance.now() - startedAt;
  await waitForRouteReady(page, route.id, configuration);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  const contentReadyWallMs = performance.now() - startedAt;
  const splash = await waitForSplashToHide(page);
  const observed = await page.evaluate(readPerformanceMetrics);
  const layout = await page.evaluate(readLayoutMetrics);

  return {
    iteration,
    phase,
    documentStatus: response?.status() ?? null,
    pageGotoMs: round(pageGotoMs),
    contentReadyWallMs: round(contentReadyWallMs),
    ...splash,
    ...observed,
    layout,
  };
}

async function createMeasurementContext(
  browser: Browser,
  appOrigin: string,
  route: (typeof routes)[number],
  viewport: BaselineViewport,
  unexpectedOrigins: string[],
  mutatingRequests: string[],
  configuration: BaselineConfiguration = iteration25Configurations[0],
): Promise<MeasurementContext> {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
    locale: configuration.locale === "es" ? "es-ES" : "en-US",
    timezoneId: "UTC",
    colorScheme: configuration.theme,
    reducedMotion: "no-preference",
  });
  const page = await context.newPage();
  const backend = route.authenticated
    ? await installSimulatedSupabase(page, configuration.language)
    : null;
  const anonymousRequests: string[] = [];

  page.on("request", (request) => {
    if (!["GET", "HEAD", "OPTIONS"].includes(request.method())) {
      mutatingRequests.push(`${request.method()} ${new URL(request.url()).pathname}`);
    }
  });

  await page.route(
    (url) =>
      (url.protocol === "http:" || url.protocol === "https:") &&
      url.origin !== appOrigin &&
      url.origin !== supabaseOrigin,
    async (requestRoute) => {
      const url = new URL(requestRoute.request().url());
      unexpectedOrigins.push(`${url.origin}${url.pathname}`);
      await requestRoute.abort();
    },
  );

  if (!route.authenticated) {
    await page.route(`${supabaseOrigin}/**`, async (requestRoute) => {
      const request = requestRoute.request();
      const url = new URL(request.url());
      anonymousRequests.push(`${request.method()} ${url.pathname}`);
      const headers = {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET, HEAD, OPTIONS",
        "access-control-allow-headers": "apikey,authorization,content-type,x-client-info",
        "content-type": "application/json",
      };

      if (request.method() === "OPTIONS") {
        await requestRoute.fulfill({ status: 204, headers });
        return;
      }

      await requestRoute.fulfill({
        status: 401,
        headers,
        body: JSON.stringify({ message: "No authenticated browser fixture." }),
      });
    });
  }

  await page.addInitScript(
    ({ theme, language }) => {
      window.localStorage.setItem("meetshield.theme", theme);
      window.localStorage.setItem("meetshield.publicLanguage", language);
    },
    { theme: configuration.theme, language: configuration.language },
  );
  await page.addInitScript(initializePerformanceObservers, eventTimingThresholdMs);
  return { context, page, backend, anonymousRequests };
}

async function waitForRouteReady(
  page: Page,
  route: RouteId,
  configuration: BaselineConfiguration = iteration25Configurations[0],
): Promise<void> {
  const timeout = 30_000;
  await expect(page.locator("html")).toHaveAttribute("lang", configuration.locale, { timeout });
  await expect(page.locator("html")).toHaveClass(new RegExp(configuration.theme), { timeout });
  if (route === "landing") {
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout });
    return;
  }

  if (route === "dashboard") {
    await expect(
      page.getByRole("heading", {
        name: configuration.locale === "es" ? /Bienvenido de nuevo/ : /Welcome back/,
      }),
    ).toBeVisible({ timeout });
    return;
  }

  await expect(
    page.getByRole("heading", {
      name: configuration.locale === "es" ? "Expedientes" : "Case files",
    }),
  ).toBeVisible({ timeout });
  await expect(
    page
      .getByRole("region", {
        name: configuration.locale === "es" ? "Resultados de expedientes" : "Case results",
      })
      .getByRole("link"),
  ).toHaveCount(12, { timeout });
}

async function selectLandingAnchor(
  page: Page,
  viewport: BaselineViewport,
  anchor: { name: string; target: string },
  mobileMenuOpen = false,
  configuration: BaselineConfiguration = iteration25Configurations[0],
): Promise<void> {
  if (viewport.width < 1024) {
    const mobileNavigation = page.getByRole("navigation", {
      name:
        configuration.locale === "es" ? "Navegación móvil de inicio" : "Mobile landing navigation",
    });
    if (!mobileMenuOpen) {
      await page
        .getByRole("button", {
          name: configuration.locale === "es" ? "Abrir menú de navegación" : "Open navigation menu",
        })
        .click();
      await expect(mobileNavigation).toBeVisible();
    }
    await mobileNavigation.getByRole("link", { name: anchor.name, exact: true }).click();
    await expect(mobileNavigation).toBeHidden();
  } else {
    await page
      .getByRole("navigation", {
        name: configuration.locale === "es" ? "Navegación de inicio" : "Landing navigation",
      })
      .getByRole("link", { name: anchor.name, exact: true })
      .click();
  }

  await expect(page).toHaveURL(new RegExp(`#${anchor.target}$`));
  await expect(page.locator(`#${anchor.target}`)).toBeInViewport();
}

async function measureMatchedInteraction(
  page: Page,
  route: (typeof routes)[number],
  viewport: BaselineViewport,
  iteration: number,
  phase: NavigationPhase,
  configuration: BaselineConfiguration = iteration25Configurations[0],
): Promise<InteractionSample[]> {
  if (route.id === "landing") {
    const samples: InteractionSample[] = [];
    const isMobileLandingNavigation = viewport.width < 1024;
    const openMenuName =
      configuration.locale === "es" ? "Abrir menú de navegación" : "Open navigation menu";
    const mobileNavigationName =
      configuration.locale === "es" ? "Navegación móvil de inicio" : "Mobile landing navigation";
    const anchorName = configuration.locale === "es" ? "Funciones" : "Features";

    if (isMobileLandingNavigation) {
      samples.push(
        await measureInteractionAction(
          page,
          phase,
          "viewportSupplement",
          iteration,
          "landingMenuToggle",
          async () => {
            await page.getByRole("button", { name: openMenuName }).click();
            await expect(
              page.getByRole("navigation", { name: mobileNavigationName }),
            ).toBeVisible();
          },
        ),
      );
    }

    samples.push(
      await measureInteractionAction(page, phase, "phaseMatched", iteration, "landingAnchor", () =>
        selectLandingAnchor(
          page,
          viewport,
          { name: anchorName, target: "features" },
          isMobileLandingNavigation,
          configuration,
        ),
      ),
    );
    return samples;
  }

  if (route.id === "dashboard") {
    const navigationName =
      viewport.width < 768
        ? configuration.locale === "es"
          ? "Navegación móvil"
          : "Mobile navigation"
        : configuration.locale === "es"
          ? "Navegación principal"
          : "Main navigation";
    const caseFilesName = configuration.locale === "es" ? "Expedientes" : "Case files";
    const overviewName = configuration.locale === "es" ? "Resumen" : "Overview";
    const sample = await measureInteractionAction(
      page,
      phase,
      "phaseMatched",
      iteration,
      "dashboardToCases",
      async () => {
        await page
          .getByRole("navigation", { name: navigationName })
          .getByRole("link", { name: caseFilesName })
          .click();
        await waitForRouteReady(page, "caseInventory", configuration);
      },
    );
    await page
      .getByRole("navigation", { name: navigationName })
      .getByRole("link", { name: overviewName })
      .click();
    await waitForRouteReady(page, "dashboard", configuration);
    return [sample];
  }

  return [
    await measureInteractionAction(
      page,
      phase,
      "phaseMatched",
      iteration,
      "caseSearch",
      async () => {
        await page
          .getByRole("searchbox", {
            name:
              configuration.locale === "es"
                ? "Buscar títulos de expedientes"
                : "Search case titles",
          })
          .pressSequentially("Synthetic investigation 2");
        await expect
          .poll(() => new URL(page.url()).searchParams.get("q"))
          .toBe("Synthetic investigation 2");
        await expect(page.getByRole("link", { name: /Synthetic investigation 20/ })).toBeVisible();
      },
    ),
  ];
}

async function measureInteractions(
  page: Page,
  route: RouteId,
  viewport: BaselineViewport,
  configuration: BaselineConfiguration = iteration25Configurations[0],
): Promise<InteractionMeasurements> {
  const samples: InteractionSample[] = [];

  if (route === "landing") {
    const anchors =
      configuration.locale === "es"
        ? [
            { name: "Confianza", target: "security" },
            { name: "Servicios", target: "services" },
            { name: "Funciones", target: "features" },
            { name: "Cómo funciona", target: "how-it-works" },
            { name: "Por qué MeetShield", target: "use-cases" },
          ]
        : [
            { name: "Trust", target: "security" },
            { name: "Services", target: "services" },
            { name: "Features", target: "features" },
            { name: "How it works", target: "how-it-works" },
            { name: "Why MeetShield", target: "use-cases" },
          ];

    for (const [index, anchor] of anchors.entries()) {
      samples.push(
        await measureInteractionAction(
          page,
          "sameContextRepeat",
          "workflowSweep",
          index + 1,
          "landingAnchor",
          () => selectLandingAnchor(page, viewport, anchor, false, configuration),
        ),
      );
    }

    return { samples };
  }

  const navigation = page.getByRole("navigation", {
    name:
      viewport.width < 768
        ? configuration.locale === "es"
          ? "Navegación móvil"
          : "Mobile navigation"
        : configuration.locale === "es"
          ? "Navegación principal"
          : "Main navigation",
  });
  if (route === "dashboard") {
    for (let iteration = 1; iteration <= sampleCount; iteration += 1) {
      samples.push(
        await measureInteractionAction(
          page,
          "sameContextRepeat",
          "workflowSweep",
          iteration,
          "dashboardToCases",
          async () => {
            await navigation
              .getByRole("link", {
                name: configuration.locale === "es" ? "Expedientes" : "Case files",
              })
              .click();
            await waitForRouteReady(page, "caseInventory", configuration);
          },
        ),
      );
      samples.push(
        await measureInteractionAction(
          page,
          "sameContextRepeat",
          "workflowSweep",
          iteration,
          "casesToDashboard",
          async () => {
            await navigation
              .getByRole("link", {
                name: configuration.locale === "es" ? "Resumen" : "Overview",
              })
              .click();
            await waitForRouteReady(page, "dashboard", configuration);
          },
        ),
      );
    }

    return { samples };
  }

  const searches = [
    { query: "Synthetic investigation 2", result: "20" },
    { query: "Synthetic investigation 1", result: "10" },
    { query: "Synthetic investigation 0", result: "01" },
    { query: "Synthetic investigation 25", result: "25" },
    { query: "Synthetic investigation 20", result: "20" },
  ] as const;
  const search = page.getByRole("searchbox", {
    name: configuration.locale === "es" ? "Buscar títulos de expedientes" : "Search case titles",
  });

  for (const [index, item] of searches.entries()) {
    samples.push(
      await measureInteractionAction(
        page,
        "sameContextRepeat",
        "workflowSweep",
        index + 1,
        "caseSearch",
        async () => {
          await search.fill(item.query);
          await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe(item.query);
          await expect(
            page.getByRole("link", {
              name: new RegExp(`Synthetic investigation ${item.result}`),
            }),
          ).toBeVisible();
        },
      ),
    );
  }

  return { samples };
}

async function measureInteractionAction(
  page: Page,
  phase: NavigationPhase,
  measurementSet: InteractionSample["measurementSet"],
  iteration: number,
  kind: InteractionSample["kind"],
  action: () => Promise<void>,
): Promise<InteractionSample> {
  const eventWindowStart = await page.evaluate(beginEventTimingWindow);
  const startedAt = performance.now();
  await action();
  const completionMs = round(performance.now() - startedAt);
  await page.evaluate(waitForNextPaint);
  const eventTimingWindow = await page.evaluate(readEventTimingWindow, eventWindowStart);

  return {
    iteration,
    phase,
    measurementSet,
    kind,
    completionMs,
    eventTiming: buildEventTimingMeasurement(eventTimingWindow),
  };
}

function beginEventTimingWindow(): number {
  type EventObserverState = {
    eventTimingObserver: PerformanceObserver | null;
    eventTimingEntries: EventTimingEntrySnapshot[];
  };
  const state = (window as Window & { __meetShieldPerformanceBaseline?: EventObserverState })
    .__meetShieldPerformanceBaseline;

  state?.eventTimingObserver?.takeRecords().forEach((entry) => {
    const event = entry as PerformanceEventTiming;
    state.eventTimingEntries.push({
      name: event.name,
      startTime: event.startTime,
      duration: event.duration,
      processingStart: event.processingStart,
      processingEnd: event.processingEnd,
      interactionId: event.interactionId,
    });
  });
  return performance.now();
}

function waitForNextPaint(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

function readEventTimingWindow(startTime: number): EventTimingWindow {
  type EventObserverState = {
    eventTimingApiSupported: boolean;
    eventTimingObserverEnabled: boolean;
    eventTimingDurationThresholdMs: number | null;
    eventTimingObserverError: string | null;
    eventTimingEntries: EventTimingEntrySnapshot[];
    eventTimingObserver: PerformanceObserver | null;
  };
  const state = (window as Window & { __meetShieldPerformanceBaseline?: EventObserverState })
    .__meetShieldPerformanceBaseline;

  state?.eventTimingObserver?.takeRecords().forEach((entry) => {
    const event = entry as PerformanceEventTiming;
    state.eventTimingEntries.push({
      name: event.name,
      startTime: event.startTime,
      duration: event.duration,
      processingStart: event.processingStart,
      processingEnd: event.processingEnd,
      interactionId: event.interactionId,
    });
  });
  const endTime = performance.now();

  return {
    apiSupported: state?.eventTimingApiSupported ?? false,
    observerEnabled: state?.eventTimingObserverEnabled ?? false,
    durationThresholdMs: state?.eventTimingDurationThresholdMs ?? null,
    observerError: state?.eventTimingObserverError ?? null,
    entries:
      state?.eventTimingEntries.filter(
        (entry) => entry.startTime >= startTime && entry.startTime <= endTime,
      ) ?? [],
  };
}

async function waitForSplashToHide(page: Page): Promise<SplashMeasurement> {
  const splash = page.getByText("Initializing forensic vault");
  const splashVisibleAfterContentReady = await splash.isVisible();
  const splashWaitStartedAt = performance.now();
  if (splashVisibleAfterContentReady) {
    await splash.waitFor({ state: "hidden", timeout: 60_000 });
  }
  return {
    splashVisibleAfterContentReady,
    splashWaitMs: round(performance.now() - splashWaitStartedAt),
  };
}

function assertReadOnlyFixture(
  backend: Awaited<ReturnType<typeof installSimulatedSupabase>> | null,
  anonymousRequests: string[],
): void {
  expect(
    anonymousRequests.every((entry) =>
      ["GET", "HEAD", "OPTIONS"].includes(entry.split(" ")[0] ?? ""),
    ),
  ).toBe(true);

  if (backend) {
    expect(backend.cases).toHaveLength(25);
    expect(backend.unexpectedRequests).toEqual([]);
    expect(
      backend.mockedRequests.every(({ method }) => ["GET", "HEAD", "OPTIONS"].includes(method)),
    ).toBe(true);
  }
}

function initializePerformanceObservers(durationThresholdMs: number): void {
  const supportedEntries = PerformanceObserver.supportedEntryTypes ?? [];
  const state = {
    lcpSupported: supportedEntries.includes("largest-contentful-paint"),
    layoutShiftSupported: supportedEntries.includes("layout-shift"),
    longTaskSupported: supportedEntries.includes("longtask"),
    eventTimingApiSupported: supportedEntries.includes("event"),
    eventTimingObserverEnabled: false,
    eventTimingDurationThresholdMs: null as number | null,
    eventTimingObserverError: null as string | null,
    eventTimingEntries: [] as EventTimingEntrySnapshot[],
    eventTimingObserver: null as PerformanceObserver | null,
    lcpMs: null as number | null,
    cls: 0,
    longTaskDurations: [] as number[],
    splashStartedAt: null as number | null,
    splashRemovedAt: null as number | null,
  };

  Object.defineProperty(window, "__meetShieldPerformanceBaseline", {
    value: state,
    configurable: true,
  });

  if (state.lcpSupported) {
    new PerformanceObserver((entries) => {
      for (const entry of entries.getEntries()) {
        state.lcpMs = entry.startTime;
      }
    }).observe({ type: "largest-contentful-paint", buffered: true });
  }

  if (state.layoutShiftSupported) {
    new PerformanceObserver((entries) => {
      for (const entry of entries.getEntries()) {
        const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
        if (!shift.hadRecentInput) {
          state.cls += shift.value;
        }
      }
    }).observe({ type: "layout-shift", buffered: true });
  }

  if (state.longTaskSupported) {
    new PerformanceObserver((entries) => {
      for (const entry of entries.getEntries()) {
        state.longTaskDurations.push(entry.duration);
      }
    }).observe({ type: "longtask", buffered: true });
  }

  if (state.eventTimingApiSupported) {
    const observer = new PerformanceObserver((entries) => {
      for (const entry of entries.getEntries()) {
        const event = entry as PerformanceEventTiming;
        state.eventTimingEntries.push({
          name: event.name,
          startTime: event.startTime,
          duration: event.duration,
          processingStart: event.processingStart,
          processingEnd: event.processingEnd,
          interactionId: event.interactionId,
        });
      }
    });

    try {
      observer.observe({
        type: "event",
        buffered: true,
        durationThreshold: durationThresholdMs,
      });
      state.eventTimingObserverEnabled = true;
      state.eventTimingDurationThresholdMs = durationThresholdMs;
      state.eventTimingObserver = observer;
    } catch (error) {
      state.eventTimingObserverError =
        error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      observer.disconnect();
    }
  }

  const recordSplashChange = () => {
    const text = document.body?.textContent ?? document.documentElement?.textContent ?? "";
    const hasSplash = text.includes("Initializing forensic vault");
    if (hasSplash && state.splashStartedAt === null) {
      state.splashStartedAt = performance.now();
    } else if (!hasSplash && state.splashStartedAt !== null && state.splashRemovedAt === null) {
      state.splashRemovedAt = performance.now();
    }
  };

  const observeSplash = () => {
    if (!document.documentElement) return;
    new MutationObserver(recordSplashChange).observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
    recordSplashChange();
  };
  if (document.documentElement) observeSplash();
  else document.addEventListener("DOMContentLoaded", observeSplash, { once: true });
}

function readPerformanceMetrics() {
  type ObserverState = {
    lcpSupported: boolean;
    layoutShiftSupported: boolean;
    longTaskSupported: boolean;
    lcpMs: number | null;
    cls: number;
    longTaskDurations: number[];
    splashStartedAt: number | null;
    splashRemovedAt: number | null;
  };

  const state = (window as Window & { __meetShieldPerformanceBaseline?: ObserverState })
    .__meetShieldPerformanceBaseline;
  const navigation = performance.getEntriesByType("navigation")[0] as
    PerformanceNavigationTiming | undefined;
  const resources = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
  const sameOriginResources = resources.filter(
    (resource) => new URL(resource.name).origin === location.origin,
  );
  const sameOriginScripts = sameOriginResources.filter(
    (resource) =>
      resource.initiatorType === "script" ||
      /\.m?js(?:$|\?)/i.test(new URL(resource.name).pathname),
  );
  const roundToHundredth = (value: number): number => Math.round(value * 100) / 100;
  const difference = (end: number | undefined, start: number | undefined): number | null =>
    end === undefined || start === undefined || end <= 0 ? null : roundToHundredth(end - start);
  const finite = (value: number | undefined): number | null =>
    value !== undefined && Number.isFinite(value) ? roundToHundredth(value) : null;
  const longTasks = state?.longTaskDurations ?? [];
  const fcpMs = finite(
    performance.getEntriesByType("paint").find((entry) => entry.name === "first-contentful-paint")
      ?.startTime,
  );

  return {
    documentTtfbMs: difference(navigation?.responseStart, navigation?.requestStart),
    documentDownloadMs: difference(navigation?.responseEnd, navigation?.responseStart),
    domContentLoadedMs: finite(navigation?.domContentLoadedEventEnd),
    loadEventMs: finite(navigation?.loadEventEnd),
    fcpMs,
    lcpMs: state?.lcpSupported ? finite(state.lcpMs ?? undefined) : null,
    cls: state?.layoutShiftSupported ? roundToHundredth(state.cls) : null,
    splashDurationMs:
      state?.splashStartedAt !== null &&
      state?.splashStartedAt !== undefined &&
      state.splashRemovedAt !== null
        ? roundToHundredth(state.splashRemovedAt - state.splashStartedAt)
        : null,
    metricSupport: {
      fcp: fcpMs !== null,
      lcp: state?.lcpSupported ?? false,
      cls: state?.layoutShiftSupported ?? false,
      longTasks: state?.longTaskSupported ?? false,
    },
    longTasks: {
      supported: state?.longTaskSupported ?? false,
      count: state?.longTaskSupported ? longTasks.length : null,
      totalMs: state?.longTaskSupported
        ? roundToHundredth(longTasks.reduce((sum, value) => sum + value, 0))
        : null,
      maxMs: state?.longTaskSupported ? finite(Math.max(0, ...longTasks)) : null,
    },
    resources: {
      sameOriginCount: sameOriginResources.length,
      sameOriginScriptCount: sameOriginScripts.length,
      sameOriginTransferBytes: sameOriginResources.reduce(
        (sum, resource) => sum + resource.transferSize,
        0,
      ),
      sameOriginScriptTransferBytes: sameOriginScripts.reduce(
        (sum, resource) => sum + resource.transferSize,
        0,
      ),
      externalCount: resources.length - sameOriginResources.length,
      scriptLoadDurationTotalMs: roundToHundredth(
        sameOriginScripts.reduce((sum, resource) => sum + resource.duration, 0),
      ),
    },
  };
}

function readLayoutMetrics() {
  const viewportClientWidth = document.documentElement.clientWidth;
  const documentScrollWidth = document.documentElement.scrollWidth;

  return {
    viewportClientWidth,
    documentScrollWidth,
    horizontalOverflowPx: documentScrollWidth - viewportClientWidth,
  };
}

function summarizeBaseline(baseline: RouteBaseline) {
  const summarizeNavigations = (samples: NavigationSample[]) => ({
    pageGotoMs: distribution(samples.map((sample) => sample.pageGotoMs)),
    contentReadyWallMs: distribution(samples.map((sample) => sample.contentReadyWallMs)),
    documentTtfbMs: distribution(samples.map((sample) => sample.documentTtfbMs)),
    documentDownloadMs: distribution(samples.map((sample) => sample.documentDownloadMs)),
    domContentLoadedMs: distribution(samples.map((sample) => sample.domContentLoadedMs)),
    loadEventMs: distribution(samples.map((sample) => sample.loadEventMs)),
    fcpMs: distribution(samples.map((sample) => sample.fcpMs)),
    lcpMs: distribution(samples.map((sample) => sample.lcpMs)),
    cls: distribution(samples.map((sample) => sample.cls)),
    longTaskCount: distribution(samples.map((sample) => sample.longTasks.count)),
    longTaskTotalMs: distribution(samples.map((sample) => sample.longTasks.totalMs)),
    sameOriginResourceCount: distribution(
      samples.map((sample) => sample.resources.sameOriginCount),
    ),
    sameOriginScriptCount: distribution(
      samples.map((sample) => sample.resources.sameOriginScriptCount),
    ),
    sameOriginTransferBytes: distribution(
      samples.map((sample) => sample.resources.sameOriginTransferBytes),
    ),
    sameOriginScriptTransferBytes: distribution(
      samples.map((sample) => sample.resources.sameOriginScriptTransferBytes),
    ),
    horizontalOverflowPx: distribution(samples.map((sample) => sample.layout.horizontalOverflowPx)),
  });

  const interactionGroups = [
    ...new Set(baseline.interactions.map((sample) => `${sample.measurementSet}:${sample.kind}`)),
  ];
  const interactionPhases = ["freshContext", "sameContextRepeat"] as const;

  return {
    route: baseline.route,
    viewport: {
      id: baseline.viewport.id,
      width: baseline.viewport.width,
      height: baseline.viewport.height,
    },
    freshContext: summarizeNavigations(baseline.freshContext),
    sameContextRepeat: summarizeNavigations(baseline.sameContextRepeat),
    interactionsByPhase: Object.fromEntries(
      interactionPhases.map((phase) => [
        phase,
        Object.fromEntries(
          interactionGroups.map((group) => {
            const [measurementSet, kind] = group.split(":");
            return [
              group,
              distribution(
                baseline.interactions
                  .filter(
                    (sample) =>
                      sample.phase === phase &&
                      sample.measurementSet === measurementSet &&
                      sample.kind === kind,
                  )
                  .map((sample) => sample.completionMs),
              ),
            ];
          }),
        ),
      ]),
    ),
  };
}

function summarizeEventTiming(samples: InteractionSample[]) {
  const phases = ["freshContext", "sameContextRepeat"] as const;
  const summarizeSamples = (phaseSamples: InteractionSample[]) => {
    const measurementSets = ["phaseMatched", "workflowSweep", "viewportSupplement"] as const;
    const statuses = [...new Set(phaseSamples.map((sample) => sample.eventTiming.status))];

    return {
      sampleCount: phaseSamples.length,
      apiSupportedSampleCount: phaseSamples.filter((sample) => sample.eventTiming.apiSupported)
        .length,
      observerEnabledSampleCount: phaseSamples.filter(
        (sample) => sample.eventTiming.observerEnabled,
      ).length,
      invalidEntryCount: phaseSamples.reduce(
        (total, sample) => total + sample.eventTiming.invalidEntryCount,
        0,
      ),
      statuses: Object.fromEntries(
        statuses.map((status) => [
          status,
          phaseSamples.filter((sample) => sample.eventTiming.status === status).length,
        ]),
      ),
      entriesPerSample: distribution(
        phaseSamples.map((sample) => sample.eventTiming.validEntryCount),
      ),
      interactionGroupsPerSample: distribution(
        phaseSamples.map((sample) => sample.eventTiming.interactionGroups.length),
      ),
      maxEventDurationMs: distribution(
        phaseSamples.flatMap((sample) =>
          sample.eventTiming.interactionGroups.map((group) => group.maxEventDurationMs),
        ),
      ),
      measurementSets: Object.fromEntries(
        measurementSets.map((measurementSet) => {
          const setSamples = phaseSamples.filter(
            (sample) => sample.measurementSet === measurementSet,
          );
          return [
            measurementSet,
            {
              sampleCount: setSamples.length,
              eventEntryCount: setSamples.reduce(
                (total, sample) => total + sample.eventTiming.validEntryCount,
                0,
              ),
              invalidEntryCount: setSamples.reduce(
                (total, sample) => total + sample.eventTiming.invalidEntryCount,
                0,
              ),
              interactionGroupCount: setSamples.reduce(
                (total, sample) => total + sample.eventTiming.interactionGroups.length,
                0,
              ),
            },
          ];
        }),
      ),
    };
  };

  return {
    eventTimingDurationThresholdMs: eventTimingThresholdMs,
    thresholdSemantics:
      "The Event Timing API omits entries below durationThreshold; an empty sample means no qualifying events were observed, not zero latency.",
    interactionGrouping:
      "Only positive interactionId values are grouped; zero IDs remain valid ungrouped event entries.",
    groupDurationSemantics:
      "Each laboratory interaction observation is the maximum duration among its captured threshold-qualified event entries; it is not field INP.",
    sampleCount: samples.length,
    fieldInp: {
      computed: false,
      status: "not-derived-from-laboratory-samples",
      observedInteractionGroupCount: samples.reduce(
        (total, sample) => total + sample.eventTiming.interactionGroups.length,
        0,
      ),
      reason:
        "Controlled interactions are threshold-filtered and do not form a representative field-user INP population; no percentile or field INP is inferred.",
    },
    phases: Object.fromEntries(
      phases.map((phase) => [
        phase,
        summarizeSamples(samples.filter((sample) => sample.phase === phase)),
      ]),
    ),
  };
}

function summarizeSplash(samples: NavigationSample[]) {
  return {
    visibleAfterContentReadyCount: samples.filter((sample) => sample.splashVisibleAfterContentReady)
      .length,
    sampleCount: samples.length,
    additionalWaitMs: distribution(samples.map((sample) => sample.splashWaitMs)),
    visualDurationMs: distribution(samples.map((sample) => sample.splashDurationMs)),
  };
}

function distribution(values: readonly (number | null)[]) {
  const sorted = values
    .filter((value): value is number => value !== null && Number.isFinite(value))
    .sort((left, right) => left - right);

  if (sorted.length === 0) {
    return { n: 0, min: null, median: null, max: null };
  }

  const middle = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 0
      ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
      : (sorted[middle] ?? 0);

  return {
    n: sorted.length,
    min: round(sorted[0] ?? 0),
    median: round(median),
    max: round(sorted[sorted.length - 1] ?? 0),
  };
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
