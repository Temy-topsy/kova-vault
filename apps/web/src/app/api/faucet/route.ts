import { NextResponse } from "next/server";
import {
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  TransactionBuilder,
  nativeToScVal,
  rpc,
} from "@stellar/stellar-sdk";
import {
  STELLAR_NETWORK_PASSPHRASE,
  TEST_USDC_CONTRACT_ID,
  USDC_SCALE,
  getSorobanRpcServer,
  isValidStellarAddress,
} from "@/lib/stellar";

const FAUCET_AMOUNT_DISPLAY = "1000";
const FAUCET_AMOUNT_STROOPS = BigInt(1_000) * USDC_SCALE;
const MAX_POLL_ATTEMPTS = 15;
const POLL_INTERVAL_MS = 1_500;

interface FaucetRequestBody {
  destination: string;
}

function parseFaucetBody(body: unknown): FaucetRequestBody | null {
  if (typeof body !== "object" || body === null) {
    return null;
  }
  const record = body as Record<string, unknown>;
  if (typeof record.destination !== "string") {
    return null;
  }
  const destination = record.destination.trim();
  if (!isValidStellarAddress(destination)) {
    return null;
  }
  return { destination };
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
          "RELAYER_SECRET_KEY is not configured. Set it in apps/web/.env.local to enable Testnet USDC minting.",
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

  const parsed = parseFaucetBody(rawBody);
  if (!parsed) {
    return NextResponse.json(
      {
        error:
          "Invalid destination address. Expected a valid Stellar G... or C... address.",
      },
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

  try {
    const server = getSorobanRpcServer();
    const sourceAccount = await server.getAccount(relayerKeypair.publicKey());
    const usdcContract = new Contract(TEST_USDC_CONTRACT_ID);

    const tx = new TransactionBuilder(sourceAccount, {
      fee: BASE_FEE,
      networkPassphrase: STELLAR_NETWORK_PASSPHRASE,
    })
      .addOperation(
        usdcContract.call(
          "mint",
          new Address(parsed.destination).toScVal(),
          nativeToScVal(FAUCET_AMOUNT_STROOPS, { type: "i128" })
        )
      )
      .setTimeout(30)
      .build();

    const prepared = await server.prepareTransaction(tx);
    prepared.sign(relayerKeypair);

    const sendResponse = await server.sendTransaction(prepared);
    if (sendResponse.status === "ERROR") {
      return NextResponse.json(
        { error: "Failed to submit faucet mint transaction to Stellar Testnet." },
        { status: 502 }
      );
    }

    const txResult = await waitForTransaction(server, sendResponse.hash);
    if (txResult.status === rpc.Api.GetTransactionStatus.FAILED) {
      return NextResponse.json(
        {
          error: "Testnet USDC mint transaction failed on-chain.",
          txHash: sendResponse.hash,
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      txHash: sendResponse.hash,
      amount: FAUCET_AMOUNT_DISPLAY,
    });
  } catch (error: unknown) {
    const rawMessage =
      error instanceof Error ? error.message : "Unexpected faucet error.";
    const message = rawMessage.includes("Error(Contract, #13)")
      ? "Destination account is missing a Testnet USDC trustline. Please retry from the UI to add it automatically."
      : rawMessage;
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
