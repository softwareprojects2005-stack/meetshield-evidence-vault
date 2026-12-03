import { describe, expect, it } from "vitest";

import { CASE_STATUSES } from "@/lib/meetshield-data";

describe("MeetShield case workflow", () => {
  it("keeps the case states aligned with the product workflow", () => {
    expect(CASE_STATUSES).toEqual(["OPEN", "ANALYZING", "PENDING_REVIEW", "CLOSED"]);
  });
});