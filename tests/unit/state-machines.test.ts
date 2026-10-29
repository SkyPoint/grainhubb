import { describe, expect, it } from "vitest";
import {
  bidMachine,
  InvalidTransitionError,
  listingMachine,
  offerMachine,
  orderMachine,
  paymentMachine,
  reservationMachine,
} from "@/lib/domain/state-machines";

describe("state machines", () => {
  it("assertTransition throws a typed error", () => {
    expect(() => orderMachine.assertTransition("PAID", "PENDING_PAYMENT")).toThrowError(
      InvalidTransitionError,
    );
  });

  it("offers have no counteroffer path and declined is final", () => {
    expect(offerMachine.canTransition("PENDING", "ACCEPTED")).toBe(true);
    expect(offerMachine.canTransition("PENDING", "DECLINED")).toBe(true);
    expect(offerMachine.isTerminal("DECLINED")).toBe(true);
    expect(offerMachine.canTransition("DECLINED", "ACCEPTED")).toBe(false);
  });

  it("a selected bid is locked", () => {
    expect(bidMachine.canTransition("ACTIVE", "SELECTED")).toBe(true);
    expect(bidMachine.canTransition("SELECTED", "WITHDRAWN")).toBe(false);
    expect(bidMachine.canTransition("ACTIVE", "WITHDRAWN")).toBe(true);
    expect(bidMachine.canTransition("ACTIVE", "NOT_SELECTED")).toBe(true);
    expect(bidMachine.isTerminal("NOT_SELECTED")).toBe(true);
  });

  it("sold and cancelled listings are final", () => {
    expect(listingMachine.isTerminal("SOLD")).toBe(true);
    expect(listingMachine.isTerminal("CANCELLED")).toBe(true);
    expect(listingMachine.canTransition("ACTIVE", "PARTIALLY_SOLD")).toBe(true);
  });

  it("payment and reservation outcomes are final", () => {
    expect(paymentMachine.canTransition("SUCCEEDED", "FAILED")).toBe(false);
    expect(reservationMachine.canTransition("COMMITTED", "RELEASED")).toBe(false);
    expect(reservationMachine.canTransition("ACTIVE", "EXPIRED")).toBe(true);
  });

  it("orders must be paid before they can complete", () => {
    expect(orderMachine.canTransition("PENDING_PAYMENT", "COMPLETED")).toBe(false);
    expect(orderMachine.canTransition("PAID", "COMPLETED")).toBe(true);
  });
});
