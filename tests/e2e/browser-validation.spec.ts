import { expect, test } from "@playwright/test";

import { installSimulatedSupabase, supabaseOrigin } from "./simulated-supabase";

test("public landing route renders and does not overflow", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/MeetShield/i);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator('link[rel="icon"][type="image/png"]')).toHaveAttribute(
    "href",
    "/meetshield-favicon.png",
  );
  await expect(page.locator('link[rel="icon"][sizes="any"]')).toHaveAttribute(
    "href",
    "/favicon.ico",
  );
  const faviconMask = await page.evaluate(async () => {
    const response = await fetch("/meetshield-favicon.png");
    const image = await createImageBitmap(await response.blob());
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Unable to inspect favicon pixels");
    context.drawImage(image, 0, 0);
    return {
      width: image.width,
      cornerAlpha: context.getImageData(0, 0, 1, 1).data[3],
      centerAlpha: context.getImageData(image.width / 2, image.height / 2, 1, 1).data[3],
    };
  });
  expect(faviconMask.width).toBe(384);
  expect(faviconMask.cornerAlpha).toBe(0);
  expect(faviconMask.centerAlpha).toBeGreaterThan(0);
  const brandLogo = page.locator('header a[href="/"] img[src="/meetshield-logo.png"]');
  await expect(brandLogo).toBeVisible();
  await expect(brandLogo).toHaveJSProperty("naturalWidth", 384);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});

test("auth branding follows the logo palette in light and dark themes", async ({ page }) => {
  await page.goto("/auth", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("main")).toBeVisible();
  await expect(page.getByText("Initializing forensic vault")).toBeHidden({ timeout: 30_000 });

  const getColors = () =>
    page.locator(".auth-screen").evaluate((screen) => {
      const style = getComputedStyle(screen);
      const panel = screen.querySelector(".auth-brand-panel");
      if (!panel) throw new Error("Auth branding panel was not rendered");
      return {
        primary: style.getPropertyValue("--primary").trim(),
        authLink: style.getPropertyValue("--auth-link").trim(),
        background: style.backgroundColor,
        brandPanel: getComputedStyle(panel).backgroundColor,
      };
    });

  const setTheme = async (theme: "Light theme" | "Dark theme") => {
    await page.getByRole("button", { name: /Theme:/ }).click();
    await page.getByRole("menuitemradio", { name: theme }).click();
    await expect(page.locator("html")).toHaveClass(
      new RegExp(theme === "Dark theme" ? "dark" : "light"),
    );
  };

  await setTheme("Dark theme");
  const darkColors = await getColors();
  expect(darkColors.primary).toContain("198");
  expect(darkColors.authLink).toBe(darkColors.primary);

  await setTheme("Light theme");
  const lightColors = await getColors();
  expect(lightColors.primary).toContain("198");
  expect(lightColors.authLink).toBe(lightColors.primary);
  expect(lightColors.background).not.toBe(darkColors.background);
  expect(lightColors.brandPanel).not.toBe(darkColors.brandPanel);
});

test("Spanish dark mode remains usable at 375px and 768px", async ({ page }) => {
  await installSimulatedSupabase(page, "es");
  await page.addInitScript(() => {
    localStorage.setItem("meetshield.theme", "dark");
    localStorage.setItem("meetshield.publicLanguage", "es");
  });

  for (const viewport of [
    { width: 375, height: 800 },
    { width: 768, height: 800 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto("/cases", { waitUntil: "domcontentloaded" });
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect(page.getByRole("heading", { name: "Expedientes" })).toBeVisible({
      timeout: 30_000,
    });

    const navigationName = viewport.width < 768 ? "Navegación móvil" : "Navegación principal";
    await expect(
      page.getByRole("navigation", { name: navigationName }).getByRole("link", {
        name: "Expedientes",
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("searchbox", { name: "Buscar títulos de expedientes" }),
    ).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(
      overflow,
      `Spanish dark case inventory overflow at ${viewport.width}px`,
    ).toBeLessThanOrEqual(1);
  }
});

const publicLocales = [
  {
    language: "en",
    loginLabel: "Log In",
    resetHeading: "Reset your password",
    languageLabel: "Choose language",
    languageOption: "English (US)",
  },
  {
    language: "es",
    loginLabel: "Iniciar sesión",
    resetHeading: "Restablecer la contraseña",
    languageLabel: "Elegir idioma",
    languageOption: "Español",
  },
] as const;

for (const locale of publicLocales) {
  test(`localizes public landing and auth navigation in ${locale.language}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.route("**/auth/v1/user", async (route) => {
      await route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ code: "session_not_found", message: "Auth session missing" }),
      });
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("button", { name: "Choose language" })).toBeVisible({
      timeout: 30_000,
    });
    if (locale.language !== "en") {
      await page.getByRole("button", { name: "Choose language" }).click();
      await expect(page.getByRole("menuitemradio")).toHaveCount(2);
      await page.getByRole("menuitemradio", { name: locale.languageOption }).click();
      await expect
        .poll(() => page.evaluate(() => localStorage.getItem("meetshield.publicLanguage")))
        .toBe(locale.language);
    }
    await expect(page.locator("html")).toHaveAttribute("lang", locale.language, {
      timeout: 30_000,
    });
    await expect(page).toHaveTitle("MeetShield");
    await expect(page.getByRole("button", { name: locale.languageLabel })).toBeVisible();

    await page.goto("/auth", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("main")).toBeVisible({ timeout: 30_000 });
    await expect(
      page.locator('section.auth-brand-panel img[src="/meetshield-logo.png"]'),
    ).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", locale.language, {
      timeout: 30_000,
    });
    await expect(page.getByRole("button", { name: locale.loginLabel })).toBeVisible();

    await page.goto("/forgot-password", { waitUntil: "domcontentloaded" });
    await expect(page.locator("html")).toHaveAttribute("lang", locale.language);
    await expect(page.getByRole("heading", { name: locale.resetHeading })).toBeVisible();
    await expect(page.locator('section img[src="/meetshield-logo.png"]')).toBeVisible();

    await page.setViewportSize({ width: 320, height: 740 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `${locale.language} public/auth overflow at 320px`).toBeLessThanOrEqual(1);
  });
}

test("migrates removed saved public languages to English across public auth routes", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("meetshield.publicLanguage", "fr");
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("meetshield.publicLanguage")))
    .toBe("en");
  await expect(page.getByRole("button", { name: "Choose language" })).toBeVisible();

  await page.goto("/auth", { waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("button", { name: "Log In" })).toBeVisible();

  await page.goto("/forgot-password", { waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
});

test("auth route exposes only email and Google and callback handles denial", async ({ page }) => {
  await page.goto("/auth", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Initializing forensic vault")).toBeHidden({ timeout: 30_000 });
  await expect(page.getByRole("main")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  await expect(
    page.locator('section.auth-brand-panel img[src="/meetshield-logo.png"]'),
  ).toBeVisible();
  await expect(page.getByText(/Lovable/i)).not.toBeVisible();
  await expect(page.getByLabel("Email address")).toBeVisible();
  await expect(page.getByLabel("Password")).toBeVisible();

  await page.goto("/auth/callback?error=access_denied&error_description=User+cancelled", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.getByText("Initializing forensic vault")).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('section img[src="/meetshield-logo.png"]')).toBeVisible();
  await expect(page.getByRole("alert")).toContainText(/cancelled|denied/i, { timeout: 15_000 });
});

test("auth route recovers cleanly when a stored session is rejected", async ({ page }) => {
  await installSimulatedSupabase(page);
  const authUserRequests: string[] = [];
  await page.route("**/auth/v1/user", async (route) => {
    const request = route.request();
    const headers = {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, OPTIONS",
      "access-control-allow-headers": "apikey, authorization, x-client-info",
      "content-type": "application/json",
    };
    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers });
      return;
    }

    authUserRequests.push(request.method());
    await route.fulfill({
      status: 401,
      headers,
      body: JSON.stringify({ code: "session_not_found", message: "Auth session missing" }),
    });
  });

  await page.goto("/auth", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Initializing forensic vault")).toBeHidden({ timeout: 30_000 });
  await expect(page.getByRole("main")).toBeVisible({ timeout: 30_000 });
  expect(authUserRequests).toContain("GET");
  await expect(page).toHaveURL(/\/auth$/);
  await expect(page.getByLabel("Email address")).toBeVisible();
});

test("theme menu supports keyboard navigation, Escape/outside close and persistence", async ({
  page,
}) => {
  await page.goto("/auth", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Initializing forensic vault")).toBeHidden({ timeout: 30_000 });
  const trigger = page.getByRole("button", { name: /Theme:/i });
  await expect(trigger).toBeVisible({ timeout: 30_000 });
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(page.getByRole("menuitemradio", { name: "Light theme" })).toBeVisible();
  await expect(page.getByRole("menuitemradio", { name: "Dark theme" })).toBeVisible();
  await expect(page.getByRole("menuitemradio", { name: "Device default" })).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).not.toBeVisible();
  await expect(trigger).toBeFocused();

  await trigger.click();
  await page.mouse.click(1, 1);
  await expect(page.getByRole("menu")).not.toBeVisible();

  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitemradio", { name: "Light theme" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitemradio", { name: "Dark theme" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("meetshield.theme")))
    .toBe("dark");
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
});

test("authenticated routes fail closed to auth without a session", async ({ page }) => {
  await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/auth$/, { timeout: 30_000 });
  await expect(page.getByRole("main")).toBeVisible({ timeout: 30_000 });
});

for (const [width, height] of [
  [320, 740],
  [375, 812],
  [375, 800],
  [768, 1024],
  [768, 800],
  [1280, 800],
] as const) {
  test(`responsive public layout at ${width}x${height}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText("Initializing forensic vault")).toBeHidden({ timeout: 30_000 });
    const brandLogo = page.locator('header a[href="/"] img[src="/meetshield-logo.png"]');
    await expect(brandLogo).toBeVisible();
    await expect(brandLogo).toHaveJSProperty("naturalWidth", 384);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);

    if (width < 1024) {
      const menuButton = page.getByRole("button", { name: "Open navigation menu" });
      await expect(menuButton).toBeVisible();
      await menuButton.focus();
      await page.keyboard.press("Enter");

      const mobileNavigation = page.getByRole("navigation", {
        name: "Mobile landing navigation",
      });
      await expect(mobileNavigation).toBeVisible();
      await page.keyboard.press("Tab");
      await expect(mobileNavigation.getByRole("link", { name: "Trust" })).toBeFocused();

      const expandedOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(expandedOverflow).toBeLessThanOrEqual(1);
      await mobileNavigation.getByRole("link", { name: "Features" }).click();
      await expect(page).toHaveURL(/#features$/);
      await expect(page.locator("#features")).toBeInViewport();
    } else {
      const desktopNavigation = page.getByRole("navigation", { name: "Landing navigation" });
      await expect(desktopNavigation).toBeVisible();
      await desktopNavigation.getByRole("link", { name: "Features" }).click();
      await expect(page).toHaveURL(/#features$/);
      await expect(page.locator("#features")).toBeInViewport();
    }
  });
}

test("public and auth pages emit no unexpected remote-media or media POST traffic", async ({
  page,
}) => {
  const unexpected: string[] = [];
  page.on("request", (request) => {
    const method = request.method();
    const url = request.url();
    if (method === "POST" && /(\.mp4|\.webm|\.mov|\.wav|faces|audio|media)/i.test(url)) {
      unexpected.push(`${method} ${url}`);
    }
  });
  await page.goto("/");
  await page.goto("/auth");
  await page.waitForTimeout(250);
  expect(unexpected).toEqual([]);
});

test("CSP/device validation records headers and browser violations honestly", async ({ page }) => {
  const response = await page.goto("/");
  const csp = response?.headers()["content-security-policy"] ?? null;
  const violations: string[] = [];
  const hydrationWarnings: string[] = [];
  page.on("console", (message) => {
    if (/content security policy|csp/i.test(message.text())) violations.push(message.text());
    if (/hydrated but some attributes/i.test(message.text()))
      hydrationWarnings.push(message.text());
  });
  await page.reload();
  await page.waitForTimeout(250);

  expect(violations).toEqual([]);
  expect(hydrationWarnings).toEqual([]);
  expect(csp === null || csp.includes("default-src")).toBe(true);
  const connectSource = csp
    ?.split(";")
    .find((directive) => directive.trim().startsWith("connect-src"));
  if (connectSource) expect(connectSource).toContain(supabaseOrigin);
});

test("enforces MeetShield-only landing title and Page | MeetShield on other routes", async ({
  page,
}) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveTitle("MeetShield");

  await page.goto("/auth", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveTitle("Login | MeetShield");

  await page.goto("/auth?mode=signup", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveTitle("Sign Up | MeetShield");

  await page.goto("/forgot-password", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveTitle("Forgot Password | MeetShield");

  await page.goto("/nonexistent-route-check", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveTitle("Page Not Found | MeetShield");
});

test("reveals landing services and features dynamically on scroll and retains visibility", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Initializing forensic vault")).toBeHidden({ timeout: 30_000 });

  await page.locator("#services").scrollIntoViewIfNeeded();
  await expect
    .poll(() => page.locator("#services .reveal-section.is-visible").count())
    .toBeGreaterThanOrEqual(3);

  await page.locator("#features").scrollIntoViewIfNeeded();
  await expect
    .poll(() => page.locator("#features .reveal-section.is-visible").count())
    .toBeGreaterThanOrEqual(6);

  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await expect(page.locator("#services .reveal-section.is-visible")).toHaveCount(4);
  await expect(page.locator("#features .reveal-section.is-visible")).toHaveCount(7);
});

test("unifies teal accent palette across Login and Signup in dark and light themes", async ({
  page,
}) => {
  await page.goto("/auth", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Initializing forensic vault")).toBeHidden({ timeout: 30_000 });

  const loginButton = page.getByRole("button", { name: "Log In" });
  const googleButton = page.getByRole("button", { name: "Continue with Google" });
  const brandPanel = page.locator(".auth-brand-panel");
  await expect(loginButton).toBeVisible();
  await expect(brandPanel).toBeVisible();
  await expect(brandPanel).toHaveCSS("background-color", "oklch(0.145 0.022 255)");

  const darkColors = await Promise.all([
    loginButton.evaluate((el) => getComputedStyle(el).backgroundColor),
    googleButton.evaluate((el) => getComputedStyle(el).backgroundColor),
  ]);
  expect(darkColors[0]).toBe("oklch(0.78 0.14 198)");
  expect(darkColors[1]).toBe("oklch(0.185 0.018 235)");

  await page.getByRole("button", { name: /Theme:/i }).click();
  await page.getByRole("menuitemradio", { name: "Light theme" }).click();
  await expect(page.locator("html")).toHaveClass(/light/);

  const lightPrimary = await loginButton.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(lightPrimary).toBe("oklch(0.5 0.13 198)");

  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveTitle("Sign Up | MeetShield");
  await page.mouse.move(0, 0);
  await expect(page.getByRole("button", { name: "Sign Up" })).toHaveCSS(
    "background-color",
    "oklch(0.5 0.13 198)",
  );
});

test("application scroll containers stay scrollable without visible scrollbars", async ({
  page,
}) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const scrollbarMetrics = await page.evaluate(() => {
    const rootStyle = getComputedStyle(document.documentElement);
    const bodyStyle = getComputedStyle(document.body);
    return {
      rootScrollbar: rootStyle.scrollbarWidth,
      bodyScrollbar: bodyStyle.scrollbarWidth,
      documentScrollable: document.documentElement.scrollHeight > window.innerHeight,
      documentScrollBefore: window.scrollY,
    };
  });
  expect(scrollbarMetrics.rootScrollbar).toBe("none");
  expect(scrollbarMetrics.bodyScrollbar).toBe("none");

  await page.evaluate(() => window.scrollTo({ top: 320, behavior: "instant" }));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
});

test("respects reduced-motion preference without changing default motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/", { waitUntil: "domcontentloaded" });

  const readMotionStyles = () =>
    page.evaluate(() => {
      const probe = document.createElement("div");
      probe.className = "animate-spin transition-all duration-200";
      document.body.append(probe);

      const style = getComputedStyle(probe);
      const result = {
        animationDuration: style.animationDuration,
        animationIterationCount: style.animationIterationCount,
        transitionDuration: style.transitionDuration,
        scrollBehavior: getComputedStyle(document.documentElement).scrollBehavior,
      };
      probe.remove();
      return result;
    });

  const defaultMotion = await readMotionStyles();
  expect(defaultMotion.scrollBehavior).toBe("smooth");
  expect(defaultMotion.animationIterationCount).toBe("infinite");
  expect(Number.parseFloat(defaultMotion.animationDuration)).toBeGreaterThan(0.001);
  expect(Number.parseFloat(defaultMotion.transitionDuration)).toBeGreaterThan(0.001);

  await page.emulateMedia({ reducedMotion: "reduce" });
  const reducedMotion = await readMotionStyles();
  expect(reducedMotion.scrollBehavior).toBe("auto");
  expect(reducedMotion.animationIterationCount).toBe("1");
  expect(Number.parseFloat(reducedMotion.animationDuration)).toBeLessThanOrEqual(0.001);
  expect(Number.parseFloat(reducedMotion.transitionDuration)).toBeLessThanOrEqual(0.001);
});
