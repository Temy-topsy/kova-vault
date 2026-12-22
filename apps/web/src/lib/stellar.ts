import {
  Account,
  Address,
  Asset,
  BASE_FEE,
  Contract,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  rpc,
  scValToNative,
} from "@stellar/stellar-sdk";
import type { ClientOptions as ContractClientOptions } from "@stellar/stellar-sdk/contract";
import {
  Client as EscrowClient,
  InvoiceStatus,
  type Invoice,
} from "@contracts/escrow";
import { Client as YieldVaultClient } from "@contracts/yield-vault";

export { InvoiceStatus, type Invoice };

export const STELLAR_NETWORK =
  process.env.NEXT_PUBLIC_STELLAR_NETWORK ?? "testnet";

export const STELLAR_NETWORK_PASSPHRASE = Networks.TESTNET;

export const STELLAR_RPC_URL =
  process.env.NEXT_PUBLIC_STELLAR_RPC_URL ??
  "https://soroban-testnet.stellar.org";

export const ESCROW_CONTRACT_ID =
  process.env.NEXT_PUBLIC_ESCROW_CONTRACT_ID ??
  "CA34GNIIVU3AH23HORAZ5RTQ5VSTTVQBM2C4D3S3V5BPBFME3DQMUBK6";

export const YIELD_VAULT_CONTRACT_ID =
  process.env.NEXT_PUBLIC_YIELD_VAULT_CONTRACT_ID ??
  "CAU3ZCDNQVCBLDSLGZXD4P3KFVDIVRPOCXC4WQDIU6HWYOVWGFEPKOAC";

export const TEST_USDC_CONTRACT_ID =
  process.env.NEXT_PUBLIC_TEST_USDC_CONTRACT_ID ??
  "CA4EQPJK33ZONT6U64PUNHKPKVVAJT7BC7S274U25MLYQULCANHZWGOB";

/** Deployed admin public key used solely as a read-only simulation source account. */
export const READ_ONLY_SOURCE_PUBLIC_KEY =
  "GDLXXGRPJVXWIOY54474UF7PUXCACDASXVB5KCMPRAYEEK7KKK7LFQDZ";

/** On-chain arbiter / admin public key authorized to call `resolve_dispute`. */
export const ADMIN_PUBLIC_KEY =
  process.env.NEXT_PUBLIC_ADMIN_PUBLIC_KEY?.trim() ||
  READ_ONLY_SOURCE_PUBLIC_KEY;

export const TEST_USDC_ASSET_CODE = "USDC";
export const TEST_USDC_ASSET_ISSUER = READ_ONLY_SOURCE_PUBLIC_KEY;
export const HORIZON_TESTNET_URL = "https://horizon-testnet.stellar.org";

export const ALLOWED_SPONSOR_CONTRACTS: ReadonlySet<string> = new Set([
  ESCROW_CONTRACT_ID,
  YIELD_VAULT_CONTRACT_ID,
  TEST_USDC_CONTRACT_ID,
]);

export const USDC_DECIMALS = 7;
export const USDC_SCALE = BigInt(10_000_000);
export const VAULT_APY_BPS = 450; // 4.50% APY
export const SECONDS_PER_YEAR = BigInt(31_536_000);

/**
 * Computes deterministic 4.50% APY yield accrued in 7-decimal USDC stroops
 * from `fundedAtSecs` up to `nowSecs`.
 */
export function computeLiveYieldStroops(
  principalStroops: bigint,
  fundedAtSecs: bigint,
  nowSecs: number
): bigint {
  if (principalStroops <= BigInt(0) || fundedAtSecs <= BigInt(0)) {
    return BigInt(0);
  }
  const nowBig = BigInt(Math.floor(nowSecs));
  if (nowBig <= fundedAtSecs) {
    return BigInt(0);
  }
  const elapsed = nowBig - fundedAtSecs;
  return (
    (principalStroops * BigInt(VAULT_APY_BPS) * elapsed) /
    (BigInt(10_000) * SECONDS_PER_YEAR)
  );
}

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
 * Reads the live Testnet USDC balance (in 7-decimal stroops) for any G... or C... address.
 */
export async function fetchUsdcBalance(address: string): Promise<bigint> {
  if (!isValidStellarAddress(address)) {
    return BigInt(0);
  }

  const server = getSorobanRpcServer();
  const dummyAccount = new Account(READ_ONLY_SOURCE_PUBLIC_KEY, "0");
  const usdcContract = new Contract(TEST_USDC_CONTRACT_ID);

  const tx = new TransactionBuilder(dummyAccount, {
    fee: BASE_FEE,
    networkPassphrase: STELLAR_NETWORK_PASSPHRASE,
  })
    .addOperation(usdcContract.call("balance", new Address(address).toScVal()))
    .setTimeout(30)
    .build();

  const sim = await server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim) || !sim.result) {
    return BigInt(0);
  }

  const nativeValue: unknown = scValToNative(sim.result.retval);
  if (typeof nativeValue === "bigint") {
    return nativeValue;
  }
  if (typeof nativeValue === "number") {
    return BigInt(nativeValue);
  }
  return BigInt(0);
}

/**
 * Fetches an on-chain Invoice struct by u64 ID via read-only Soroban simulation.
 */
export async function fetchOnChainInvoice(
  invoiceId: bigint
): Promise<Invoice | null> {
  try {
    const client = createEscrowClient({
      publicKey: READ_ONLY_SOURCE_PUBLIC_KEY,
    });
    const tx = await client.get_invoice({ invoice_id: invoiceId });
    if (tx.result.isErr()) {
      return null;
    }
    return tx.result.unwrap();
  } catch {
    return null;
  }
}

/**
 * Previews the current withdrawable value (principal + accrued yield) for vault shares.
 */
export async function fetchPreviewWithdraw(shares: bigint): Promise<bigint> {
  if (shares <= BigInt(0)) {
    return BigInt(0);
  }
  try {
    const client = createYieldVaultClient({
      publicKey: READ_ONLY_SOURCE_PUBLIC_KEY,
    });
    const tx = await client.preview_withdraw({ shares });
    if (tx.result.isErr()) {
      return shares;
    }
    return tx.result.unwrap();
  } catch {
    return shares;
  }
}

/**
 * Ensures a classic G... Testnet account has a trustline for the deployed Testnet USDC SAC.
 * No-ops immediately for C... smart accounts or accounts that already hold the trustline.
 */
export async function ensureUsdcTrustline(
  publicKey: string,
  signXdr: (xdr: string) => Promise<string>
): Promise<void> {
  if (!StrKey.isValidEd25519PublicKey(publicKey)) {
    return;
  }

  // Check Horizon Testnet to see if the account exists and already holds the USDC trustline.
  const acctRes = await fetch(
    `${HORIZON_TESTNET_URL}/accounts/${encodeURIComponent(publicKey)}`
  );
  if (acctRes.status === 404) {
    // Fresh Varial/Freighter Testnet accounts are unfunded until activated by Friendbot.
    const friendbotRes = await fetch(
      `https://friendbot.stellar.org?addr=${encodeURIComponent(publicKey)}`
    );
    if (!friendbotRes.ok) {
      throw new Error(
        "Your Testnet account is not activated yet and Friendbot failed. Please fund it on Stellar Testnet and retry."
      );
    }
  } else if (acctRes.ok) {
    const acctData = (await acctRes.json()) as {
      balances?: Array<{
        asset_type?: string;
        asset_code?: string;
        asset_issuer?: string;
      }>;
    };
    const hasTrustline = (acctData.balances ?? []).some(
      (b) =>
        b.asset_code === TEST_USDC_ASSET_CODE &&
        b.asset_issuer === TEST_USDC_ASSET_ISSUER
    );
    if (hasTrustline) {
      return;
    }
  }

  const server = getSorobanRpcServer();
  const sourceAccount = await server.getAccount(publicKey);
  const usdcAsset = new Asset(TEST_USDC_ASSET_CODE, TEST_USDC_ASSET_ISSUER);

  const tx = new TransactionBuilder(sourceAccount, {
    fee: BASE_FEE,
    networkPassphrase: STELLAR_NETWORK_PASSPHRASE,
  })
    .addOperation(Operation.changeTrust({ asset: usdcAsset }))
    .setTimeout(30)
    .build();

  const signedXdr = await signXdr(tx.toXDR());
  const signedTx = TransactionBuilder.fromXDR(
    signedXdr,
    STELLAR_NETWORK_PASSPHRASE
  );
  const sendRes = await server.sendTransaction(signedTx);

  if (sendRes.status === "ERROR") {
    throw new Error("Failed to establish Testnet USDC trustline.");
  }

  for (let attempt = 0; attempt < 15; attempt += 1) {
    const status = await server.getTransaction(sendRes.hash);
    if (status.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      return;
    }
    if (status.status === rpc.Api.GetTransactionStatus.FAILED) {
      throw new Error("Testnet USDC trustline transaction failed on-chain.");
    }
    await new Promise((resolve) => setTimeout(resolve, 1_200));
  }
}

/**
 * Submits a user-signed XDR transaction to the backend gasless Fee-Bump relayer.
 */
export async function submitSponsoredTransaction(
  signedTransactionXdr: string
): Promise<{ txHash: string; status: string }> {
  const response = await fetch("/api/sponsor", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ transactionXdr: signedTransactionXdr }),
  });

  const data = (await response.json()) as {
    txHash?: string;
    status?: string;
    error?: string;
  };

  if (!response.ok || !data.txHash) {
    throw new Error(data.error ?? "Gasless transaction sponsorship failed.");
  }

  return {
    txHash: data.txHash,
    status: data.status ?? "SUCCESS",
  };
}

/**
 * Converts a 32-byte Uint8Array (Soroban BytesN<32>) into a lowercase 64-char hex string.
 */
export function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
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

export function statusLabel(status: InvoiceStatus): string {
  switch (status) {
    case InvoiceStatus.Created:
      return "Pending";
    case InvoiceStatus.Funded:
      return "Funded";
    case InvoiceStatus.Delivered:
      return "Delivered";
    case InvoiceStatus.Disputed:
      return "Disputed";
    case InvoiceStatus.Released:
      return "Released";
    case InvoiceStatus.Refunded:
      return "Refunded";
  }
}

export const ZERO_HASH_HEX = "0".repeat(64);

/**
 * Formats a duration in seconds into a concise human-readable label (e.g. "7 Days", "2 Minutes").
 */
export function formatDuration(seconds: bigint | number): string {
  const total = typeof seconds === "bigint" ? Number(seconds) : seconds;
  if (!Number.isFinite(total) || total <= 0) {
    return "0 Seconds";
  }
  if (total % 86_400 === 0) {
    const days = total / 86_400;
    return `${days} ${days === 1 ? "Day" : "Days"}`;
  }
  if (total % 3_600 === 0) {
    const hours = total / 3_600;
    return `${hours} ${hours === 1 ? "Hour" : "Hours"}`;
  }
  if (total % 60 === 0) {
    const mins = total / 60;
    return `${mins} ${mins === 1 ? "Minute" : "Minutes"}`;
  }
  return `${total} ${total === 1 ? "Second" : "Seconds"}`;
}

/**
 * Formats remaining seconds as a compact live countdown (e.g. "01:42" or "6d 23:59:10").
 */
export function formatCountdown(remainingSecs: number): string {
  const clamped = Math.max(0, Math.floor(remainingSecs));
  const days = Math.floor(clamped / 86_400);
  const hours = Math.floor((clamped % 86_400) / 3_600);
  const mins = Math.floor((clamped % 3_600) / 60);
  const secs = clamped % 60;

  const mm = String(mins).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");

  if (days > 0) {
    const hh = String(hours).padStart(2, "0");
    return `${days}d ${hh}:${mm}:${ss}`;
  }
  if (hours > 0) {
    const hh = String(hours).padStart(2, "0");
    return `${hh}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

/**
 * Validates that a deliverable URL uses http: or https: to prevent unsafe navigation targets.
 */
export function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function stellarExpertTxUrl(txHash: string): string {
  return `https://stellar.expert/explorer/testnet/tx/${txHash}`;
}

export function stellarExpertContractUrl(contractId: string): string {
  return `https://stellar.expert/explorer/testnet/contract/${contractId}`;
}
