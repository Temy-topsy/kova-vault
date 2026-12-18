import { Networks, StrKey, rpc } from "@stellar/stellar-sdk";
import type { ClientOptions as ContractClientOptions } from "@stellar/stellar-sdk/contract";
import { Client as EscrowClient } from "@contracts/escrow";
import { Client as YieldVaultClient } from "@contracts/yield-vault";

export const STELLAR_NETWORK =
  process.env.NEXT_PUBLIC_STELLAR_NETWORK ?? "testnet";

export const STELLAR_NETWORK_PASSPHRASE = Networks.TESTNET;

export const STELLAR_RPC_URL =
  process.env.NEXT_PUBLIC_STELLAR_RPC_URL ??
  "https://soroban-testnet.stellar.org";

export const ESCROW_CONTRACT_ID =
  process.env.NEXT_PUBLIC_ESCROW_CONTRACT_ID ??
  "CCKXPGUDG4TWOP5MCMK3WIUMBJ3MHLQZMH5ITSK4Z5SQUJTGMW4ASGPL";

export const YIELD_VAULT_CONTRACT_ID =
  process.env.NEXT_PUBLIC_YIELD_VAULT_CONTRACT_ID ??
  "CAU3ZCDNQVCBLDSLGZXD4P3KFVDIVRPOCXC4WQDIU6HWYOVWGFEPKOAC";

export const TEST_USDC_CONTRACT_ID =
  process.env.NEXT_PUBLIC_TEST_USDC_CONTRACT_ID ??
  "CA4EQPJK33ZONT6U64PUNHKPKVVAJT7BC7S274U25MLYQULCANHZWGOB";

export const ALLOWED_SPONSOR_CONTRACTS: ReadonlySet<string> = new Set([
  ESCROW_CONTRACT_ID,
  YIELD_VAULT_CONTRACT_ID,
  TEST_USDC_CONTRACT_ID,
]);

export const USDC_DECIMALS = 7;
export const USDC_SCALE = BigInt(10_000_000);

export type ContractClientOverrides = Partial<
  Pick<ContractClientOptions, "publicKey" | "signTransaction" | "signAuthEntry">
>;

/**
 * Returns a configured Soroban RPC server client pointing to Stellar Testnet.
 */
export function getSorobanRpcServer(): rpc.Server {
  return new rpc.Server(STELLAR_RPC_URL, {
    allowHttp: STELLAR_RPC_URL.startsWith("http://"),
  });
}

/**
 * Instantiates the typed Escrow contract client bound to the deployed Testnet contract ID.
 */
export function createEscrowClient(
  overrides: ContractClientOverrides = {}
): EscrowClient {
  return new EscrowClient({
    contractId: ESCROW_CONTRACT_ID,
    networkPassphrase: STELLAR_NETWORK_PASSPHRASE,
    rpcUrl: STELLAR_RPC_URL,
    ...overrides,
  });
}

/**
 * Instantiates the typed Yield Vault contract client bound to the deployed Testnet contract ID.
 */
export function createYieldVaultClient(
  overrides: ContractClientOverrides = {}
): YieldVaultClient {
  return new YieldVaultClient({
    contractId: YIELD_VAULT_CONTRACT_ID,
    networkPassphrase: STELLAR_NETWORK_PASSPHRASE,
    rpcUrl: STELLAR_RPC_URL,
    ...overrides,
  });
}

/**
 * Formats a 7-decimal Stellar USDC stroop amount as a human-readable string (e.g. "1,045.00").
 */
export function formatUsdc(stroops: bigint, fractionDigits = 2): string {
  const clampedDigits = Math.max(0, Math.min(USDC_DECIMALS, fractionDigits));
  const negative = stroops < BigInt(0);
  const abs = negative ? -stroops : stroops;

  const whole = abs / USDC_SCALE;
  const remainder = abs % USDC_SCALE;

  const wholeFormatted = whole
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");

  if (clampedDigits === 0) {
    return `${negative ? "-" : ""}${wholeFormatted}`;
  }

  const fractionalFull = remainder.toString().padStart(USDC_DECIMALS, "0");
  const fractional = fractionalFull.slice(0, clampedDigits);
  return `${negative ? "-" : ""}${wholeFormatted}.${fractional}`;
}

/**
 * Parses a decimal USDC string (e.g. "1000.50") into 7-decimal stroops (BigInt).
 */
export function parseUsdc(input: string): bigint {
  const cleaned = input.trim().replace(/,/g, "");
  if (!/^\d+(\.\d{1,7})?$/.test(cleaned)) {
    throw new Error(
      "Invalid USDC amount. Provide a positive number with up to 7 decimal places."
    );
  }

  const [wholePart, fractionalPart = ""] = cleaned.split(".");
  const paddedFraction = fractionalPart.padEnd(USDC_DECIMALS, "0");
  return BigInt(wholePart) * USDC_SCALE + BigInt(paddedFraction);
}

/**
 * Truncates a Stellar G... or C... address for ledger display (e.g. "CCKXPG...ASGPL").
 */
export function truncateAddress(
  address: string,
  prefixLength = 6,
  suffixLength = 5
): string {
  if (address.length <= prefixLength + suffixLength + 3) {
    return address;
  }
  return `${address.slice(0, prefixLength)}...${address.slice(-suffixLength)}`;
}

/**
 * Validates a Stellar Ed25519 account (`G...`) or Soroban contract (`C...`) address.
 */
export function isValidStellarAddress(address: string): boolean {
  return (
    StrKey.isValidEd25519PublicKey(address) || StrKey.isValidContract(address)
  );
}

export function stellarExpertTxUrl(txHash: string): string {
  return `https://stellar.expert/explorer/testnet/tx/${txHash}`;
}

export function stellarExpertContractUrl(contractId: string): string {
  return `https://stellar.expert/explorer/testnet/contract/${contractId}`;
}
