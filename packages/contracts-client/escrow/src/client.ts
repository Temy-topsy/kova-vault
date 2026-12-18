import {Config, EscrowError, Invoice, ContractEvent} from './types.js';
import {Result, Spec, AssembledTransaction, Client as ContractClient, ClientOptions as ContractClientOptions, MethodOptions, ExternalExecutableRef} from '@stellar/stellar-sdk/contract';
import {Address, xdr} from '@stellar/stellar-sdk';

export interface Client {
  /**
   * Returns the global escrow configuration.
   */
  get_config(options?: MethodOptions): Promise<AssembledTransaction<Result<Config, EscrowError>>>;
  /**
   * Initializes the escrow contract with admin/arbiter, treasury, fee rates, and yield vault.
   */
  initialize(args: { admin: string | Address; treasury: string | Address; fee_bps: number; yield_fee_bps: number; yield_vault: string | Address }, options?: MethodOptions): Promise<AssembledTransaction<Result<null, EscrowError>>>;
  /**
   * Funds an invoice escrow in stablecoins and routes principal into the configured yield vault.
   */
  fund_escrow(args: { client: string | Address; invoice_id: bigint }, options?: MethodOptions): Promise<AssembledTransaction<Result<null, EscrowError>>>;
  /**
   * Returns the stored invoice record for `invoice_id`.
   */
  get_invoice(args: { invoice_id: bigint }, options?: MethodOptions): Promise<AssembledTransaction<Result<Invoice, EscrowError>>>;
  /**
   * Freezes a funded escrow in a disputed state. Callable only by the freelancer or client.
   */
  raise_dispute(args: { caller: string | Address; invoice_id: bigint }, options?: MethodOptions): Promise<AssembledTransaction<Result<null, EscrowError>>>;
  /**
   * Creates a new dollar invoice committing to an off-chain AES-GCM encrypted payload hash.
   */
  create_invoice(args: { freelancer: string | Address; token: string | Address; amount: bigint; metadata_hash: Uint8Array }, options?: MethodOptions): Promise<AssembledTransaction<Result<bigint, EscrowError>>>;
  /**
   * Approves delivery, withdraws principal plus yield, splits fees, and pays the freelancer.
   */
  approve_release(args: { client: string | Address; invoice_id: bigint }, options?: MethodOptions): Promise<AssembledTransaction<Result<null, EscrowError>>>;
  /**
   * Resolves a disputed escrow by releasing to the freelancer or refunding the client.
   */
  resolve_dispute(args: { admin: string | Address; invoice_id: bigint; release_to_freelancer: boolean }, options?: MethodOptions): Promise<AssembledTransaction<Result<null, EscrowError>>>;
}

export class Client extends ContractClient {
  constructor(public readonly options: ContractClientOptions) {
    super(
      new Spec(["AAAAAAAAAChSZXR1cm5zIHRoZSBnbG9iYWwgZXNjcm93IGNvbmZpZ3VyYXRpb24uAAAACmdldF9jb25maWcAAAAAAAAAAAABAAAD6QAAB9AAAAAGQ29uZmlnAAAAAAfQAAAAC0VzY3Jvd0Vycm9yAA==", "AAAAAAAAAFlJbml0aWFsaXplcyB0aGUgZXNjcm93IGNvbnRyYWN0IHdpdGggYWRtaW4vYXJiaXRlciwgdHJlYXN1cnksIGZlZSByYXRlcywgYW5kIHlpZWxkIHZhdWx0LgAAAAAAAAppbml0aWFsaXplAAAAAAAFAAAAAAAAAAVhZG1pbgAAAAAAABMAAAAAAAAACHRyZWFzdXJ5AAAAEwAAAAAAAAAHZmVlX2JwcwAAAAAEAAAAAAAAAA15aWVsZF9mZWVfYnBzAAAAAAAABAAAAAAAAAALeWllbGRfdmF1bHQAAAAAEwAAAAEAAAPpAAAAAgAAB9AAAAALRXNjcm93RXJyb3IA", "AAAAAAAAAFxGdW5kcyBhbiBpbnZvaWNlIGVzY3JvdyBpbiBzdGFibGVjb2lucyBhbmQgcm91dGVzIHByaW5jaXBhbCBpbnRvIHRoZSBjb25maWd1cmVkIHlpZWxkIHZhdWx0LgAAAAtmdW5kX2VzY3JvdwAAAAACAAAAAAAAAAZjbGllbnQAAAAAABMAAAAAAAAACmludm9pY2VfaWQAAAAAAAYAAAABAAAD6QAAAAIAAAfQAAAAC0VzY3Jvd0Vycm9yAA==", "AAAAAAAAADNSZXR1cm5zIHRoZSBzdG9yZWQgaW52b2ljZSByZWNvcmQgZm9yIGBpbnZvaWNlX2lkYC4AAAAAC2dldF9pbnZvaWNlAAAAAAEAAAAAAAAACmludm9pY2VfaWQAAAAAAAYAAAABAAAD6QAAB9AAAAAHSW52b2ljZQAAAAfQAAAAC0VzY3Jvd0Vycm9yAA==", "AAAAAAAAAFdGcmVlemVzIGEgZnVuZGVkIGVzY3JvdyBpbiBhIGRpc3B1dGVkIHN0YXRlLiBDYWxsYWJsZSBvbmx5IGJ5IHRoZSBmcmVlbGFuY2VyIG9yIGNsaWVudC4AAAAADXJhaXNlX2Rpc3B1dGUAAAAAAAACAAAAAAAAAAZjYWxsZXIAAAAAABMAAAAAAAAACmludm9pY2VfaWQAAAAAAAYAAAABAAAD6QAAAAIAAAfQAAAAC0VzY3Jvd0Vycm9yAA==", "AAAAAAAAAFdDcmVhdGVzIGEgbmV3IGRvbGxhciBpbnZvaWNlIGNvbW1pdHRpbmcgdG8gYW4gb2ZmLWNoYWluIEFFUy1HQ00gZW5jcnlwdGVkIHBheWxvYWQgaGFzaC4AAAAADmNyZWF0ZV9pbnZvaWNlAAAAAAAEAAAAAAAAAApmcmVlbGFuY2VyAAAAAAATAAAAAAAAAAV0b2tlbgAAAAAAABMAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAANbWV0YWRhdGFfaGFzaAAAAAAAA+4AAAAgAAAAAQAAA+kAAAAGAAAH0AAAAAtFc2Nyb3dFcnJvcgA=", "AAAAAAAAAFhBcHByb3ZlcyBkZWxpdmVyeSwgd2l0aGRyYXdzIHByaW5jaXBhbCBwbHVzIHlpZWxkLCBzcGxpdHMgZmVlcywgYW5kIHBheXMgdGhlIGZyZWVsYW5jZXIuAAAAD2FwcHJvdmVfcmVsZWFzZQAAAAACAAAAAAAAAAZjbGllbnQAAAAAABMAAAAAAAAACmludm9pY2VfaWQAAAAAAAYAAAABAAAD6QAAAAIAAAfQAAAAC0VzY3Jvd0Vycm9yAA==", "AAAAAAAAAFJSZXNvbHZlcyBhIGRpc3B1dGVkIGVzY3JvdyBieSByZWxlYXNpbmcgdG8gdGhlIGZyZWVsYW5jZXIgb3IgcmVmdW5kaW5nIHRoZSBjbGllbnQuAAAAAAAPcmVzb2x2ZV9kaXNwdXRlAAAAAAMAAAAAAAAABWFkbWluAAAAAAAAEwAAAAAAAAAKaW52b2ljZV9pZAAAAAAABgAAAAAAAAAVcmVsZWFzZV90b19mcmVlbGFuY2VyAAAAAAAAAQAAAAEAAAPpAAAAAgAAB9AAAAALRXNjcm93RXJyb3IA", "AAAAAQAAAAAAAAAAAAAABkNvbmZpZwAAAAAABQAAAAAAAAAFYWRtaW4AAAAAAAATAAAAAAAAAAdmZWVfYnBzAAAAAAQAAAAAAAAACHRyZWFzdXJ5AAAAEwAAAAAAAAANeWllbGRfZmVlX2JwcwAAAAAAAAQAAAAAAAAAC3lpZWxkX3ZhdWx0AAAAABM=", "AAAAAQAAAAAAAAAAAAAAB0ludm9pY2UAAAAACgAAAAAAAAAGYW1vdW50AAAAAAALAAAAAAAAAAZjbGllbnQAAAAAA+gAAAATAAAAAAAAAApjcmVhdGVkX2F0AAAAAAAGAAAAAAAAAApmcmVlbGFuY2VyAAAAAAATAAAAAAAAAAlmdW5kZWRfYXQAAAAAAAAGAAAAAAAAAAJpZAAAAAAABgAAAAAAAAANbWV0YWRhdGFfaGFzaAAAAAAAA+4AAAAgAAAAAAAAAAZzdGF0dXMAAAAAB9AAAAANSW52b2ljZVN0YXR1cwAAAAAAAAAAAAAFdG9rZW4AAAAAAAATAAAAAAAAAAx5aWVsZF9zaGFyZXMAAAAL", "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"]),
      options
    );
  }

   static deploy<T = Client>(options: MethodOptions & Omit<ContractClientOptions, 'contractId'> & { salt?: Uint8Array; address?: string; } & ({ wasmHash: Uint8Array | string; format?: "hex" | "base64"; externalRef?: never; } | { externalRef: ExternalExecutableRef; wasmHash?: never; format?: never; })): Promise<AssembledTransaction<T>> {
    return ContractClient.deploy(null, options);
  }
  public readonly fromJson = {
    get_config : this.txFromJson<Result<Config, EscrowError>>,  initialize : this.txFromJson<Result<null, EscrowError>>,  fund_escrow : this.txFromJson<Result<null, EscrowError>>,  get_invoice : this.txFromJson<Result<Invoice, EscrowError>>,  raise_dispute : this.txFromJson<Result<null, EscrowError>>,  create_invoice : this.txFromJson<Result<bigint, EscrowError>>,  approve_release : this.txFromJson<Result<null, EscrowError>>,  resolve_dispute : this.txFromJson<Result<null, EscrowError>>
  };

  /** @deprecated Use fromJson instead. */
  public readonly fromJSON = this.fromJson;

  /**
   * Parse a raw contract event (topics + data) into a typed {@link ContractEvent}.
   */
  parseEvent(topics: xdr.ScVal[] | string[], data: xdr.ScVal | string): ContractEvent | undefined {
    return this.spec.parseEvent(topics, data) as ContractEvent | undefined;
  }
  /**
   * Build a topics filter row for the "EscrowInitEvent" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  escrowInitEventEventFilter(): string[] {
    return this.spec.eventTopicFilter("EscrowInitEvent");
  }
  /**
   * Build a topics filter row for the "InvoiceFundedEvent" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  invoiceFundedEventEventFilter(): string[] {
    return this.spec.eventTopicFilter("InvoiceFundedEvent");
  }
  /**
   * Build a topics filter row for the "InvoiceCreatedEvent" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  invoiceCreatedEventEventFilter(): string[] {
    return this.spec.eventTopicFilter("InvoiceCreatedEvent");
  }
  /**
   * Build a topics filter row for the "InvoiceDisputedEvent" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  invoiceDisputedEventEventFilter(): string[] {
    return this.spec.eventTopicFilter("InvoiceDisputedEvent");
  }
  /**
   * Build a topics filter row for the "InvoiceRefundedEvent" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  invoiceRefundedEventEventFilter(): string[] {
    return this.spec.eventTopicFilter("InvoiceRefundedEvent");
  }
  /**
   * Build a topics filter row for the "InvoiceReleasedEvent" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  invoiceReleasedEventEventFilter(): string[] {
    return this.spec.eventTopicFilter("InvoiceReleasedEvent");
  }
}