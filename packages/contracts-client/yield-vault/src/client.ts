import {VaultError, VaultState, ContractEvent} from './types.js';
import {Result, Spec, AssembledTransaction, Client as ContractClient, ClientOptions as ContractClientOptions, MethodOptions, ExternalExecutableRef} from '@stellar/stellar-sdk/contract';
import {Address, xdr} from '@stellar/stellar-sdk';

export interface Client {
  /**
   * Deposits underlying tokens into the vault and mints yield-bearing shares to `from`.
   */
  deposit(args: { from: string | Address; amount: bigint }, options?: MethodOptions): Promise<AssembledTransaction<Result<bigint, VaultError>>>;
  /**
   * Burns `shares` belonging to `to` and transfers principal plus accrued yield to `to`.
   */
  withdraw(args: { to: string | Address; shares: bigint }, options?: MethodOptions): Promise<AssembledTransaction<Result<bigint, VaultError>>>;
  /**
   * Returns the current vault state.
   */
  get_state(options?: MethodOptions): Promise<AssembledTransaction<Result<VaultState, VaultError>>>;
  /**
   * Initializes the deterministic Testnet yield vault with an admin, underlying token, and APY.
   */
  initialize(args: { admin: string | Address; token: string | Address; apy_bps: number }, options?: MethodOptions): Promise<AssembledTransaction<Result<null, VaultError>>>;
  /**
   * Funds the Testnet yield reserve so deterministic yield payouts are backed by token liquidity.
   */
  fund_reserve(args: { from: string | Address; amount: bigint }, options?: MethodOptions): Promise<AssembledTransaction<Result<null, VaultError>>>;
  /**
   * Returns the deterministic accrued yield above 1:1 par for `shares` at the current ledger time.
   */
  accrued_yield(args: { shares: bigint }, options?: MethodOptions): Promise<AssembledTransaction<Result<bigint, VaultError>>>;
  /**
   * Previews the total underlying asset value (principal + yield) redeemable for `shares`.
   */
  preview_withdraw(args: { shares: bigint }, options?: MethodOptions): Promise<AssembledTransaction<Result<bigint, VaultError>>>;
  /**
   * Returns the vault share balance for `owner`.
   */
  get_balance_shares(args: { owner: string | Address }, options?: MethodOptions): Promise<AssembledTransaction<bigint>>;
}

export class Client extends ContractClient {
  constructor(public readonly options: ContractClientOptions) {
    super(
      new Spec(["AAAABAAAAAAAAAAAAAAAClZhdWx0RXJyb3IAAAAAAAgAAAAAAAAAEkFscmVhZHlJbml0aWFsaXplZAAAAAAAAQAAAAAAAAAOTm90SW5pdGlhbGl6ZWQAAAAAAAIAAAAAAAAADUludmFsaWRBbW91bnQAAAAAAAADAAAAAAAAAA1JbnZhbGlkQXB5QnBzAAAAAAAABAAAAAAAAAASSW5zdWZmaWNpZW50U2hhcmVzAAAAAAAFAAAAAAAAABVJbnN1ZmZpY2llbnRMaXF1aWRpdHkAAAAAAAAGAAAAAAAAAAxVbmF1dGhvcml6ZWQAAAAHAAAAAAAAAAhPdmVyZmxvdwAAAAg=", "AAAAAQAAAAAAAAAAAAAAClZhdWx0U3RhdGUAAAAAAAYAAAAAAAAABWFkbWluAAAAAAAAEwAAAAAAAAAHYXB5X2JwcwAAAAAEAAAAAAAAAA1leGNoYW5nZV9yYXRlAAAAAAAACwAAAAAAAAAObGFzdF91cGRhdGVfdHMAAAAAAAYAAAAAAAAABXRva2VuAAAAAAAAEwAAAAAAAAAMdG90YWxfc2hhcmVzAAAACw==", "AAAABQAAAAAAAAAAAAAADlZhdWx0SW5pdEV2ZW50AAAAAAACAAAABXZhdWx0AAAAAAAABGluaXQAAAADAAAAAAAAAAVhZG1pbgAAAAAAABMAAAAAAAAAAAAAAAV0b2tlbgAAAAAAABMAAAAAAAAAAAAAAAdhcHlfYnBzAAAAAAQAAAAAAAAAAg==", "AAAABQAAAAAAAAAAAAAAEVZhdWx0RGVwb3NpdEV2ZW50AAAAAAAAAgAAAAV2YXVsdAAAAAAAAAdkZXBvc2l0AAAAAAMAAAAAAAAABGZyb20AAAATAAAAAAAAAAAAAAAGYW1vdW50AAAAAAALAAAAAAAAAAAAAAAGc2hhcmVzAAAAAAALAAAAAAAAAAI=", "AAAABQAAAAAAAAAAAAAAElZhdWx0V2l0aGRyYXdFdmVudAAAAAAAAgAAAAV2YXVsdAAAAAAAAAh3aXRoZHJhdwAAAAMAAAAAAAAAAnRvAAAAAAATAAAAAAAAAAAAAAAGc2hhcmVzAAAAAAALAAAAAAAAAAAAAAAMdG90YWxfYW1vdW50AAAACwAAAAAAAAAC", "AAAAAAAAAFNEZXBvc2l0cyB1bmRlcmx5aW5nIHRva2VucyBpbnRvIHRoZSB2YXVsdCBhbmQgbWludHMgeWllbGQtYmVhcmluZyBzaGFyZXMgdG8gYGZyb21gLgAAAAAHZGVwb3NpdAAAAAACAAAAAAAAAARmcm9tAAAAEwAAAAAAAAAGYW1vdW50AAAAAAALAAAAAQAAA+kAAAALAAAH0AAAAApWYXVsdEVycm9yAAA=", "AAAAAAAAAFRCdXJucyBgc2hhcmVzYCBiZWxvbmdpbmcgdG8gYHRvYCBhbmQgdHJhbnNmZXJzIHByaW5jaXBhbCBwbHVzIGFjY3J1ZWQgeWllbGQgdG8gYHRvYC4AAAAId2l0aGRyYXcAAAACAAAAAAAAAAJ0bwAAAAAAEwAAAAAAAAAGc2hhcmVzAAAAAAALAAAAAQAAA+kAAAALAAAH0AAAAApWYXVsdEVycm9yAAA=", "AAAAAAAAACBSZXR1cm5zIHRoZSBjdXJyZW50IHZhdWx0IHN0YXRlLgAAAAlnZXRfc3RhdGUAAAAAAAAAAAAAAQAAA+kAAAfQAAAAClZhdWx0U3RhdGUAAAAAB9AAAAAKVmF1bHRFcnJvcgAA", "AAAAAAAAAFtJbml0aWFsaXplcyB0aGUgZGV0ZXJtaW5pc3RpYyBUZXN0bmV0IHlpZWxkIHZhdWx0IHdpdGggYW4gYWRtaW4sIHVuZGVybHlpbmcgdG9rZW4sIGFuZCBBUFkuAAAAAAppbml0aWFsaXplAAAAAAADAAAAAAAAAAVhZG1pbgAAAAAAABMAAAAAAAAABXRva2VuAAAAAAAAEwAAAAAAAAAHYXB5X2JwcwAAAAAEAAAAAQAAA+kAAAACAAAH0AAAAApWYXVsdEVycm9yAAA=", "AAAAAAAAAF1GdW5kcyB0aGUgVGVzdG5ldCB5aWVsZCByZXNlcnZlIHNvIGRldGVybWluaXN0aWMgeWllbGQgcGF5b3V0cyBhcmUgYmFja2VkIGJ5IHRva2VuIGxpcXVpZGl0eS4AAAAAAAAMZnVuZF9yZXNlcnZlAAAAAgAAAAAAAAAEZnJvbQAAABMAAAAAAAAABmFtb3VudAAAAAAACwAAAAEAAAPpAAAAAgAAB9AAAAAKVmF1bHRFcnJvcgAA", "AAAAAAAAAF5SZXR1cm5zIHRoZSBkZXRlcm1pbmlzdGljIGFjY3J1ZWQgeWllbGQgYWJvdmUgMToxIHBhciBmb3IgYHNoYXJlc2AgYXQgdGhlIGN1cnJlbnQgbGVkZ2VyIHRpbWUuAAAAAAANYWNjcnVlZF95aWVsZAAAAAAAAAEAAAAAAAAABnNoYXJlcwAAAAAACwAAAAEAAAPpAAAACwAAB9AAAAAKVmF1bHRFcnJvcgAA", "AAAAAAAAAFZQcmV2aWV3cyB0aGUgdG90YWwgdW5kZXJseWluZyBhc3NldCB2YWx1ZSAocHJpbmNpcGFsICsgeWllbGQpIHJlZGVlbWFibGUgZm9yIGBzaGFyZXNgLgAAAAAAEHByZXZpZXdfd2l0aGRyYXcAAAABAAAAAAAAAAZzaGFyZXMAAAAAAAsAAAABAAAD6QAAAAsAAAfQAAAAClZhdWx0RXJyb3IAAA==", "AAAAAAAAACxSZXR1cm5zIHRoZSB2YXVsdCBzaGFyZSBiYWxhbmNlIGZvciBgb3duZXJgLgAAABJnZXRfYmFsYW5jZV9zaGFyZXMAAAAAAAEAAAAAAAAABW93bmVyAAAAAAAAEwAAAAEAAAAL"]),
      options
    );
  }

   static deploy<T = Client>(options: MethodOptions & Omit<ContractClientOptions, 'contractId'> & { salt?: Uint8Array; address?: string; } & ({ wasmHash: Uint8Array | string; format?: "hex" | "base64"; externalRef?: never; } | { externalRef: ExternalExecutableRef; wasmHash?: never; format?: never; })): Promise<AssembledTransaction<T>> {
    return ContractClient.deploy(null, options);
  }
  public readonly fromJson = {
    deposit : this.txFromJson<Result<bigint, VaultError>>,  withdraw : this.txFromJson<Result<bigint, VaultError>>,  get_state : this.txFromJson<Result<VaultState, VaultError>>,  initialize : this.txFromJson<Result<null, VaultError>>,  fund_reserve : this.txFromJson<Result<null, VaultError>>,  accrued_yield : this.txFromJson<Result<bigint, VaultError>>,  preview_withdraw : this.txFromJson<Result<bigint, VaultError>>,  get_balance_shares : this.txFromJson<bigint>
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
   * Build a topics filter row for the "VaultInitEvent" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  vaultInitEventEventFilter(): string[] {
    return this.spec.eventTopicFilter("VaultInitEvent");
  }
  /**
   * Build a topics filter row for the "VaultDepositEvent" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  vaultDepositEventEventFilter(): string[] {
    return this.spec.eventTopicFilter("VaultDepositEvent");
  }
  /**
   * Build a topics filter row for the "VaultWithdrawEvent" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  vaultWithdrawEventEventFilter(): string[] {
    return this.spec.eventTopicFilter("VaultWithdrawEvent");
  }
}