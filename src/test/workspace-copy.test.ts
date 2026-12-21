import { describe, expect, it } from "vitest";

import { SUPPORTED_LANGUAGES } from "@/lib/preferences";
import { getRoleMeta } from "@/lib/rbac";
import {
  getLocalizedCaseStatusLabel,
  getLocalizedRetentionPolicyLabel,
  getLocalizedRoleMeta,
  workspaceText,
} from "@/lib/workspace-copy";

const languages = SUPPORTED_LANGUAGES;

describe("localized Workspace copy", () => {
  it("provides complete localized shell and avatar-crop messages", () => {
    for (const language of languages) {
      expect(workspaceText(language, "Main navigation")).toBeTruthy();
      expect(workspaceText(language, "Account settings")).toBeTruthy();
      expect(
        workspaceText(language, "Horizontal position {x}, vertical position {y}.", {
          x: "12",
          y: "-4",
        }),
      ).not.toMatch(/\{[xy]\}/);
      expect(workspaceText(language, "Upload & crop avatar")).toBeTruthy();
      expect(workspaceText(language, "Avatar crop zoom")).toBeTruthy();
    }

    expect(workspaceText("es", "Account settings")).toBe("Configuración de la cuenta");
  });

  it("localizes role display metadata without changing authorization identifiers", () => {
    const role = getLocalizedRoleMeta("REVIEWER", "es");

    expect(role.permissions).toEqual(getRoleMeta("REVIEWER").permissions);
    expect(role.label).toBe("Revisor");
    expect(role.description).not.toContain("Evaluates forensic dossiers");
  });

  it("provides complete localized case and retention inventory copy with interpolated values", () => {
    for (const language of languages) {
      expect(workspaceText(language, "Case Files page title")).toBeTruthy();
      expect(workspaceText(language, "Case Retention Inventory")).toBeTruthy();
      expect(workspaceText(language, "Could not load retention inventory")).toBeTruthy();
      expect(workspaceText(language, "Retry")).toBeTruthy();
      expect(getLocalizedCaseStatusLabel("PENDING_REVIEW", language)).toBeTruthy();
      expect(getLocalizedRetentionPolicyLabel("LEGAL_HOLD", language)).toBeTruthy();

      const count = workspaceText(language, "{count} cases found", { count: "12" });
      expect(count).toContain("12");
      expect(count).not.toContain("{count}");
      const date = workspaceText(language, "Expires {date}", { date: "Jan 12, 2026" });
      expect(date).toContain("Jan 12, 2026");
      expect(date).not.toContain("{date}");
    }

    expect(getLocalizedCaseStatusLabel("PENDING_REVIEW", "es")).toBe("Pendiente de revisión");
    expect(workspaceText("es", "Case Files page title")).toBe("Expedientes");
  });

  it("provides complete localized case-detail and Evidence Review copy", () => {
    for (const language of languages) {
      expect(workspaceText(language, "Case Record")).toBeTruthy();
      expect(workspaceText(language, "Edit case file")).toBeTruthy();
      expect(workspaceText(language, "Evidence Review & Explainability")).toBeTruthy();
      expect(workspaceText(language, "Human review boundary")).toBeTruthy();
      expect(workspaceText(language, "Conservative fusion result (EVIDENCE_FUSION)")).toBeTruthy();
      expect(workspaceText(language, "No evidence bundle loaded")).toBeTruthy();
      expect(workspaceText(language, "Search evidence records")).toBeTruthy();
      expect(
        workspaceText(language, "Search evidence by ID, metric, or quality reason"),
      ).toBeTruthy();
      expect(workspaceText(language, "Search evidence")).toBeTruthy();
      expect(workspaceText(language, "Clear search")).toBeTruthy();
      expect(
        workspaceText(language, "Locate record {id} in timeline", { id: "evidence-001" }),
      ).not.toContain("{id}");
      expect(workspaceText(language, "Selected in Inspector")).toBeTruthy();
      expect(
        workspaceText(language, "Source clock: {clockId}; origin: {origin}", {
          clockId: "video-clock",
          origin: "HTML_MEDIA_TIMELINE",
        }),
      ).not.toContain("{clockId}");
      expect(
        workspaceText(
          language,
          "Located {id} among unplaced observations; actual timestamp unavailable, no timeline position inferred.",
          {
            id: "evidence-001",
          },
        ),
      ).not.toContain("{id}");
      expect(
        workspaceText(
          language,
          "Opened evidence {id} in the Inspector; cleared incompatible filters: {filters}.",
          { id: "evidence-001", filters: "search filter" },
        ),
      ).not.toContain("{filters}");
      expect(
        workspaceText(language, "No evidence records match your search and filters."),
      ).toBeTruthy();
      expect(workspaceText(language, "Spatial ROI stability")).toBeTruthy();
      expect(workspaceText(language, "Spatial sample coverage")).toBeTruthy();
      expect(
        workspaceText(
          language,
          "Normalized face-box geometry; no motion-cause or identity inference",
        ),
      ).toBeTruthy();
      expect(
        workspaceText(language, "Rule Traces & Explainability ({count})", { count: 3 }),
      ).toContain("3");
      expect(workspaceText(language, "Details for {id}", { id: "evidence-001" })).not.toContain(
        "{id}",
      );
    }

    expect(workspaceText("es", "Evidence review unavailable")).toBe(
      "Revisión de evidencias no disponible",
    );
    expect(workspaceText("es", "Conservative fusion result (EVIDENCE_FUSION)")).toBe(
      "Resultado de fusión conservadora (EVIDENCE_FUSION)",
    );
    expect(workspaceText("es", "Search evidence records")).toBe("Buscar registros de evidencias");
    expect(workspaceText("es", "Clear search")).toBe("Borrar búsqueda");
    expect(workspaceText("es", "Locate in timeline")).toBe("Ubicar en la cronología");
    expect(workspaceText("es", "Selected in Inspector")).toBe("Seleccionado en el inspector");
    expect(workspaceText("es", "Abstention rationale")).toBe("Justificación de la abstención");
    expect(workspaceText("es", "Spatial ROI stability")).toBe("Estabilidad espacial de la ROI");
  });

  it("provides complete localized retained-media, review-decision, and analyzer copy", () => {
    for (const language of languages) {
      expect(workspaceText(language, "Retention Metadata Snapshot")).toBeTruthy();
      expect(workspaceText(language, "Stored policy value")).toBeTruthy();
      expect(workspaceText(language, "Purge retained evidence media?")).toBeTruthy();
      expect(workspaceText(language, "Record Human Disposition")).toBeTruthy();
      expect(workspaceText(language, "Stored Decision Snapshot ({count})", { count: 2 })).toContain(
        "2",
      );
      expect(workspaceText(language, "On-Device Signal Sampler")).toBeTruthy();
      expect(workspaceText(language, "Analyze local media")).toBeTruthy();
      expect(workspaceText(language, "Cancel analysis")).toBeTruthy();
      expect(workspaceText(language, "Exploratory measurements only")).toBeTruthy();
      expect(
        workspaceText(
          language,
          "No validated physiological rPPG estimate is available; experimental optical evidence may be reported separately.",
        ),
      ).toBeTruthy();
      expect(
        workspaceText(
          language,
          "Quality warnings describe input suitability only. Missing or weak signals are not evidence of manipulation. Native frame rate and source-clock alignment are unavailable; face sampling geometry and coverage are reported separately when available. Rule set: {rules}.",
          { rules: "test-rules-v1" },
        ),
      ).toContain("test-rules-v1");
    }

    expect(workspaceText("es", "Retention Metadata Snapshot")).toBe(
      "Instantánea de metadatos de conservación",
    );
    expect(workspaceText("es", "Record Human Disposition")).toBe("Registrar disposición humana");
    expect(workspaceText("es", "Cancel analysis")).toBe("Cancelar análisis");
    expect(
      workspaceText(
        "es",
        "No validated physiological rPPG estimate is available; experimental optical evidence may be reported separately.",
      ),
    ).toBe(
      "No hay una estimación fisiológica rPPG validada disponible; la evidencia óptica experimental puede informarse por separado.",
    );
  });

  it("localizes challenge consent and keeps action verification explicitly unavailable", () => {
    for (const language of languages) {
      expect(
        workspaceText(
          language,
          "Create a random prompt and explicitly consent before local media capture. Requested action and timing are not verified; media is not uploaded and no identity or authenticity inference is made.",
        ),
      ).toBeTruthy();
      expect(
        workspaceText(language, "I consent to capture audio and video in this browser session."),
      ).toBeTruthy();
      expect(
        workspaceText(language, "Turn slowly toward the left, then toward the right."),
      ).toBeTruthy();
      expect(
        workspaceText(
          language,
          "Browser capture ran for {recorded} of the requested {requested} seconds; media duration and requested action are not independently verified.",
          { recorded: "4.25", requested: 10 },
        ),
      ).toContain("4.25");
      expect(workspaceText(language, "Requested action verification: not performed.")).toBeTruthy();
    }

    expect(
      workspaceText("es", "I consent to capture audio and video in this browser session."),
    ).toBe("Doy mi consentimiento para capturar audio y video en esta sesión del navegador.");
    expect(workspaceText("es", "Turn slowly toward the left, then toward the right.")).toBe(
      "Gira lentamente hacia la izquierda y luego hacia la derecha.",
    );
    expect(workspaceText("es", "Requested action verification: not performed.")).toBe(
      "Verificación de la acción solicitada: no realizada.",
    );
  });

  it("provides complete localized dashboard copy", () => {
    for (const language of languages) {
      expect(workspaceText(language, "Dashboard")).toBeTruthy();
      expect(workspaceText(language, "Operations / Overview")).toBeTruthy();
      expect(
        workspaceText(language, "Welcome back, {name}", { name: "Browser Fixture" }),
      ).toContain("Browser Fixture");
      expect(workspaceText(language, "All case files")).toBeTruthy();
      expect(workspaceText(language, "Recently updated")).toBeTruthy();
      expect(workspaceText(language, "Human judgment central")).toBeTruthy();
    }

    expect(workspaceText("es", "Dashboard")).toBe("Resumen");
    expect(workspaceText("es", "Recently updated")).toBe("Actualizados recientemente");
  });

  it("provides complete localized public landing and authentication copy", () => {
    for (const language of languages) {
      expect(workspaceText(language, "Trust")).toBeTruthy();
      expect(workspaceText(language, "Get Started with Us")).toBeTruthy();
      expect(workspaceText(language, "Continue with Google")).toBeTruthy();
      expect(workspaceText(language, "Reset your password")).toBeTruthy();
      expect(workspaceText(language, "Completing secure sign-in")).toBeTruthy();
      expect(workspaceText(language, "Choose language")).toBeTruthy();
    }

    expect(workspaceText("es", "Log In")).toBe("Iniciar sesión");
    expect(workspaceText("es", "Forgot Password")).toBe("Olvidé mi contraseña");
    expect(workspaceText("es", "Sign up")).toBe("Registrarse");
  });
});
