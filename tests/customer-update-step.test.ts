import { describe, expect, it } from "vitest";
import { customerUpdateState } from "../lib/customer-communication";
import { orderActions } from "../lib/shipping-readiness";

const entry = (action: string, createdAt: string, outcome = "SUCCESS") => ({ action, createdAt, outcome });

describe("SME Tell the customer step", () => {
  it("stays open after a draft is generated, approved or sent, and finishes only on Done", () => {
    const sent = [
      entry("SEND_GMAIL", "2026-12-15T13:30:00.000Z", "API_ACCEPTED"),
      entry("APPROVE_COMMUNICATION", "2026-12-15T13:29:00.000Z"),
      entry("DRAFT_CUSTOMER", "2026-12-15T13:23:00.000Z"),
      entry("BOOK", "2026-12-05T10:00:00.000Z"),
    ];
    const before = customerUpdateState(sent);
    expect(before.done).toBe(false);
    expect(before.lastSent?.action).toBe("SEND_GMAIL");
    expect(customerUpdateState([entry("CUSTOMER_TOLD", "2026-12-15T13:31:00.000Z"), ...sent]).done).toBe(true);
  });

  it("reports WhatsApp as a send but not a rejected or unconfirmed Gmail reply", () => {
    const booked = entry("BOOK", "2026-12-05T10:00:00.000Z");
    expect(customerUpdateState([entry("OPEN_COMMUNICATION", "2026-12-15T13:30:00.000Z"), booked]).lastSent?.action).toBe("OPEN_COMMUNICATION");
    expect(customerUpdateState([entry("SEND_GMAIL", "2026-12-15T13:30:00.000Z", "FAILED"), entry("SEND_GMAIL", "2026-12-15T13:31:00.000Z", "UNKNOWN"), booked]).lastSent).toBeUndefined();
  });

  it("counts only what happened since the latest booking", () => {
    const state = customerUpdateState([
      entry("BOOK", "2026-12-10T10:00:00.000Z"),
      entry("CUSTOMER_TOLD", "2026-12-06T10:00:00.000Z"),
      entry("SEND_GMAIL", "2026-12-06T09:00:00.000Z", "API_ACCEPTED"),
      entry("BOOK", "2026-12-05T10:00:00.000Z"),
    ]);
    expect(state).toEqual({ done: false, lastSent: undefined });
  });

  it("is an accepted order action", () => {
    expect(orderActions).toContain("CUSTOMER_TOLD");
  });
});
