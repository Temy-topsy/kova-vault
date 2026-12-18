import { NextResponse } from "next/server";
import {
  Address,
  FeeBumpTransaction,
  Keypair,
  Transaction,
  TransactionBuilder,
  rpc,
} from "@stellar/stellar-sdk";
import {
  ALLOWED_SPONSOR_CONTRACTS,
  STELLAR_NETWORK_PASSPHRASE,
  getSorobanRpcServer,
} from "@/lib/stellar";

/** Maximum fee cap sponsored per Fee-Bump transaction (1.0 XLM in stroops). */
const MAX_SPONSOR_FEE_STROOPS = "10000000";
const MAX_POLL_ATTEMPTS = 15;
const POLL_INTERVAL_MS = 1_500;

interface SponsorRequestBody {
  transactionXdr: string;
}

function parseSponsorBody(body: unknown): SponsorRequestBody | null {
  if (typeof body !== "object" || body === null) {
    return null;
  }
  const record = body as Record<string, unknown>;
  if (
    typeof record.transactionXdr !== "string" ||
    record.transactionXdr.trim().length === 0
  ) {
    return null;
  }
  return { transactionXdr: record.transactionXdr.trim() };
}

/**
 * Enforces a strict contract allowlist so the relayer only sponsors calls to
 * KovaVault's deployed Escrow, Yield Vault, and Testnet USDC contracts.
 */
function isTransactionAllowlisted(innerTx: Transaction): boolean {
  if (innerTx.operations.length === 0) {
    return false;
  }

  for (const op of innerTx.operations) {
    if (op.type !== "invokeHostFunction") {
      return false;
    }

    const hostFn = op.func;
    if (hostFn.type !== "hostFunctionTypeInvokeContract") {
      return false;
    }

    const contractAddress = Address.fromScAddress(
      hostFn.invokeContract.contractAddress
    ).toString();

    if (!ALLOWED_SPONSOR_CONTRACTS.has(contractAddress)) {
      return false;
    }
  }

  return true;
}

async function waitForTransaction(
  server: rpc.Server,
  hash: string
): Promise<rpc.Api.GetTransactionResponse> {
  for (let attempt = 0; attempt < MAX_POLL_ATTEMPTS; attempt += 1) {
    const result = await server.getTransaction(hash);
    if (result.status !== rpc.Api.GetTransactionStatus.NOT_FOUND) {
      return result;
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
  return server.getTransaction(hash);
}

export async function POST(request: Request): Promise<NextResponse> {
  const relayerSecret = process.env.RELAYER_SECRET_KEY?.trim();
  if (!relayerSecret) {
    return NextResponse.json(
      {
        error:
          "RELAYER_SECRET_KEY is not configured. Set it in apps/web/.env.local to enable gasless sponsorship.",
      },
      { status: 503 }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const parsed = parseSponsorBody(rawBody);
  if (!parsed) {
    return NextResponse.json(
      { error: "Invalid request body. Expected { transactionXdr: string }." },
      { status: 400 }
    );
  }

  let relayerKeypair: Keypair;
  try {
    relayerKeypair = Keypair.fromSecret(relayerSecret);
  } catch {
    return NextResponse.json(
      { error: "RELAYER_SECRET_KEY is not a valid Stellar secret key." },
      { status: 500 }
    );
  }

  let innerTx: Transaction | FeeBumpTransaction;
  try {
    innerTx = TransactionBuilder.fromXDR(
      parsed.transactionXdr,
      STELLAR_NETWORK_PASSPHRASE
    );
  } catch {
    return NextResponse.json(
      { error: "Malformed transaction XDR for Stellar Testnet." },
      { status: 400 }
    );
  }

  if (innerTx instanceof FeeBumpTransaction) {
    return NextResponse.json(
      { error: "Nested FeeBumpTransaction is not permitted." },
      { status: 400 }
    );
  }

  if (!isTransactionAllowlisted(innerTx)) {
    return NextResponse.json(
      {
        error:
          "Transaction rejected: only invocations targeting allowlisted KovaVault Testnet contracts are sponsored.",
      },
      { status: 403 }
    );
  }

  try {
    const feeBumpTx = TransactionBuilder.buildFeeBumpTransaction(
      relayerKeypair,
      MAX_SPONSOR_FEE_STROOPS,
      innerTx,
      STELLAR_NETWORK_PASSPHRASE
    );
    feeBumpTx.sign(relayerKeypair);

    const server = getSorobanRpcServer();
    const sendResponse = await server.sendTransaction(feeBumpTx);

    if (sendResponse.status === "ERROR") {
      return NextResponse.json(
        {
          error: "Fee-bump transaction rejected by Stellar Testnet RPC.",
          status: sendResponse.status,
        },
        { status: 502 }
      );
    }

    const txResult = await waitForTransaction(server, sendResponse.hash);
    if (txResult.status === rpc.Api.GetTransactionStatus.FAILED) {
      return NextResponse.json(
        {
          txHash: sendResponse.hash,
          status: txResult.status,
          error: "Sponsored transaction failed on-chain.",
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      txHash: sendResponse.hash,
      status: txResult.status,
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error
        ? error.message
        : "Unexpected fee-bump sponsorship error.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
