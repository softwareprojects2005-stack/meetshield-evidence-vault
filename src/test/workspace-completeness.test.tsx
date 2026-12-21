import { useRef, useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { CaseInventoryPagination, CaseInventoryToolbar } from "@/components/CaseInventoryControls";
import { PdfReportDialog } from "@/components/PdfReportDialog";
import type { CaseRecord } from "@/lib/meetshield-data";
import type { CaseVaultBundle } from "@/lib/vault-storage";

describe("CaseInventoryControls", () => {
  it("renders status filters, announces matching counts, and resets active filters", () => {
    const onSearchInputChange = vi.fn();
    const onStatusChange = vi.fn();
    const onClearFilters = vi.fn();

    const { rerender } = render(
      <CaseInventoryToolbar
        searchInput=""
        onSearchInputChange={onSearchInputChange}
        search=""
        status="ALL"
        onStatusChange={onStatusChange}
        onClearFilters={onClearFilters}
        totalCount={12345}
        language="es"
      />,
    );

    expect(screen.getByRole("button", { name: "Todos los expedientes" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.queryByRole("button", { name: "Borrar filtros" })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("12.345 expedientes encontrados");

    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar títulos de expedientes" }), {
      target: { value: "board" },
    });
    expect(onSearchInputChange).toHaveBeenCalledWith("board");

    fireEvent.click(screen.getByRole("button", { name: "Cerrado" }));
    expect(onStatusChange).toHaveBeenCalledWith("CLOSED");

    rerender(
      <CaseInventoryToolbar
        searchInput="board"
        onSearchInputChange={onSearchInputChange}
        search="board"
        status="CLOSED"
        onStatusChange={onStatusChange}
        onClearFilters={onClearFilters}
        totalCount={1}
        language="en"
      />,
    );

    expect(screen.getByRole("status")).toHaveTextContent("1 case found");
    const clearButton = screen.getByRole("button", { name: "Clear filters" });
    fireEvent.click(clearButton);
    expect(onClearFilters).toHaveBeenCalledTimes(1);
  });

  it("hides pagination at or below pageSize and enforces Previous/Next boundaries", () => {
    const onPageChange = vi.fn();

    const { rerender } = render(
      <CaseInventoryPagination
        page={0}
        pageSize={12}
        totalCount={12}
        language="en"
        onPageChange={onPageChange}
      />,
    );
    expect(screen.queryByRole("button", { name: "Previous" })).not.toBeInTheDocument();

    rerender(
      <CaseInventoryPagination
        page={0}
        pageSize={12}
        totalCount={25}
        language="en"
        onPageChange={onPageChange}
      />,
    );
    expect(screen.getByText("Showing 1–12 of 25")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(onPageChange).toHaveBeenCalledWith(1);

    rerender(
      <CaseInventoryPagination
        page={99}
        pageSize={12}
        totalCount={25}
        language="en"
        onPageChange={onPageChange}
      />,
    );
    expect(screen.getByText("Showing 25–25 of 25")).toBeInTheDocument();
    expect(screen.getByText("3 / 3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    expect(onPageChange).toHaveBeenCalledWith(1);
  });
});

function PdfFocusHarness({
  caseRecord,
  vault,
  onBeforeExport,
}: {
  caseRecord: CaseRecord;
  vault: CaseVaultBundle;
  onBeforeExport: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  return (
    <div>
      <button ref={triggerRef} type="button" onClick={() => setOpen(true)}>
        Export Case Summary
      </button>
      <PdfReportDialog
        open={open}
        onOpenChange={setOpen}
        triggerRef={triggerRef}
        caseRecord={caseRecord}
        caseReference="MS-00000101"
        vault={vault}
        investigator={{
          name: "Browser Fixture",
          email: "fixture@example.invalid",
          role: "ANALYST",
          badgeId: "INV-000001",
          language: "en",
          timezone: "UTC",
        }}
        onBeforeExport={onBeforeExport}
      />
    </div>
  );
}

describe("PdfReportDialog accessibility", () => {
  it("restores focus to its trigger button when dismissed via Cancel", async () => {
    const onBeforeExport = vi.fn().mockResolvedValue(undefined);
    const caseRecord: CaseRecord = {
      id: "00000000-0000-4000-8000-000000000101",
      owner_id: "00000000-0000-4000-8000-000000000001",
      title: "Synthetic investigation 01",
      source_context: "Test summary",
      status: "OPEN",
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-02T00:00:00.000Z",
    };
    const vault: CaseVaultBundle = {
      forensicReport: null,
      legacyForensicReport: false,
      retention: {
        policy: "ZERO_RETENTION",
        legalHoldReason: "",
        expiresAt: null,
        retainedMediaPath: null,
        retainedMediaName: null,
        retainedMediaBytes: 0,
        retainedMediaSha256: null,
        scanStatus: "NOT_RETAINED",
        updatedAt: "2026-01-02T00:00:00.000Z",
        autoPurgedAt: null,
      },
      decisions: [],
      auditTrail: [],
    };

    render(
      <PdfFocusHarness caseRecord={caseRecord} vault={vault} onBeforeExport={onBeforeExport} />,
    );

    const trigger = screen.getByRole("button", { name: "Export Case Summary" });
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog", { name: /Case Summary PDF Preview/i })).toBeInTheDocument();
    expect(onBeforeExport).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(trigger).toHaveFocus();
    });
  });
});
