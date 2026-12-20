"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Check,
  ExternalLink,
  Loader2,
  RefreshCw,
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

type RecoveryKind = "missing_key" | "tampered" | "not_found" | null;

function statusBadgeClass(status: InvoiceStatus | null): string {
  switch (status) {
    case InvoiceStatus.Funded:
      return "bg-[#E8F7EE] border-[#BFE6CE] text-[#1F3D33]";
    case InvoiceStatus.Released:
      return "bg-[#1F3D33] border-[#1F3D33] text-[#F8FAF9]";
    case InvoiceStatus.Disputed:
      return "bg-[#F9EFF4] border-[#DFC4D2] text-[#806172]";
    case InvoiceStatus.Refunded:
      return "bg-[#F1F5F3] border-[#DCE5DF] text-[#4B5E56]";
    case InvoiceStatus.Created:
    default:
      return "bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]";
  }
}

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
  const [recoveryKind, setRecoveryKind] = useState<RecoveryKind>(null);
  const [pastedLink, setPastedLink] = useState("");
  const [showPasteInput, setShowPasteInput] = useState(false);

  const [accruedYield, setAccruedYield] = useState<bigint>(BigInt(0));
  const [isLoading, setIsLoading] = useState(true);
  const [activeAction, setActiveAction] = useState<
    "fund" | "release" | "dispute" | null
  >(null);
  const [lastTxHash, setLastTxHash] = useState<string | null>(null);

  const loadInvoiceData = useCallback(
    async (options: { silent?: boolean; overrideKey?: string } = {}) => {
      if (!options.silent) {
        setIsLoading(true);
      }
      setRecoveryKind(null);

      try {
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

        let onChain: Invoice | null = null;
        if (/^\d+$/.test(invoiceId)) {
          onChain = await fetchOnChainInvoice(BigInt(invoiceId));
        }
        setOnChainInvoice(onChain);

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

        if (!stored) {
          setCommitmentVerified(null);
          setDecryptedPayload(null);
          setRecoveryKind("not_found");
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
          setRecoveryKind("tampered");
          return;
        }

        const shareableKey =
          options.overrideKey ?? extractKeyFromHash(window.location.hash);
        if (!shareableKey) {
          setDecryptedPayload(null);
          setRecoveryKind("missing_key");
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
          setRecoveryKind(null);
        } catch {
          setDecryptedPayload(null);
          setRecoveryKind("tampered");
        }
      } finally {
        setIsLoading(false);
      }
    },
    [invoiceId]
  );

  useEffect(() => {
    void loadInvoiceData();
  }, [loadInvoiceData]);

  const handleApplyPastedLink = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const extracted = extractKeyFromHash(pastedLink.trim());
    if (!extracted) {
      showToast({
        type: "error",
        message: "No valid #key= found in the pasted link.",
      });
      return;
    }
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}#key=${extracted}`
    );
    setShowPasteInput(false);
    setPastedLink("");
    await loadInvoiceData({ silent: true, overrideKey: extracted });
  };

  const executeEscrowAction = async (
    action: "fund" | "release" | "dispute"
  ) => {
    if (!address) {
      showToast({
        type: "error",
        message: "Connect Freighter or create a 1-Click Local Key first.",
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
            `Balance $${formatUsdc(usdcBalance)} is below $${formatUsdc(
              onChainInvoice.amount
            )}. Tap +1,000 USDC in the top bar.`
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
          ? "Escrow funded. Yield is now accruing."
          : action === "release"
          ? "Payout and yield released to freelancer."
          : "Dispute raised. Funds frozen for arbiter.";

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
        ? "Insufficient USDC balance. Tap +1,000 USDC first."
        : rawMessage.includes("Error(Contract, #13)")
        ? "Missing USDC trustline. Tap +1,000 USDC to add it automatically."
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
      <div className="my-auto flex items-center justify-center gap-2.5 py-16 text-sm text-[#4B5E56]">
        <Loader2 className="h-4 w-4 animate-spin text-[#1F3D33]" />
        Loading invoice...
      </div>
    );
  }

  const currentStatus = onChainInvoice ? onChainInvoice.status : null;
  const isTampered = recoveryKind === "tampered" || commitmentVerified === false;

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

  const hasInsufficientUsdc = Boolean(
    address &&
      onChainInvoice &&
      currentStatus === InvoiceStatus.Created &&
      !isFreelancer &&
      usdcBalance !== null &&
      usdcBalance < onChainInvoice.amount
  );

  const canFund = Boolean(
    !isTampered &&
      !hasInsufficientUsdc &&
      address &&
      onChainInvoice &&
      currentStatus === InvoiceStatus.Created &&
      !isFreelancer
  );
  const canRelease = Boolean(
    !isTampered &&
      address &&
      onChainInvoice &&
      currentStatus === InvoiceStatus.Funded &&
      isClient
  );
  const canDispute = Boolean(
    !isTampered &&
      address &&
      onChainInvoice &&
      currentStatus === InvoiceStatus.Funded &&
      (isClient || isFreelancer)
  );

  const roleBadge = !address
    ? {
        label: "Not connected",
        className: "bg-[#F1F5F3] border-[#DCE5DF] text-[#4B5E56]",
      }
    : isFreelancer
    ? {
        label: "Freelancer (issuer)",
        className: "bg-[#F1F5F3] border-[#DCE5DF] text-[#0B0F0D]",
      }
    : isClient
    ? {
        label: "Client (payer)",
        className: "bg-[#E8F7EE] border-[#BFE6CE] text-[#1F3D33]",
      }
    : isProspectiveClient
    ? {
        label: "Prospective client",
        className: "bg-[#E8F7EE] border-[#BFE6CE] text-[#1F3D33]",
      }
    : {
        label: "Read-only observer",
        className: "bg-[#F1F5F3] border-[#DCE5DF] text-[#4B5E56]",
      };

  const step1Done =
    currentStatus === InvoiceStatus.Funded ||
    currentStatus === InvoiceStatus.Disputed ||
    currentStatus === InvoiceStatus.Released;
  const step2Done =
    currentStatus === InvoiceStatus.Funded ||
    currentStatus === InvoiceStatus.Released;
  const step3Done = currentStatus === InvoiceStatus.Released;

  const hasMobileActions = Boolean(
    onChainInvoice &&
      !isTampered &&
      (currentStatus === InvoiceStatus.Created ||
        currentStatus === InvoiceStatus.Funded)
  );

  return (
    <div className={`space-y-6 ${hasMobileActions ? "pb-32 lg:pb-0" : ""}`}>
      {/* Subtle Top Back Link */}
      <div className="flex items-center justify-between">
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#4B5E56] transition-colors hover:text-[#0B0F0D]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to dashboard
        </Link>

        <button
          type="button"
          onClick={() => void loadInvoiceData()}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#DCE5DF] bg-white px-3 text-xs font-medium text-[#4B5E56] hover:bg-[#F1F5F3] hover:text-[#0B0F0D]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      {/* Main 2-Column Stripe Checkout Layout */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_360px]">
        {/* Left: Invoice Summary & Proof */}
        <div className="space-y-6">
          <section className="rounded-2xl border border-[#E3EAE6] bg-white p-6 sm:p-8">
            <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-start">
              <div>
                <div className="flex items-center gap-2.5">
                  <span className="font-mono-tabular text-xs font-medium text-[#6B7E76]">
                    Invoice #{invoiceId}
                  </span>
                  {currentStatus !== null && (
                    <span
                      className={`inline-block rounded-lg border px-2.5 py-0.5 text-xs font-medium ${statusBadgeClass(
                        currentStatus
                      )}`}
                    >
                      {statusLabel(currentStatus)}
                    </span>
                  )}
                </div>
                <h1 className="font-display mt-3 text-[26px] font-bold tracking-[-0.025em] text-[#0B0F0D] sm:text-[30px]">
                  {decryptedPayload
                    ? decryptedPayload.title
                    : `Encrypted invoice #${invoiceId}`}
                </h1>
                {decryptedPayload?.clientLabel && (
                  <p className="mt-1 text-sm text-[#4B5E56]">
                    Billed to {decryptedPayload.clientLabel}
                  </p>
                )}
              </div>

              <div className="sm:text-right">
                <p className="text-xs font-medium text-[#4B5E56]">Amount</p>
                <p className="font-mono-tabular mt-1 text-[28px] font-bold tracking-tight text-[#0B0F0D]">
                  {onChainInvoice ? `$${formatUsdc(onChainInvoice.amount)}` : "--"}
                </p>
                <p className="text-xs text-[#6B7E76]">USDC</p>
              </div>
            </div>

            {decryptedPayload && (
              <div className="mt-7 border-t border-[#E3EAE6] pt-6">
                <p className="text-xs font-medium text-[#4B5E56]">Scope</p>
                <p className="mt-2 whitespace-pre-wrap text-[15px] leading-[1.6] text-[#0B0F0D]">
                  {decryptedPayload.description}
                </p>
              </div>
            )}

            {/* Verified Banner */}
            {commitmentVerified === true && decryptedPayload && (
              <div className="mt-6 flex items-center gap-2 rounded-xl bg-[#E8F7EE] px-4 py-3 text-xs font-medium text-[#1F3D33]">
                <Check className="h-4 w-4 shrink-0" />
                <span>Commitment verified · decrypted locally in browser</span>
              </div>
            )}

            {/* Recovery States */}
            {recoveryKind === "missing_key" && (
              <div className="mt-6 rounded-xl border border-[#DFC4D2] bg-[#F9EFF4] p-5">
                <p className="text-sm font-semibold text-[#806172]">
                  This link is incomplete
                </p>
                <p className="mt-1 text-sm leading-[1.55] text-[#5E4654]">
                  The <strong>#key=</strong> part is missing, so private details
                  stay locked. Paste the full link to unlock.
                </p>
                {!showPasteInput ? (
                  <button
                    type="button"
                    onClick={() => setShowPasteInput(true)}
                    className="mt-4 inline-flex h-10 items-center rounded-[10px] border border-[#DFC4D2] bg-white px-4 text-xs font-semibold text-[#806172] hover:bg-[#FCF8FA]"
                  >
                    Paste full link
                  </button>
                ) : (
                  <form
                    onSubmit={(e) => void handleApplyPastedLink(e)}
                    className="mt-4 flex flex-col gap-2 sm:flex-row"
                  >
                    <input
                      type="text"
                      value={pastedLink}
                      onChange={(e) => setPastedLink(e.target.value)}
                      placeholder="Paste link with #key=..."
                      className="h-10 flex-1 rounded-[10px] border border-[#DFC4D2] bg-white px-3 text-xs text-[#0B0F0D] focus:border-[#806172] focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="inline-flex h-10 items-center justify-center rounded-[10px] bg-[#806172] px-4 text-xs font-semibold text-white"
                    >
                      Unlock
                    </button>
                  </form>
                )}
              </div>
            )}

            {recoveryKind === "tampered" && (
              <div className="mt-6 rounded-xl border border-[#DFC4D2] bg-[#F9EFF4] p-5">
                <p className="text-sm font-semibold text-[#806172]">
                  Details don&apos;t match the ledger
                </p>
                <p className="mt-1 text-sm leading-[1.55] text-[#5E4654]">
                  The payload failed SHA-256 verification. Do not fund this
                  invoice. Actions are disabled.
                </p>
              </div>
            )}

            {recoveryKind === "not_found" && !onChainInvoice && (
              <div className="mt-6 rounded-xl border border-[#DFC4D2] bg-[#F9EFF4] p-5">
                <p className="text-sm font-semibold text-[#806172]">
                  Invoice #{invoiceId} not found
                </p>
                <p className="mt-1 text-sm text-[#5E4654]">
                  No encrypted record or on-chain escrow exists for this ID.
                </p>
              </div>
            )}

            {/* Clean 3-Step Horizontal Stepper */}
            {onChainInvoice && (
              <div className="mt-8 grid grid-cols-3 gap-4 border-t border-[#E3EAE6] pt-6">
                {[
                  { label: "Funded", sub: "In escrow", done: step1Done },
                  { label: "Review", sub: "Work underway", done: step2Done },
                  { label: "Released", sub: "Paid out", done: step3Done },
                ].map((step, idx) => (
                  <div key={step.label}>
                    <div
                      className={`mb-2 h-1 w-full rounded-full ${
                        step.done ? "bg-[#1F3D33]" : "bg-[#E3EAE6]"
                      }`}
                    />
                    <p
                      className={`text-xs font-semibold ${
                        step.done ? "text-[#0B0F0D]" : "text-[#8A9B93]"
                      }`}
                    >
                      {idx + 1}. {step.label}
                    </p>
                    <p className="text-[11px] text-[#6B7E76]">{step.sub}</p>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Clean Hairline On-Chain Proof */}
          <section className="rounded-2xl border border-[#E3EAE6] bg-white px-6 py-5 sm:px-8">
            <h2 className="text-sm font-semibold text-[#0B0F0D]">
              On-chain proof
            </h2>
            <dl className="font-mono-tabular mt-3 divide-y divide-[#E3EAE6] text-xs">
              {onChainInvoice && (
                <>
                  <div className="flex justify-between py-2.5">
                    <dt className="font-sans text-[#4B5E56]">Commitment</dt>
                    <dd className="text-[#0B0F0D]">
                      {truncateAddress(bytesToHex(onChainInvoice.metadata_hash), 8, 6)}
                    </dd>
                  </div>
                  <div className="flex justify-between py-2.5">
                    <dt className="font-sans text-[#4B5E56]">Freelancer</dt>
                    <dd className="text-[#0B0F0D]">
                      {truncateAddress(onChainInvoice.freelancer, 6, 5)}
                    </dd>
                  </div>
                  <div className="flex justify-between py-2.5">
                    <dt className="font-sans text-[#4B5E56]">Client</dt>
                    <dd className="text-[#0B0F0D]">
                      {onChainInvoice.client
                        ? truncateAddress(onChainInvoice.client, 6, 5)
                        : "Unfunded"}
                    </dd>
                  </div>
                </>
              )}
              {storedInvoice && !onChainInvoice && (
                <div className="flex justify-between py-2.5">
                  <dt className="font-sans text-[#4B5E56]">Stored hash</dt>
                  <dd className="text-[#0B0F0D]">
                    {truncateAddress(storedInvoice.metadataHashHex, 8, 6)}
                  </dd>
                </div>
              )}
              <div className="flex justify-between py-2.5">
                <dt className="font-sans text-[#4B5E56]">Escrow contract</dt>
                <dd>
                  <a
                    href={stellarExpertContractUrl(ESCROW_CONTRACT_ID)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-[#1F3D33] hover:underline"
                  >
                    {truncateAddress(ESCROW_CONTRACT_ID, 6, 5)}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="font-sans text-[#4B5E56]">Yield vault</dt>
                <dd>
                  <a
                    href={stellarExpertContractUrl(YIELD_VAULT_CONTRACT_ID)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-[#1F3D33] hover:underline"
                  >
                    {truncateAddress(YIELD_VAULT_CONTRACT_ID, 6, 5)}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </dd>
              </div>
              {lastTxHash && (
                <div className="flex justify-between py-2.5">
                  <dt className="font-sans text-[#4B5E56]">Latest transaction</dt>
                  <dd>
                    <a
                      href={stellarExpertTxUrl(lastTxHash)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-[#1F3D33] hover:underline"
                    >
                      {truncateAddress(lastTxHash, 6, 5)}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </dd>
                </div>
              )}
            </dl>
          </section>
        </div>

        {/* Right: Role, Yield & Actions */}
        <div>
          <section className="rounded-2xl border border-[#E3EAE6] bg-white p-6">
            <span
              className={`inline-block rounded-lg border px-2.5 py-1 text-xs font-medium ${roleBadge.className}`}
            >
              {roleBadge.label}
            </span>

            {onChainInvoice && currentStatus === InvoiceStatus.Funded && (
              <div className="mt-6 border-t border-[#E3EAE6] pt-5">
                <p className="text-xs font-medium text-[#4B5E56]">
                  Live yield · 4.50% APY
                </p>
                <p className="font-mono-tabular mt-1.5 text-[28px] font-bold tracking-tight text-[#1F3D33]">
                  +${formatUsdc(accruedYield, 4)}
                </p>
                <p className="text-xs text-[#6B7E76]">
                  Earning on ${formatUsdc(onChainInvoice.amount)} locked
                </p>
              </div>
            )}

            {onChainInvoice && (
              <div
                className={`mt-6 space-y-2.5 ${
                  hasMobileActions ? "hidden lg:block" : "block"
                }`}
              >
                {!address &&
                !isTampered &&
                (currentStatus === InvoiceStatus.Created ||
                  currentStatus === InvoiceStatus.Funded) ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void createLocalKeypair()}
                      disabled={isConnecting}
                      className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-[#A8E6C1] px-4 text-sm font-semibold text-[#0B0F0D] transition-opacity hover:opacity-90 disabled:opacity-50"
                    >
                      {isConnecting && (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      )}
                      {isConnecting ? "Activating..." : "1-Click Local Key"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void connectFreighter()}
                      disabled={isConnecting}
                      className="inline-flex h-11 w-full items-center justify-center rounded-[10px] border border-[#DCE5DF] bg-white px-4 text-sm font-medium text-[#0B0F0D] hover:bg-[#F1F5F3] disabled:opacity-50"
                    >
                      Connect Freighter
                    </button>
                  </>
                ) : currentStatus === InvoiceStatus.Created ? (
                  <>
                    {hasInsufficientUsdc && usdcBalance !== null && (
                      <div className="rounded-xl border border-[#DFC4D2] bg-[#F9EFF4] p-3 text-xs leading-[1.5] text-[#806172]">
                        Balance ${formatUsdc(usdcBalance)} is below $
                        {formatUsdc(onChainInvoice.amount)}. Tap{" "}
                        <strong>+1,000 USDC</strong> above.
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => void executeEscrowAction("fund")}
                      disabled={!canFund || activeAction !== null}
                      className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-[#A8E6C1] px-4 text-sm font-semibold text-[#0B0F0D] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {activeAction === "fund" && (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      )}
                      Fund ${formatUsdc(onChainInvoice.amount)} USDC
                    </button>
                    {isFreelancer && !isTampered && (
                      <p className="text-xs text-[#6B7E76]">
                        Share this link with your client to fund.
                      </p>
                    )}
                  </>
                ) : currentStatus === InvoiceStatus.Funded ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void executeEscrowAction("release")}
                      disabled={!canRelease || activeAction !== null}
                      className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-[#A8E6C1] px-4 text-sm font-semibold text-[#0B0F0D] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {activeAction === "release" && (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      )}
                      Approve &amp; release
                    </button>
                    <button
                      type="button"
                      onClick={() => void executeEscrowAction("dispute")}
                      disabled={!canDispute || activeAction !== null}
                      className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[10px] border border-[#DFC4D2] bg-white px-4 text-sm font-medium text-[#806172] transition-colors hover:bg-[#F9EFF4] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {activeAction === "dispute" && (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      )}
                      Raise dispute
                    </button>
                    <p className="pt-1 text-center text-xs text-[#6B7E76]">
                      0 XLM gas · sponsored automatically
                    </p>
                  </>
                ) : currentStatus === InvoiceStatus.Released ? (
                  <div className="rounded-xl bg-[#E8F7EE] p-4 text-xs leading-[1.55] text-[#1F3D33]">
                    Settled on-chain. Principal and yield have been released to
                    the freelancer.
                  </div>
                ) : currentStatus === InvoiceStatus.Disputed ? (
                  <div className="rounded-xl border border-[#DFC4D2] bg-[#F9EFF4] p-4 text-xs leading-[1.55] text-[#806172]">
                    Funds are frozen pending arbiter resolution.
                  </div>
                ) : (
                  <div className="rounded-xl bg-[#F1F5F3] p-4 text-xs leading-[1.55] text-[#4B5E56]">
                    Escrow has been refunded to the client.
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Slim Mobile Sticky Bottom Action Bar */}
      {hasMobileActions && onChainInvoice && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-[#E3EAE6] bg-white/95 px-5 pt-3 pb-5 backdrop-blur-sm lg:hidden">
          {!address ? (
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => void connectFreighter()}
                disabled={isConnecting}
                className="inline-flex h-11 flex-1 items-center justify-center rounded-[10px] border border-[#DCE5DF] bg-white text-sm font-medium text-[#0B0F0D]"
              >
                Freighter
              </button>
              <button
                type="button"
                onClick={() => void createLocalKeypair()}
                disabled={isConnecting}
                className="inline-flex h-11 flex-1 items-center justify-center rounded-[10px] bg-[#A8E6C1] text-sm font-semibold text-[#0B0F0D]"
              >
                {isConnecting ? "Activating..." : "1-Click Key"}
              </button>
            </div>
          ) : currentStatus === InvoiceStatus.Created ? (
            <button
              type="button"
              onClick={() => void executeEscrowAction("fund")}
              disabled={!canFund || activeAction !== null}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-[#A8E6C1] px-4 text-sm font-semibold text-[#0B0F0D] disabled:opacity-45"
            >
              {activeAction === "fund" && (
                <Loader2 className="h-4 w-4 animate-spin" />
              )}
              {isFreelancer
                ? "Waiting for client"
                : hasInsufficientUsdc
                ? "Insufficient USDC"
                : `Fund $${formatUsdc(onChainInvoice.amount)} USDC`}
            </button>
          ) : (
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => void executeEscrowAction("dispute")}
                disabled={!canDispute || activeAction !== null}
                className="inline-flex h-11 items-center justify-center rounded-[10px] border border-[#DFC4D2] bg-white px-4 text-sm font-medium text-[#806172] disabled:opacity-45"
              >
                Dispute
              </button>
              <button
                type="button"
                onClick={() => void executeEscrowAction("release")}
                disabled={!canRelease || activeAction !== null}
                className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-[10px] bg-[#A8E6C1] px-4 text-sm font-semibold text-[#0B0F0D] disabled:opacity-45"
              >
                {activeAction === "release" && (
                  <Loader2 className="h-4 w-4 animate-spin" />
                )}
                Approve &amp; release
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
