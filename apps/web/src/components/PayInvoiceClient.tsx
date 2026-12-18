"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  UserCheck,
  Wallet,
} from "lucide-react";
import { useWallet } from "@/components/WalletProvider";
import {
  decryptInvoice,
  extractKeyFromHash,
  verifyCommitmentHash,
  type InvoicePayload,
} from "@/lib/crypto";
import {
  ESCROW_CONTRACT_ID,
  InvoiceStatus,
  YIELD_VAULT_CONTRACT_ID,
  bytesToHex,
  createEscrowClient,
  fetchOnChainInvoice,
  fetchPreviewWithdraw,
  formatUsdc,
  statusLabel,
  stellarExpertContractUrl,
  stellarExpertTxUrl,
  submitSponsoredTransaction,
  truncateAddress,
  type Invoice,
} from "@/lib/stellar";
import type { StoredEncryptedInvoice } from "@/lib/invoice-store";

interface PayInvoiceClientProps {
  invoiceId: string;
}

const STEPPER_STAGES = [
  { status: InvoiceStatus.Created, label: "Created" },
  { status: InvoiceStatus.Funded, label: "Escrow Funded" },
  { status: InvoiceStatus.Released, label: "Released" },
] as const;

export function PayInvoiceClient({ invoiceId }: PayInvoiceClientProps) {
  const router = useRouter();
  const {
    address,
    usdcBalance,
    isConnecting,
    connectFreighter,
    createLocalKeypair,
    signXdr,
    refreshBalance,
    showToast,
  } = useWallet();

  const [storedInvoice, setStoredInvoice] =
    useState<StoredEncryptedInvoice | null>(null);
  const [onChainInvoice, setOnChainInvoice] = useState<Invoice | null>(null);
  const [decryptedPayload, setDecryptedPayload] =
    useState<InvoicePayload | null>(null);
  const [commitmentVerified, setCommitmentVerified] = useState<boolean | null>(
    null
  );
  const [decryptWarning, setDecryptWarning] = useState<string | null>(null);
  const [accruedYield, setAccruedYield] = useState<bigint>(BigInt(0));
  const [isLoading, setIsLoading] = useState(true);
  const [activeAction, setActiveAction] = useState<
    "fund" | "release" | "dispute" | null
  >(null);
  const [lastTxHash, setLastTxHash] = useState<string | null>(null);

  const loadInvoiceData = useCallback(
    async (options: { silent?: boolean } = {}) => {
      if (!options.silent) {
        setIsLoading(true);
      }
      setDecryptWarning(null);

    try {
      // 1. Fetch encrypted ciphertext blob from /api/invoices/[id].
      const apiRes = await fetch(
        `/api/invoices/${encodeURIComponent(invoiceId)}`,
        { cache: "no-store" }
      );
      let stored: StoredEncryptedInvoice | null = null;
      if (apiRes.ok) {
        const json = (await apiRes.json()) as {
          invoice?: StoredEncryptedInvoice;
        };
        stored = json.invoice ?? null;
      }
      setStoredInvoice(stored);

      // 2. Fetch live on-chain Invoice struct from Soroban EscrowContract.
      let onChain: Invoice | null = null;
      if (/^\d+$/.test(invoiceId)) {
        onChain = await fetchOnChainInvoice(BigInt(invoiceId));
      }
      setOnChainInvoice(onChain);

      // 3. Fetch live accrued yield if escrow is Funded.
      if (
        onChain &&
        onChain.status === InvoiceStatus.Funded &&
        onChain.yield_shares > BigInt(0)
      ) {
        const withdrawable = await fetchPreviewWithdraw(onChain.yield_shares);
        setAccruedYield(
          withdrawable > onChain.amount
            ? withdrawable - onChain.amount
            : BigInt(0)
        );
      } else {
        setAccruedYield(BigInt(0));
      }

      // 4. Verify on-chain commitment hash and decrypt locally with #key=...
      if (!stored) {
        setCommitmentVerified(null);
        setDecryptedPayload(null);
        if (!onChain) {
          setDecryptWarning(
            `Invoice #${invoiceId} was not found in encrypted storage or on Stellar Testnet.`
          );
        } else {
          setDecryptWarning(
            "On-chain escrow exists, but off-chain encrypted metadata was not found in local storage."
          );
        }
        return;
      }

      const expectedHashHex = onChain
        ? bytesToHex(onChain.metadata_hash)
        : stored.metadataHashHex;

      const isHashValid = await verifyCommitmentHash(
        {
          ciphertext: stored.ciphertext,
          iv: stored.iv,
          salt: stored.salt,
        },
        expectedHashHex
      );
      setCommitmentVerified(isHashValid);

      if (!isHashValid) {
        setDecryptedPayload(null);
        setDecryptWarning(
          "Commitment hash mismatch: the encrypted invoice payload does not match the on-chain SHA-256 hash and may have been tampered with."
        );
        return;
      }

      const shareableKey = extractKeyFromHash(window.location.hash);
      if (!shareableKey) {
        setDecryptedPayload(null);
        setDecryptWarning(
          "Decryption key missing from URL fragment (#key=...). Ask the freelancer for the complete shareable payment link to view private invoice details."
        );
        return;
      }

      try {
        const payload = await decryptInvoice(
          {
            ciphertext: stored.ciphertext,
            iv: stored.iv,
            salt: stored.salt,
          },
          shareableKey
        );
        setDecryptedPayload(payload);
      } catch (error: unknown) {
        setDecryptedPayload(null);
        setDecryptWarning(
          error instanceof Error
            ? error.message
            : "Could not decrypt invoice payload with the provided URL key."
        );
      }
    } finally {
      setIsLoading(false);
    }
  }, [invoiceId]);

  useEffect(() => {
    void loadInvoiceData();
  }, [loadInvoiceData]);

  const executeEscrowAction = async (
    action: "fund" | "release" | "dispute"
  ) => {
    if (!address) {
      showToast({
        type: "error",
        message:
          "Connect Freighter or click '1-Click Local Key' in the header first.",
      });
      return;
    }

    if (!onChainInvoice) {
      showToast({
        type: "error",
        message: "On-chain escrow invoice not found.",
      });
      return;
    }

    setActiveAction(action);
    try {
      const escrowClient = createEscrowClient({ publicKey: address });
      let assembledXdr: string;

      if (action === "fund") {
        if (usdcBalance !== null && usdcBalance < onChainInvoice.amount) {
          throw new Error(
            `Insufficient Testnet USDC balance ($${formatUsdc(usdcBalance)} available, $${formatUsdc(onChainInvoice.amount)} required). Click 'Get 1,000 Test USDC' in the top bar first.`
          );
        }
        const assembled = await escrowClient.fund_escrow({
          client: address,
          invoice_id: onChainInvoice.id,
        });
        if (assembled.result.isErr()) {
          throw new Error(
            `Fund escrow rejected: ${assembled.result.unwrapErr().message}`
          );
        }
        assembledXdr = assembled.toXDR();
      } else if (action === "release") {
        const assembled = await escrowClient.approve_release({
          client: address,
          invoice_id: onChainInvoice.id,
        });
        if (assembled.result.isErr()) {
          throw new Error(
            `Approve release rejected: ${assembled.result.unwrapErr().message}`
          );
        }
        assembledXdr = assembled.toXDR();
      } else {
        const assembled = await escrowClient.raise_dispute({
          caller: address,
          invoice_id: onChainInvoice.id,
        });
        if (assembled.result.isErr()) {
          throw new Error(
            `Raise dispute rejected: ${assembled.result.unwrapErr().message}`
          );
        }
        assembledXdr = assembled.toXDR();
      }

      const signedXdr = await signXdr(assembledXdr);
      const { txHash } = await submitSponsoredTransaction(signedXdr);
      setLastTxHash(txHash);

      const actionSuccessLabel =
        action === "fund"
          ? "Escrow funded gaslessly and routed into the 4.50% APY yield vault."
          : action === "release"
          ? "Payout and yield share released to the freelancer."
          : "Dispute raised. Escrow funds are frozen pending arbiter resolution.";

      showToast({
        type: "success",
        message: actionSuccessLabel,
        txHash,
      });

      const targetStatus =
        action === "fund"
          ? InvoiceStatus.Funded
          : action === "release"
          ? InvoiceStatus.Released
          : InvoiceStatus.Disputed;

      // Poll Soroban RPC briefly until the closed ledger reflects the updated invoice status.
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const latest = await fetchOnChainInvoice(onChainInvoice.id);
        if (latest && latest.status === targetStatus) {
          setOnChainInvoice(latest);
          if (latest.status !== InvoiceStatus.Funded) {
            setAccruedYield(BigInt(0));
          }
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 1_200));
      }

      await Promise.all([
        loadInvoiceData({ silent: true }),
        refreshBalance(),
      ]);
      router.refresh();
    } catch (error: unknown) {
      const rawMessage =
        error instanceof Error
          ? error.message
          : "Gasless escrow transaction failed.";
      const friendlyMessage = rawMessage.includes("Error(Contract, #10)")
        ? "Insufficient Testnet USDC balance to fund this escrow. Click 'Get 1,000 Test USDC' in the top bar first."
        : rawMessage.includes("Error(Contract, #13)")
        ? "Missing Testnet USDC trustline. Click 'Get 1,000 Test USDC' in the top bar to add it automatically."
        : rawMessage;
      showToast({
        type: "error",
        message: friendlyMessage,
      });
    } finally {
      setActiveAction(null);
    }
  };

  if (isLoading) {
    return (
      <div className="mx-auto flex max-w-3xl items-center justify-center gap-2 rounded-lg border border-[#E4E4E7] bg-white p-12 text-sm text-[#52525B]">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading on-chain escrow &amp; verifying cryptographic commitment...
      </div>
    );
  }

  const currentStatus = onChainInvoice ? onChainInvoice.status : null;
  const isFreelancer = Boolean(
    address && onChainInvoice && address === onChainInvoice.freelancer
  );
  const isClient = Boolean(
    address && onChainInvoice && onChainInvoice.client === address
  );
  const isProspectiveClient = Boolean(
    address &&
      onChainInvoice &&
      currentStatus === InvoiceStatus.Created &&
      !isFreelancer
  );

  const canFund = Boolean(
    address &&
      onChainInvoice &&
      currentStatus === InvoiceStatus.Created &&
      !isFreelancer
  );
  const canRelease = Boolean(
    address &&
      onChainInvoice &&
      currentStatus === InvoiceStatus.Funded &&
      isClient
  );
  const canDispute = Boolean(
    address &&
      onChainInvoice &&
      currentStatus === InvoiceStatus.Funded &&
      (isClient || isFreelancer)
  );

  const roleBadge = !address
    ? {
        label: "Not Connected (Read-Only)",
        className: "border-[#E4E4E7] bg-[#FAFAFA] text-[#52525B]",
      }
    : isFreelancer
    ? {
        label: "Viewing as Freelancer (Issuer)",
        className: "border-[#D4D4D8] bg-[#F4F4F5] text-[#09090B]",
      }
    : isClient
    ? {
        label: "Viewing as Client (Payer)",
        className: "border-[#BAE6FD] bg-[#F0F9FF] text-[#0284C7]",
      }
    : isProspectiveClient
    ? {
        label: "Connected as Prospective Client",
        className: "border-[#A7F3D0] bg-[#ECFDF5] text-[#059669]",
      }
    : {
        label: "Viewing as Observer (Read-Only)",
        className: "border-[#E4E4E7] bg-[#FAFAFA] text-[#52525B]",
      };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E4E4E7] pb-5">
        <div>
          <p className="font-mono-tabular text-xs uppercase tracking-wider text-[#52525B]">
            Gasless Escrow Checkout
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#09090B]">
            Invoice <span className="font-mono-tabular">#{invoiceId}</span>
          </h1>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadInvoiceData()}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#E4E4E7] bg-white px-2.5 py-1.5 text-xs font-medium text-[#52525B] hover:text-[#09090B]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          {currentStatus !== null && (
            <span
              className={`font-mono-tabular rounded border px-2.5 py-1 text-xs font-medium ${
                currentStatus === InvoiceStatus.Funded
                  ? "border-[#BAE6FD] bg-[#F0F9FF] text-[#0284C7]"
                  : currentStatus === InvoiceStatus.Released
                  ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#059669]"
                  : currentStatus === InvoiceStatus.Disputed
                  ? "border-[#FECACA] bg-[#FEF2F2] text-[#DC2626]"
                  : "border-[#FDE68A] bg-[#FFFBEB] text-[#D97706]"
              }`}
            >
              {statusLabel(currentStatus)}
            </span>
          )}
        </div>
      </div>

      {/* Escrow Status Stepper */}
      {onChainInvoice && (
        <div className="grid grid-cols-3 gap-3">
          {STEPPER_STAGES.map((stage, idx) => {
            const isComplete =
              currentStatus === InvoiceStatus.Released ||
              (currentStatus === InvoiceStatus.Funded && idx <= 1) ||
              (currentStatus === InvoiceStatus.Disputed && idx <= 1) ||
              (currentStatus === InvoiceStatus.Created && idx === 0);

            return (
              <div
                key={stage.label}
                className={`rounded-md border px-4 py-3 ${
                  isComplete
                    ? "border-[#09090B] bg-white"
                    : "border-[#E4E4E7] bg-[#FAFAFA]"
                }`}
              >
                <p className="font-mono-tabular text-[11px] text-[#52525B]">
                  Step 0{idx + 1}
                </p>
                <p
                  className={`mt-0.5 text-xs font-semibold ${
                    isComplete ? "text-[#09090B]" : "text-[#A1A1AA]"
                  }`}
                >
                  {stage.label}
                </p>
              </div>
            );
          })}
        </div>
      )}

      {/* Commitment Verification & Decrypted Invoice Details */}
      <section className="rounded-lg border border-[#E4E4E7] bg-white p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-3.5 py-2.5">
          <div className="flex items-center gap-2 text-xs text-[#52525B]">
            <UserCheck className="h-3.5 w-3.5 text-[#09090B]" />
            <span>Session Role</span>
          </div>
          <span
            className={`font-mono-tabular inline-flex items-center rounded border px-2.5 py-0.5 text-xs font-medium ${roleBadge.className}`}
          >
            {roleBadge.label}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E4E7] pb-4">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-[#09090B]" />
            <h2 className="text-sm font-semibold text-[#09090B]">
              Confidential Invoice Details
            </h2>
          </div>

          {commitmentVerified === true && (
            <span className="font-mono-tabular inline-flex items-center gap-1.5 text-xs font-medium text-[#059669]">
              <ShieldCheck className="h-3.5 w-3.5" />
              On-Chain SHA-256 Verified
            </span>
          )}
          {commitmentVerified === false && (
            <span className="font-mono-tabular inline-flex items-center gap-1.5 text-xs font-medium text-[#DC2626]">
              <ShieldAlert className="h-3.5 w-3.5" />
              Commitment Mismatch
            </span>
          )}
        </div>

        {decryptWarning ? (
          <div className="flex items-start gap-3 rounded-md border border-[#FDE68A] bg-[#FFFBEB] p-4">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" />
            <div className="space-y-1 text-xs text-[#92400E]">
              <p className="font-semibold">Decryption Notice</p>
              <p className="leading-relaxed">{decryptWarning}</p>
            </div>
          </div>
        ) : decryptedPayload ? (
          <div className="space-y-4">
            <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
              <div>
                <h3 className="text-lg font-semibold text-[#09090B]">
                  {decryptedPayload.title}
                </h3>
                {decryptedPayload.clientLabel && (
                  <p className="mt-0.5 text-xs text-[#52525B]">
                    Billed to: {decryptedPayload.clientLabel}
                  </p>
                )}
              </div>
              {onChainInvoice && (
                <div className="sm:text-right">
                  <p className="text-xs text-[#52525B]">Invoice Amount</p>
                  <p className="font-mono-tabular text-2xl font-semibold text-[#09090B]">
                    ${formatUsdc(onChainInvoice.amount)}{" "}
                    <span className="text-xs font-normal text-[#52525B]">
                      USDC
                    </span>
                  </p>
                </div>
              )}
            </div>

            <div className="rounded-md border border-[#E4E4E7] bg-[#FAFAFA] p-4">
              <p className="text-xs font-medium text-[#52525B]">
                Deliverable Scope
              </p>
              <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-[#09090B]">
                {decryptedPayload.description}
              </p>
            </div>
          </div>
        ) : null}

        {/* Yield Readout for Funded Escrows */}
        {onChainInvoice && currentStatus === InvoiceStatus.Funded && (
          <div className="flex flex-col justify-between gap-3 rounded-md border border-[#A7F3D0] bg-[#ECFDF5] p-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2.5">
              <TrendingUp className="h-4 w-4 text-[#059669]" />
              <div>
                <p className="text-xs font-semibold text-[#065F46]">
                  Yield Accrued (4.50% APY)
                </p>
                <p className="text-xs text-[#047857]">
                  Locked principal is actively earning yield in the Soroban
                  vault.
                </p>
              </div>
            </div>
            <p className="font-mono-tabular text-lg font-semibold text-[#059669]">
              +${formatUsdc(accruedYield, 6)} USDC
            </p>
          </div>
        )}

        {/* Escrow Action Buttons */}
        {onChainInvoice && (
          <div className="space-y-3 border-t border-[#E4E4E7] pt-5">
            {!address &&
            (currentStatus === InvoiceStatus.Created ||
              currentStatus === InvoiceStatus.Funded) ? (
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <p className="text-xs text-[#52525B]">
                  Sign in with your Stellar wallet to fund, approve, or dispute
                  this escrow with zero XLM gas.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void connectFreighter()}
                    disabled={isConnecting}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#09090B] transition-colors hover:bg-[#FAFAFA] disabled:opacity-50"
                  >
                    <Wallet className="h-3.5 w-3.5 text-[#52525B]" />
                    Connect Wallet
                  </button>
                  <button
                    type="button"
                    onClick={() => void createLocalKeypair()}
                    disabled={isConnecting}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#0F172A] px-3.5 py-2 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    {isConnecting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <KeyRound className="h-3.5 w-3.5" />
                    )}
                    {isConnecting ? "Activating..." : "1-Click Local Key"}
                  </button>
                </div>
              </div>
            ) : currentStatus === InvoiceStatus.Created ? (
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <p className="text-xs text-[#52525B]">
                  {isFreelancer
                    ? "You are viewing your own unpaid invoice as the Freelancer (Issuer). Share this link with your client or switch wallets to fund the escrow."
                    : "Zero XLM gas required. Principal locks into Soroban escrow until you approve release."}
                </p>
                <button
                  type="button"
                  onClick={() => void executeEscrowAction("fund")}
                  disabled={!canFund || activeAction !== null}
                  className="inline-flex shrink-0 items-center gap-2 rounded-md bg-[#0F172A] px-4 py-2.5 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {activeAction === "fund" && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  Fund Escrow (Gasless): ${formatUsdc(onChainInvoice.amount)}{" "}
                  USDC
                </button>
              </div>
            ) : currentStatus === InvoiceStatus.Funded ? (
              <div className="space-y-3">
                {!isClient && (
                  <p className="text-xs text-[#52525B]">
                    {isFreelancer
                      ? "Only the paying client can approve and release funds. As the issuer, you may raise a dispute if needed."
                      : "Only the paying client or issuing freelancer can act on this funded escrow."}
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => void executeEscrowAction("dispute")}
                    disabled={!canDispute || activeAction !== null}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#FECACA] bg-white px-3.5 py-2 text-xs font-medium text-[#DC2626] transition-colors hover:bg-[#FEF2F2] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {activeAction === "dispute" && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    Raise Dispute
                  </button>
                  <button
                    type="button"
                    onClick={() => void executeEscrowAction("release")}
                    disabled={!canRelease || activeAction !== null}
                    className="inline-flex items-center gap-2 rounded-md bg-[#059669] px-4 py-2.5 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {activeAction === "release" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    Approve &amp; Release (Gasless)
                  </button>
                </div>
              </div>
            ) : currentStatus === InvoiceStatus.Released ? (
              <p className="text-xs font-medium text-[#059669]">
                Escrow settled. Net principal and freelancer yield share have
                been transferred on-chain.
              </p>
            ) : currentStatus === InvoiceStatus.Disputed ? (
              <p className="text-xs font-medium text-[#DC2626]">
                Escrow is frozen under dispute pending arbiter resolution.
              </p>
            ) : (
              <p className="text-xs font-medium text-[#52525B]">
                Escrow has been refunded to the client.
              </p>
            )}
          </div>
        )}
      </section>

      {/* On-Chain Proof Card */}
      <section className="rounded-lg border border-[#E4E4E7] bg-white p-6">
        <h2 className="border-b border-[#E4E4E7] pb-3 text-xs font-semibold uppercase tracking-wider text-[#52525B]">
          On-Chain Ledger Proof (Stellar Testnet)
        </h2>
        <dl className="divide-y divide-[#E4E4E7] text-xs">
          {onChainInvoice && (
            <>
              <div className="flex justify-between py-2.5">
                <dt className="text-[#52525B]">Freelancer</dt>
                <dd className="font-mono-tabular text-[#09090B]">
                  {truncateAddress(onChainInvoice.freelancer, 8, 6)}
                </dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-[#52525B]">Client</dt>
                <dd className="font-mono-tabular text-[#09090B]">
                  {onChainInvoice.client
                    ? truncateAddress(onChainInvoice.client, 8, 6)
                    : "Unfunded"}
                </dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-[#52525B]">On-Chain Commitment</dt>
                <dd className="font-mono-tabular text-[#09090B]">
                  {truncateAddress(
                    bytesToHex(onChainInvoice.metadata_hash),
                    10,
                    8
                  )}
                </dd>
              </div>
            </>
          )}
          <div className="flex justify-between py-2.5">
            <dt className="text-[#52525B]">Escrow Contract</dt>
            <dd className="font-mono-tabular">
              <a
                href={stellarExpertContractUrl(ESCROW_CONTRACT_ID)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[#0284C7] hover:underline"
              >
                {truncateAddress(ESCROW_CONTRACT_ID, 8, 6)}
                <ExternalLink className="h-3 w-3" />
              </a>
            </dd>
          </div>
          <div className="flex justify-between py-2.5">
            <dt className="text-[#52525B]">Yield Vault Contract</dt>
            <dd className="font-mono-tabular">
              <a
                href={stellarExpertContractUrl(YIELD_VAULT_CONTRACT_ID)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[#0284C7] hover:underline"
              >
                {truncateAddress(YIELD_VAULT_CONTRACT_ID, 8, 6)}
                <ExternalLink className="h-3 w-3" />
              </a>
            </dd>
          </div>
          {lastTxHash && (
            <div className="flex justify-between py-2.5">
              <dt className="text-[#52525B]">Latest Transaction</dt>
              <dd className="font-mono-tabular">
                <a
                  href={stellarExpertTxUrl(lastTxHash)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[#059669] hover:underline"
                >
                  {truncateAddress(lastTxHash, 10, 8)}
                  <ExternalLink className="h-3 w-3" />
                </a>
              </dd>
            </div>
          )}
          {storedInvoice && !onChainInvoice && (
            <div className="flex justify-between py-2.5">
              <dt className="text-[#52525B]">Stored Commitment</dt>
              <dd className="font-mono-tabular text-[#09090B]">
                {truncateAddress(storedInvoice.metadataHashHex, 10, 8)}
              </dd>
            </div>
          )}
        </dl>

        <div className="mt-4 pt-3 border-t border-[#E4E4E7]">
          <Link
            href="/dashboard"
            className="text-xs font-medium text-[#09090B] hover:underline"
          >
            Back to Freelancer Dashboard
          </Link>
        </div>
      </section>
    </div>
  );
}
