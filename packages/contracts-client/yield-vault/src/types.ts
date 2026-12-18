import {Address} from '@stellar/stellar-sdk';

    /**
 * Error Enum: VaultError
 */
export const VaultError = {
  1 : { message: "AlreadyInitialized" },
  2 : { message: "NotInitialized" },
  3 : { message: "InvalidAmount" },
  4 : { message: "InvalidApyBps" },
  5 : { message: "InsufficientShares" },
  6 : { message: "InsufficientLiquidity" },
  7 : { message: "Unauthorized" },
  8 : { message: "Overflow" }
}
export type VaultError = (typeof VaultError)[keyof typeof VaultError];

/**
 * Struct: VaultState
 */
export interface VaultState {
  admin: string;
  apy_bps: number;
  exchange_rate: bigint;
  last_update_ts: bigint;
  token: string;
  total_shares: bigint;
}

/**
 * Event: VaultInitEvent
 */
export interface VaultInitEventEvent {
  name: "VaultInitEvent";
  data: {
    admin?: string;
    token?: string;
    apy_bps?: number;
  };
}

/**
 * Event: VaultDepositEvent
 */
export interface VaultDepositEventEvent {
  name: "VaultDepositEvent";
  data: {
    from?: string;
    amount?: bigint;
    shares?: bigint;
  };
}

/**
 * Event: VaultWithdrawEvent
 */
export interface VaultWithdrawEventEvent {
  name: "VaultWithdrawEvent";
  data: {
    to?: string;
    shares?: bigint;
    total_amount?: bigint;
  };
}
    export type ContractEvent = VaultInitEventEvent | VaultDepositEventEvent | VaultWithdrawEventEvent;
    