import type {
  BidStatus,
  ListingStatus,
  OfferStatus,
  OrderStatus,
  PaymentStatus,
  ReservationStatus,
} from "../constants/enums";

export class InvalidTransitionError extends Error {
  constructor(
    public readonly entity: string,
    public readonly from: string,
    public readonly to: string,
  ) {
    super(`${entity}: invalid transition ${from} -> ${to}`);
    this.name = "InvalidTransitionError";
  }
}

type Graph<S extends string> = Readonly<Record<S, readonly S[]>>;

function machine<S extends string>(entity: string, graph: Graph<S>) {
  const canTransition = (from: S, to: S): boolean => graph[from].includes(to);
  return {
    graph,
    canTransition,
    assertTransition(from: S, to: S): void {
      if (!canTransition(from, to)) throw new InvalidTransitionError(entity, from, to);
    },
    isTerminal: (s: S): boolean => graph[s].length === 0,
    next: (s: S): readonly S[] => graph[s],
  };
}

/** PENDING -> ACTIVE -> PARTIALLY_SOLD -> SOLD; cancel only while no sale is committed (see canCancelListing). */
export const listingMachine = machine<ListingStatus>("listing", {
  PENDING: ["ACTIVE", "CANCELLED"],
  ACTIVE: ["PARTIALLY_SOLD", "SOLD", "CANCELLED"],
  PARTIALLY_SOLD: ["ACTIVE", "SOLD", "CANCELLED"],
  SOLD: [],
  CANCELLED: [],
});

/** No counteroffers. EXPIRED / CANCELLED are technical end states. */
export const offerMachine = machine<OfferStatus>("offer", {
  PENDING: ["ACCEPTED", "DECLINED", "EXPIRED", "CANCELLED"],
  ACCEPTED: ["EXPIRED", "CANCELLED"],
  DECLINED: [],
  EXPIRED: [],
  CANCELLED: [],
});

/** Selected bids are locked: no ordinary edit or withdraw. The other bids on that load close. */
export const bidMachine = machine<BidStatus>("bid", {
  ACTIVE: ["SELECTED", "WITHDRAWN", "NOT_SELECTED"],
  SELECTED: [],
  WITHDRAWN: [],
  NOT_SELECTED: [],
});

export const reservationMachine = machine<ReservationStatus>("reservation", {
  ACTIVE: ["COMMITTED", "RELEASED", "EXPIRED"],
  COMMITTED: [],
  RELEASED: [],
  EXPIRED: [],
});

export const paymentMachine = machine<PaymentStatus>("payment", {
  PENDING: ["SUCCEEDED", "FAILED", "CANCELLED", "EXPIRED"],
  SUCCEEDED: [],
  FAILED: [],
  CANCELLED: [],
  EXPIRED: [],
});

export const orderMachine = machine<OrderStatus>("order", {
  PENDING_PAYMENT: ["PAID", "CANCELLED"],
  PAID: ["COMPLETED"],
  COMPLETED: [],
  CANCELLED: [],
});
