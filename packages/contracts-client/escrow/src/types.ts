/**
 * Struct: Config
 */
export interface Config {
  admin: string;
  fee_bps: number;
  treasury: string;
  yield_fee_bps: number;
  yield_vault: string;
}

/**
 * Struct: Invoice
 */
export interface Invoice {
  amount: bigint;
  client: string | null;
  created_at: bigint;
  delivered_at: bigint;
  delivery_deadline_secs: bigint;
  delivery_hash: Uint8Array;
  freelancer: string;
  funded_at: bigint;
  id: bigint;
  metadata_hash: Uint8Array;
  review_window_secs: bigint;
  status: InvoiceStatus;
  token: string;
  yield_shares: bigint;
}

/**
 * Enum: InvoiceStatus
 */
export enum InvoiceStatus {
  /**
   * Enum Case: Created
   */
  Created = 0,
  /**
   * Enum Case: Funded
   */
  Funded = 1,
  /**
   * Enum Case: Disputed
   */
  Disputed = 2,
  /**
   * Enum Case: Released
   */
  Released = 3,
  /**
   * Enum Case: Refunded
   */
  Refunded = 4,
  /**
   * Enum Case: Delivered
   */
  Delivered = 5,
}

/**
 * Error Enum: EscrowError
 */
export const EscrowError = {
  1: { message: "AlreadyInitialized" },
  2: { message: "NotInitialized" },
  3: { message: "InvoiceNotFound" },
  4: { message: "InvalidAmount" },
  5: { message: "InvalidStatus" },
  6: { message: "Unauthorized" },
  7: { message: "InvalidFeeBps" },
  8: { message: "Overflow" },
  9: { message: "InvalidDuration" },
  10: { message: "TimelockNotExpired" },
};
export type EscrowError = (typeof EscrowError)[keyof typeof EscrowError];

/**
 * Event: EscrowInitEvent
 */
export interface EscrowInitEventEvent {
  name: "EscrowInitEvent";
  data: {
    admin?: string;
    treasury?: string;
    fee_bps?: number;
    yield_fee_bps?: number;
    yield_vault?: string;
  };
}

/**
 * Event: InvoiceFundedEvent
 */
export interface InvoiceFundedEventEvent {
  name: "InvoiceFundedEvent";
  data: {
    invoice_id?: bigint;
    client?: string;
    amount?: bigint;
    yield_shares?: bigint;
  };
}

/**
 * Event: InvoiceCreatedEvent
 */
export interface InvoiceCreatedEventEvent {
  name: "InvoiceCreatedEvent";
  data: {
    invoice_id?: bigint;
    freelancer?: string;
    token?: string;
    amount?: bigint;
    metadata_hash?: Uint8Array;
    delivery_deadline_secs?: bigint;
    review_window_secs?: bigint;
  };
}

/**
 * Event: InvoiceDeliveredEvent
 */
export interface InvoiceDeliveredEventEvent {
  name: "InvoiceDeliveredEvent";
  data: {
    invoice_id?: bigint;
    freelancer?: string;
    delivery_hash?: Uint8Array;
    delivered_at?: bigint;
  };
}

/**
 * Event: InvoiceDisputedEvent
 */
export interface InvoiceDisputedEventEvent {
  name: "InvoiceDisputedEvent";
  data: {
    invoice_id?: bigint;
    caller?: string;
  };
}

/**
 * Event: InvoiceRefundedEvent
 */
export interface InvoiceRefundedEventEvent {
  name: "InvoiceRefundedEvent";
  data: {
    invoice_id?: bigint;
    client?: string;
    refund_amount?: bigint;
  };
}

/**
 * Event: InvoiceReleasedEvent
 */
export interface InvoiceReleasedEventEvent {
  name: "InvoiceReleasedEvent";
  data: {
    invoice_id?: bigint;
    freelancer?: string;
    freelancer_payout?: bigint;
    treasury_payout?: bigint;
    yield_earned?: bigint;
  };
}

export type ContractEvent =
  | EscrowInitEventEvent
  | InvoiceFundedEventEvent
  | InvoiceCreatedEventEvent
  | InvoiceDeliveredEventEvent
  | InvoiceDisputedEventEvent
  | InvoiceRefundedEventEvent
  | InvoiceReleasedEventEvent;
