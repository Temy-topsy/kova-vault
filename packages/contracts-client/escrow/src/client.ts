import { Config, EscrowError, Invoice, ContractEvent } from "./types";
import {
  Result,
  Spec,
  AssembledTransaction,
  Client as ContractClient,
  ClientOptions as ContractClientOptions,
  MethodOptions,
  ExternalExecutableRef,
} from "@stellar/stellar-sdk/contract";
import { Address, xdr } from "@stellar/stellar-sdk";

export interface Client {
  /**
   * Returns the global escrow configuration.
   */
  get_config(options?: MethodOptions): Promise<AssembledTransaction<Result<Config, EscrowError>>>;
  /**
   * Initializes the escrow contract with admin/arbiter, treasury, fee rates, and yield vault.
   */
  initialize(
    args: {
      admin: string | Address;
      treasury: string | Address;
      fee_bps: number;
      yield_fee_bps: number;
      yield_vault: string | Address;
    },
    options?: MethodOptions
  ): Promise<AssembledTransaction<Result<null, EscrowError>>>;
  /**
   * Funds an invoice escrow in stablecoins and routes principal into the configured yield vault.
   */
  fund_escrow(
    args: { client: string | Address; invoice_id: bigint },
    options?: MethodOptions
  ): Promise<AssembledTransaction<Result<null, EscrowError>>>;
  /**
   * Returns the stored invoice record for `invoice_id`.
   */
  get_invoice(
    args: { invoice_id: bigint },
    options?: MethodOptions
  ): Promise<AssembledTransaction<Result<Invoice, EscrowError>>>;
  /**
   * Freezes a funded or delivered escrow in a disputed state. Callable only by the freelancer or client.
   */
  raise_dispute(
    args: { caller: string | Address; invoice_id: bigint },
    options?: MethodOptions
  ): Promise<AssembledTransaction<Result<null, EscrowError>>>;
  /**
   * Creates a new dollar invoice committing to an off-chain AES-GCM encrypted payload hash
   * and symmetric anti-griefing timelock durations.
   */
  create_invoice(
    args: {
      freelancer: string | Address;
      token: string | Address;
      amount: bigint;
      metadata_hash: Uint8Array;
      delivery_deadline_secs: bigint;
      review_window_secs: bigint;
    },
    options?: MethodOptions
  ): Promise<AssembledTransaction<Result<bigint, EscrowError>>>;
  /**
   * Records cryptographic proof of delivery for a funded invoice and starts the client review window.
   */
  submit_delivery(
    args: {
      freelancer: string | Address;
      invoice_id: bigint;
      delivery_hash: Uint8Array;
    },
    options?: MethodOptions
  ): Promise<AssembledTransaction<Result<null, EscrowError>>>;
  /**
   * Allows the freelancer to claim payout after the client review window expires without dispute.
   */
  claim_auto_release(
    args: { freelancer: string | Address; invoice_id: bigint },
    options?: MethodOptions
  ): Promise<AssembledTransaction<Result<null, EscrowError>>>;
  /**
   * Allows the client to reclaim 100% of principal plus accrued yield if the freelancer misses the delivery deadline.
   */
  claim_auto_refund(
    args: { client: string | Address; invoice_id: bigint },
    options?: MethodOptions
  ): Promise<AssembledTransaction<Result<null, EscrowError>>>;
  /**
   * Approves delivery, withdraws principal plus yield, splits fees, and pays the freelancer.
   */
  approve_release(
    args: { client: string | Address; invoice_id: bigint },
    options?: MethodOptions
  ): Promise<AssembledTransaction<Result<null, EscrowError>>>;
  /**
   * Resolves a disputed escrow by releasing to the freelancer or refunding the client.
   */
  resolve_dispute(
    args: {
      admin: string | Address;
      invoice_id: bigint;
      release_to_freelancer: boolean;
    },
    options?: MethodOptions
  ): Promise<AssembledTransaction<Result<null, EscrowError>>>;
}

export class Client extends ContractClient {
  constructor(public readonly options: ContractClientOptions) {
    super(
      new Spec([
        "AAAAAAAAAChSZXR1cm5zIHRoZSBnbG9iYWwgZXNjcm93IGNvbmZpZ3VyYXRpb24uAAAACmdldF9jb25maWcAAAAAAAAAAAABAAAD6QAAB9AAAAAGQ29uZmlnAAAAAAfQAAAAC0VzY3Jvd0Vycm9yAA==",
        "AAAAAAAAAFlJbml0aWFsaXplcyB0aGUgZXNjcm93IGNvbnRyYWN0IHdpdGggYWRtaW4vYXJiaXRlciwgdHJlYXN1cnksIGZlZSByYXRlcywgYW5kIHlpZWxkIHZhdWx0LgAAAAAAAAppbml0aWFsaXplAAAAAAAFAAAAAAAAAAVhZG1pbgAAAAAAABMAAAAAAAAACHRyZWFzdXJ5AAAAEwAAAAAAAAAHZmVlX2JwcwAAAAAEAAAAAAAAAA15aWVsZF9mZWVfYnBzAAAAAAAABAAAAAAAAAALeWllbGRfdmF1bHQAAAAAEwAAAAEAAAPpAAAAAgAAB9AAAAALRXNjcm93RXJyb3IA",
        "AAAAAAAAAFxGdW5kcyBhbiBpbnZvaWNlIGVzY3JvdyBpbiBzdGFibGVjb2lucyBhbmQgcm91dGVzIHByaW5jaXBhbCBpbnRvIHRoZSBjb25maWd1cmVkIHlpZWxkIHZhdWx0LgAAAAtmdW5kX2VzY3JvdwAAAAACAAAAAAAAAAZjbGllbnQAAAAAABMAAAAAAAAACmludm9pY2VfaWQAAAAAAAYAAAABAAAD6QAAAAIAAAfQAAAAC0VzY3Jvd0Vycm9yAA==",
        "AAAAAAAAADNSZXR1cm5zIHRoZSBzdG9yZWQgaW52b2ljZSByZWNvcmQgZm9yIGBpbnZvaWNlX2lkYC4AAAAAC2dldF9pbnZvaWNlAAAAAAEAAAAAAAAACmludm9pY2VfaWQAAAAAAAYAAAABAAAD6QAAB9AAAAAHSW52b2ljZQAAAAfQAAAAC0VzY3Jvd0Vycm9yAA==",
        "AAAAAAAAAFdGcmVlemVzIGEgZnVuZGVkIGVzY3JvdyBpbiBhIGRpc3B1dGVkIHN0YXRlLiBDYWxsYWJsZSBvbmx5IGJ5IHRoZSBmcmVlbGFuY2VyIG9yIGNsaWVudC4AAAAADXJhaXNlX2Rpc3B1dGUAAAAAAAACAAAAAAAAAAZjYWxsZXIAAAAAABMAAAAAAAAACmludm9pY2VfaWQAAAAAAAYAAAABAAAD6QAAAAIAAAfQAAAAC0VzY3Jvd0Vycm9yAA==",
        "AAAAAAAAAIZDcmVhdGVzIGEgbmV3IGRvbGxhciBpbnZvaWNlIGNvbW1pdHRpbmcgdG8gYW4gb2ZmLWNoYWluIEFFUy1HQ00gZW5jcnlwdGVkIHBheWxvYWQgaGFzaCBhbmQgc3ltbWV0cmljIGFudGktZ3JpZWZpbmcgdGltZWxvY2sgZHVyYXRpb25zLgAAAAAADmNyZWF0ZV9pbnZvaWNlAAAAAAAGAAAAAAAAAApmcmVlbGFuY2VyAAAAAAATAAAAAAAAAAV0b2tlbgAAAAAAABMAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAANbWV0YWRhdGFfaGFzaAAAAAAAA+4AAAAgAAAAAAAAABZkZWxpdmVyeV9kZWFkbGluZV9zZWNzAAAAAAAGAAAAAAAAABJyZXZpZXdfd2luZG93X3NlY3MAAAAAAAYAAAABAAAD6QAAAAYAAAfQAAAAC0VzY3Jvd0Vycm9yAA==",
        "AAAAAAAAAFhBcHByb3ZlcyBkZWxpdmVyeSwgd2l0aGRyYXdzIHByaW5jaXBhbCBwbHVzIHlpZWxkLCBzcGxpdHMgZmVlcywgYW5kIHBheXMgdGhlIGZyZWVsYW5jZXIuAAAAD2FwcHJvdmVfcmVsZWFzZQAAAAACAAAAAAAAAAZjbGllbnQAAAAAABMAAAAAAAAACmludm9pY2VfaWQAAAAAAAYAAAABAAAD6QAAAAIAAAfQAAAAC0VzY3Jvd0Vycm9yAA==",
        "AAAAAAAAAFJSZXNvbHZlcyBhIGRpc3B1dGVkIGVzY3JvdyBieSByZWxlYXNpbmcgdG8gdGhlIGZyZWVsYW5jZXIgb3IgcmVmdW5kaW5nIHRoZSBjbGllbnQuAAAAAAAPcmVzb2x2ZV9kaXNwdXRlAAAAAAMAAAAAAAAABWFkbWluAAAAAAAAEwAAAAAAAAAKaW52b2ljZV9pZAAAAAAABgAAAAAAAAAVcmVsZWFzZV90b19mcmVlbGFuY2VyAAAAAAAAAQAAAAEAAAPpAAAAAgAAB9AAAAALRXNjcm93RXJyb3IA",
        "AAAAAQAAAAAAAAAAAAAABkNvbmZpZwAAAAAABQAAAAAAAAAFYWRtaW4AAAAAAAATAAAAAAAAAAdmZWVfYnBzAAAAAAQAAAAAAAAACHRyZWFzdXJ5AAAAEwAAAAAAAAANeWllbGRfZmVlX2JwcwAAAAAAAAQAAAAAAAAAC3lpZWxkX3ZhdWx0AAAAABM=",
        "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",
        "AAAAAAAAAGFSZWNvcmRzIGNyeXB0b2dyYXBoaWMgcHJvb2Ygb2YgZGVsaXZlcnkgZm9yIGEgZnVuZGVkIGludm9pY2UgYW5kIHN0YXJ0cyB0aGUgY2xpZW50IHJldmlldyB3aW5kb3cuAAAAAAAAD3N1Ym1pdF9kZWxpdmVyeQAAAAADAAAAAAAAAApmcmVlbGFuY2VyAAAAAAATAAAAAAAAAAppbnZvaWNlX2lkAAAAAAAGAAAAAAAAAA1kZWxpdmVyeV9oYXNoAAAAAAAD7gAAACAAAAABAAAD6QAAAAIAAAfQAAAAC0VzY3Jvd0Vycm9yAA==",
        "AAAAAAAAAF1BbGxvd3MgdGhlIGZyZWVsYW5jZXIgdG8gY2xhaW0gcGF5b3V0IGFmdGVyIHRoZSBjbGllbnQgcmV2aWV3IHdpbmRvdyBleHBpcmVzIHdpdGhvdXQgZGlzcHV0ZS4AAAAAAAASY2xhaW1fYXV0b19yZWxlYXNlAAAAAAACAAAAAAAAAApmcmVlbGFuY2VyAAAAAAATAAAAAAAAAAppbnZvaWNlX2lkAAAAAAAGAAAAAQAAA+kAAAACAAAH0AAAAAtFc2Nyb3dFcnJvcgA=",
        "AAAAAAAAAHFBbGxvd3MgdGhlIGNsaWVudCB0byByZWNsYWltIDEwMCUgb2YgcHJpbmNpcGFsIHBsdXMgYWNjcnVlZCB5aWVsZCBpZiB0aGUgZnJlZWxhbmNlciBtaXNzZXMgdGhlIGRlbGl2ZXJ5IGRlYWRsaW5lLgAAAAAAABFjbGFpbV9hdXRvX3JlZnVuZAAAAAAAAAIAAAAAAAAABmNsaWVudAAAAAAAEwAAAAAAAAAKaW52b2ljZV9pZAAAAAAABgAAAAEAAAPpAAAAAgAAB9AAAAALRXNjcm93RXJyb3IA",
        "AAAABQAAAAAAAAAAAAAAFUludm9pY2VEZWxpdmVyZWRFdmVudAAAAAAAAAIAAAAGZXNjcm93AAAAAAAJZGVsaXZlcmVkAAAAAAAABAAAAAAAAAAKaW52b2ljZV9pZAAAAAAABgAAAAAAAAAAAAAACmZyZWVsYW5jZXIAAAAAABMAAAAAAAAAAAAAAA1kZWxpdmVyeV9oYXNoAAAAAAAD7gAAACAAAAAAAAAAAAAAAAxkZWxpdmVyZWRfYXQAAAAGAAAAAAAAAAI=",
      ]),
      options
    );
  }

  static deploy<T = Client>(
    options: MethodOptions &
      Omit<ContractClientOptions, "contractId"> & {
        salt?: Uint8Array;
        address?: string;
      } & (
        | {
            wasmHash: Uint8Array | string;
            format?: "hex" | "base64";
            externalRef?: never;
          }
        | {
            externalRef: ExternalExecutableRef;
            wasmHash?: never;
            format?: never;
          }
      )
  ): Promise<AssembledTransaction<T>> {
    return ContractClient.deploy(null, options);
  }

  public readonly fromJson = {
    get_config: this.txFromJson<Result<Config, EscrowError>>,
    initialize: this.txFromJson<Result<null, EscrowError>>,
    fund_escrow: this.txFromJson<Result<null, EscrowError>>,
    get_invoice: this.txFromJson<Result<Invoice, EscrowError>>,
    raise_dispute: this.txFromJson<Result<null, EscrowError>>,
    create_invoice: this.txFromJson<Result<bigint, EscrowError>>,
    submit_delivery: this.txFromJson<Result<null, EscrowError>>,
    claim_auto_release: this.txFromJson<Result<null, EscrowError>>,
    claim_auto_refund: this.txFromJson<Result<null, EscrowError>>,
    approve_release: this.txFromJson<Result<null, EscrowError>>,
    resolve_dispute: this.txFromJson<Result<null, EscrowError>>,
  };

  /** @deprecated Use fromJson instead. */
  public readonly fromJSON = this.fromJson;

  /**
   * Parse a raw contract event (topics + data) into a typed {@link ContractEvent}.
   */
  parseEvent(
    topics: xdr.ScVal[] | string[],
    data: xdr.ScVal | string
  ): ContractEvent | undefined {
    return this.spec.parseEvent(topics, data) as ContractEvent | undefined;
  }

  escrowInitEventEventFilter(): string[] {
    return this.spec.eventTopicFilter("EscrowInitEvent");
  }

  invoiceFundedEventEventFilter(): string[] {
    return this.spec.eventTopicFilter("InvoiceFundedEvent");
  }

  invoiceCreatedEventEventFilter(): string[] {
    return this.spec.eventTopicFilter("InvoiceCreatedEvent");
  }

  invoiceDeliveredEventEventFilter(): string[] {
    return this.spec.eventTopicFilter("InvoiceDeliveredEvent");
  }

  invoiceDisputedEventEventFilter(): string[] {
    return this.spec.eventTopicFilter("InvoiceDisputedEvent");
  }

  invoiceRefundedEventEventFilter(): string[] {
    return this.spec.eventTopicFilter("InvoiceRefundedEvent");
  }

  invoiceReleasedEventEventFilter(): string[] {
    return this.spec.eventTopicFilter("InvoiceReleasedEvent");
  }
}
