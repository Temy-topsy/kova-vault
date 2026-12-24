"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Clock,
  Copy,
  ExternalLink,
  Loader2,
  PackageCheck,
  Printer,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import {
  stroopsToUsdcNumber,
  useCurrency,
} from "@/components/CurrencyProvider";
import { useWallet } from "@/components/WalletProvider";
import {
  decryptDelivery,
  decryptInvoice,
  encryptDelivery,
  extractKeyFromHash,
  verifyCommitmentHash,
  verifyDeliveryHash,
  type DeliveryPayload,
  type InvoicePayload,
} from "@/lib/crypto";
import {
  ESCROW_CONTRACT_ID,
  InvoiceStatus,
  YIELD_VAULT_CONTRACT_ID,
  ZERO_HASH_HEX,
  bytesToHex,
  computeLiveYieldStroops,
  createEscrowClient,
  fetchOnChainInvoice,
  fetchPreviewWithdraw,
  formatCountdown,
  formatDuration,
  formatUsdc,
  isSafeHttpUrl,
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
type EscrowActionKind =
  | "fund"
  | "deliver"
  | "release"
  | "auto_release"
  | "auto_refund"
  | "dispute";

function statusBadgeClass(status: InvoiceStatus | null): string {
  switch (status) {
    case InvoiceStatus.Funded:
      return "bg-[#E8F7EE] border-[#BFE6CE] text-[#1F3D33]";
    case InvoiceStatus.Delivered:
      return "bg-[#E0F2FE] border-[#BAE6FD] text-[#0369A1]";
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
  const { currency, formatEquivalent } = useCurrency();

  const [storedInvoice, setStoredInvoice] =
    useState<StoredEncryptedInvoice | null>(null);
  const [onChainInvoice, setOnChainInvoice] = useState<Invoice | null>(null);
  const [decryptedPayload, setDecryptedPayload] =
    useState<InvoicePayload | null>(null);
  const [commitmentVerified, setCommitmentVerified] = useState<boolean | null>(
    null
  );
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [decryptedDelivery, setDecryptedDelivery] =
    useState<DeliveryPayload | null>(null);
  const [deliveryVerified, setDeliveryVerified] = useState<boolean | null>(
    null
  );

  const [recoveryKind, setRecoveryKind] = useState<RecoveryKind>(null);
  const [pastedLink, setPastedLink] = useState("");
  const [showPasteInput, setShowPasteInput] = useState(false);

  const [deliveryUrl, setDeliveryUrl] = useState("");
  const [deliveryNotes, setDeliveryNotes] = useState("");
  const [nowSecs, setNowSecs] = useState<number>(() =>
    Math.floor(Date.now() / 1000)
  );

  const [accruedYield, setAccruedYield] = useState<bigint>(BigInt(0));
  const [isLoading, setIsLoading] = useState(true);
  const [activeAction, setActiveAction] = useState<EscrowActionKind | null>(
    null
  );
  const [lastTxHash, setLastTxHash] = useState<string | null>(null);
  const [zkOpen, setZkOpen] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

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
          (onChain.status === InvoiceStatus.Funded ||
            onChain.status === InvoiceStatus.Delivered) &&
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
          setDecryptedDelivery(null);
          setDeliveryVerified(null);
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
          setDecryptedDelivery(null);
          setDeliveryVerified(null);
          setRecoveryKind("tampered");
          return;
        }

        const shareableKey =
          options.overrideKey ?? extractKeyFromHash(window.location.hash);
        setActiveKey(shareableKey);
        if (!shareableKey) {
          setDecryptedPayload(null);
          setDecryptedDelivery(null);
          setDeliveryVerified(null);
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
          setDecryptedDelivery(null);
          setDeliveryVerified(null);
          setRecoveryKind("tampered");
          return;
        }

        // Verify and decrypt proof of delivery if attached and committed on-chain.
        const onChainDeliveryHex = onChain
          ? bytesToHex(onChain.delivery_hash)
          : ZERO_HASH_HEX;
        const hasDeliveryBlob = Boolean(
          stored.deliveryCiphertext && stored.deliveryIv && stored.deliveryHash
        );
        const hasOnChainDelivery = onChainDeliveryHex !== ZERO_HASH_HEX;

        if (hasDeliveryBlob && stored.deliveryCiphertext && stored.deliveryIv && stored.deliveryHash) {
          const targetDeliveryHex = hasOnChainDelivery
            ? onChainDeliveryHex
            : stored.deliveryHash;
          const deliveryBlob = {
            deliveryCiphertext: stored.deliveryCiphertext,
            deliveryIv: stored.deliveryIv,
            deliveryHash: stored.deliveryHash,
          };
          const valid = await verifyDeliveryHash(deliveryBlob, targetDeliveryHex);
          setDeliveryVerified(valid);
          if (valid) {
            try {
              const deliv = await decryptDelivery(deliveryBlob, shareableKey);
              setDecryptedDelivery(deliv);
            } catch {
              setDecryptedDelivery(null);
              setDeliveryVerified(false);
            }
          } else {
            setDecryptedDelivery(null);
          }
        } else {
          setDecryptedDelivery(null);
          setDeliveryVerified(null);
        }
      } finally {
        setIsLoading(false);
      }
    },
    [invoiceId]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadInvoiceData();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadInvoiceData]);

  // Live 1-second timer tick for Funded delivery deadline and Delivered review window.
  useEffect(() => {
    if (
      !onChainInvoice ||
      (onChainInvoice.status !== InvoiceStatus.Funded &&
        onChainInvoice.status !== InvoiceStatus.Delivered)
    ) {
      return;
    }
    const interval = window.setInterval(() => {
      setNowSecs(Math.floor(Date.now() / 1000));
    }, 1_000);
    return () => window.clearInterval(interval);
  }, [onChainInvoice]);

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

  const pollForStatus = async (
    targetId: bigint,
    targetStatus: InvoiceStatus
  ) => {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const latest = await fetchOnChainInvoice(targetId);
      if (latest && latest.status === targetStatus) {
        setOnChainInvoice(latest);
        if (
          latest.status !== InvoiceStatus.Funded &&
          latest.status !== InvoiceStatus.Delivered
        ) {
          setAccruedYield(BigInt(0));
        }
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 1_200));
    }
  };

  const handleSubmitDelivery = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!address || !onChainInvoice) {
      showToast({
        type: "error",
        message: "Connect the freelancer wallet to submit delivery.",
      });
      return;
    }

    if (!activeKey) {
      showToast({
        type: "error",
        message: "Missing #key= in the URL. Open the full invoice link to encrypt delivery.",
      });
      return;
    }

    const trimmedUrl = deliveryUrl.trim();
    const trimmedNotes = deliveryNotes.trim();
    if (!trimmedUrl || !isSafeHttpUrl(trimmedUrl)) {
      showToast({
        type: "error",
        message: "Enter a valid deliverable link starting with https:// or http://.",
      });
      return;
    }

    setActiveAction("deliver");
    try {
      const encrypted = await encryptDelivery(
        {
          url: trimmedUrl,
          notes: trimmedNotes,
          submittedAt: new Date().toISOString(),
        },
        activeKey
      );

      // Persist ciphertext first so the on-chain delivery_hash points to an available blob.
      const patchRes = await fetch(
        `/api/invoices/${encodeURIComponent(invoiceId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(encrypted.blob),
        }
      );

      if (!patchRes.ok) {
        const errBody = (await patchRes.json()) as { error?: string };
        throw new Error(
          errBody.error ?? "Failed to store encrypted delivery proof."
        );
      }

      const escrowClient = createEscrowClient({ publicKey: address });
      const assembled = await escrowClient.submit_delivery({
        freelancer: address,
        invoice_id: onChainInvoice.id,
        delivery_hash: encrypted.deliveryHashBytes,
      });

      if (assembled.result.isErr()) {
        throw new Error(
          `Submit delivery rejected: ${assembled.result.unwrapErr().message}`
        );
      }

      const signedXdr = await signXdr(assembled.toXDR());
      const { txHash } = await submitSponsoredTransaction(signedXdr);
      setLastTxHash(txHash);
      setDeliveryUrl("");
      setDeliveryNotes("");

      showToast({
        type: "success",
        message: "Proof of delivery recorded. Client review window started.",
        txHash,
      });

      await pollForStatus(onChainInvoice.id, InvoiceStatus.Delivered);
      await Promise.all([
        loadInvoiceData({ silent: true, overrideKey: activeKey }),
        refreshBalance(),
      ]);
      router.refresh();
    } catch (error: unknown) {
      showToast({
        type: "error",
        message:
          error instanceof Error
            ? error.message
            : "Failed to submit encrypted delivery.",
      });
    } finally {
      setActiveAction(null);
    }
  };

  const executeEscrowAction = async (
    action: "fund" | "release" | "auto_release" | "auto_refund" | "dispute"
  ) => {
    if (!address) {
      showToast({
        type: "error",
        message: "Connect Stellar Wallet or create a 1-Click Local Key first.",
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
      } else if (action === "auto_release") {
        const assembled = await escrowClient.claim_auto_release({
          freelancer: address,
          invoice_id: onChainInvoice.id,
        });
        if (assembled.result.isErr()) {
          const code = assembled.result.unwrapErr().message;
          throw new Error(
            code === "TimelockNotExpired"
              ? "Review window has not expired on the Stellar ledger yet. Try again in a few seconds."
              : `Auto-release rejected: ${code}`
          );
        }
        assembledXdr = assembled.toXDR();
      } else if (action === "auto_refund") {
        const assembled = await escrowClient.claim_auto_refund({
          client: address,
          invoice_id: onChainInvoice.id,
        });
        if (assembled.result.isErr()) {
          const code = assembled.result.unwrapErr().message;
          throw new Error(
            code === "TimelockNotExpired"
              ? "Delivery deadline has not expired on the Stellar ledger yet. Try again in a few seconds."
              : `Auto-refund rejected: ${code}`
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
          : action === "auto_release"
          ? "Review window expired. Payout claimed by freelancer."
          : action === "auto_refund"
          ? "Delivery deadline passed. 100% refunded to client."
          : "Dispute raised. Funds frozen for arbiter.";

      showToast({
        type: "success",
        message: actionSuccessLabel,
        txHash,
      });

      const targetStatus =
        action === "fund"
          ? InvoiceStatus.Funded
          : action === "release" || action === "auto_release"
          ? InvoiceStatus.Released
          : action === "auto_refund"
          ? InvoiceStatus.Refunded
          : InvoiceStatus.Disputed;

      await pollForStatus(onChainInvoice.id, targetStatus);
      await Promise.all([
        loadInvoiceData({
          silent: true,
          ...(activeKey ? { overrideKey: activeKey } : {}),
        }),
        refreshBalance(),
      ]);
      router.refresh();
    } catch (error: unknown) {
      const rawMessage =
        error instanceof Error
          ? error.message
          : "Gasless escrow transaction failed.";
      const friendlyMessage = rawMessage.includes("Error(Contract, #10)")
        ? action === "fund"
          ? "Insufficient USDC balance. Tap +1,000 USDC first."
          : "Timelock has not expired on the Stellar ledger yet. Try again in a few seconds."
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

  // Timelock countdown math
  const deliveryDeadlineAt =
    onChainInvoice && onChainInvoice.funded_at > BigInt(0)
      ? Number(onChainInvoice.funded_at + onChainInvoice.delivery_deadline_secs)
      : null;
  const deliveryRemainingSecs =
    deliveryDeadlineAt !== null ? Math.max(0, deliveryDeadlineAt - nowSecs) : 0;
  const deliveryDeadlineExpired =
    deliveryDeadlineAt !== null && nowSecs >= deliveryDeadlineAt;

  const autoReleaseAt =
    onChainInvoice && onChainInvoice.delivered_at > BigInt(0)
      ? Number(onChainInvoice.delivered_at + onChainInvoice.review_window_secs)
      : null;
  const reviewRemainingSecs =
    autoReleaseAt !== null ? Math.max(0, autoReleaseAt - nowSecs) : 0;
  const reviewWindowExpired =
    autoReleaseAt !== null && nowSecs >= autoReleaseAt;

  const onChainDeliveryHex = onChainInvoice
    ? bytesToHex(onChainInvoice.delivery_hash)
    : ZERO_HASH_HEX;
  const hasOnChainDeliveryHash = onChainDeliveryHex !== ZERO_HASH_HEX;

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
      (currentStatus === InvoiceStatus.Funded ||
        currentStatus === InvoiceStatus.Delivered) &&
      isClient
  );
  const canDispute = Boolean(
    !isTampered &&
      address &&
      onChainInvoice &&
      (currentStatus === InvoiceStatus.Funded ||
        currentStatus === InvoiceStatus.Delivered) &&
      (isClient || isFreelancer)
  );
  const canAutoRefund = Boolean(
    !isTampered &&
      address &&
      onChainInvoice &&
      currentStatus === InvoiceStatus.Funded &&
      isClient &&
      deliveryDeadlineExpired
  );
  const canAutoRelease = Boolean(
    !isTampered &&
      address &&
      onChainInvoice &&
      currentStatus === InvoiceStatus.Delivered &&
      isFreelancer &&
      reviewWindowExpired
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
    currentStatus === InvoiceStatus.Delivered ||
    currentStatus === InvoiceStatus.Disputed ||
    currentStatus === InvoiceStatus.Released;
  const step2Done =
    currentStatus === InvoiceStatus.Delivered ||
    currentStatus === InvoiceStatus.Released;
  const step3Done =
    currentStatus === InvoiceStatus.Delivered ||
    currentStatus === InvoiceStatus.Released;
  const step4Done = currentStatus === InvoiceStatus.Released;

  const isActiveEscrow =
    currentStatus === InvoiceStatus.Funded ||
    currentStatus === InvoiceStatus.Delivered;

  const liveYieldStroops =
    onChainInvoice && isActiveEscrow
      ? (() => {
          const calculated = computeLiveYieldStroops(
            onChainInvoice.amount,
            onChainInvoice.funded_at,
            nowSecs
          );
          return calculated > accruedYield ? calculated : accruedYield;
        })()
      : BigInt(0);

  const canDownloadReceipt = Boolean(
    onChainInvoice &&
      (currentStatus === InvoiceStatus.Funded ||
        currentStatus === InvoiceStatus.Delivered ||
        currentStatus === InvoiceStatus.Released ||
        currentStatus === InvoiceStatus.Refunded)
  );

  const handleCopyZkValue = async (field: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 1_800);
  };

  const hasMobileActions = Boolean(
    onChainInvoice &&
      !isTampered &&
      (currentStatus === InvoiceStatus.Created || isActiveEscrow)
  );

  const receiptPrincipal = onChainInvoice ? onChainInvoice.amount : BigInt(0);
  const receiptYield =
    onChainInvoice &&
    (currentStatus === InvoiceStatus.Funded ||
      currentStatus === InvoiceStatus.Delivered)
      ? liveYieldStroops
      : onChainInvoice &&
        (currentStatus === InvoiceStatus.Released ||
          currentStatus === InvoiceStatus.Refunded) &&
        onChainInvoice.funded_at > BigInt(0)
      ? computeLiveYieldStroops(
          onChainInvoice.amount,
          onChainInvoice.funded_at,
          nowSecs
        )
      : BigInt(0);
  const receiptTotal = receiptPrincipal + receiptYield;
  const receiptProofUrl = lastTxHash
    ? stellarExpertTxUrl(lastTxHash)
    : stellarExpertContractUrl(ESCROW_CONTRACT_ID);

  return (
    <>
      <div
        className={`no-print space-y-6 ${hasMobileActions ? "pb-32 lg:pb-0" : ""}`}
      >
        {/* Subtle Top Back Link & Utility Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#4B5E56] transition-colors hover:text-[#0B0F0D]"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to dashboard
          </Link>

          <div className="flex items-center gap-2">
            {canDownloadReceipt && (
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#DCE5DF] bg-white px-3 text-xs font-medium text-[#0B0F0D] hover:bg-[#F1F5F3]"
              >
                <Printer className="h-3.5 w-3.5" />
                Download Receipt (PDF)
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadInvoiceData()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#DCE5DF] bg-white px-3 text-xs font-medium text-[#4B5E56] hover:bg-[#F1F5F3] hover:text-[#0B0F0D]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>
        </div>

      {/* Main 2-Column Stripe Checkout Layout */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_360px]">
        {/* Left: Invoice Summary, Deliverable & Proof */}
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
                {onChainInvoice && currency !== "USD" && (
                  <p className="font-mono-tabular mt-0.5 text-xs text-[#6B7E76]">
                    ≈ {formatEquivalent(stroopsToUsdcNumber(onChainInvoice.amount))}
                  </p>
                )}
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

            {/* Agreed Anti-Griefing Timelock Terms */}
            {onChainInvoice && (
              <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-[#E3EAE6] bg-[#F8FAF9] px-4 py-3 text-xs text-[#4B5E56]">
                <span>
                  Delivery Deadline:{" "}
                  <strong className="font-mono-tabular text-[#0B0F0D]">
                    {formatDuration(onChainInvoice.delivery_deadline_secs)}
                  </strong>
                </span>
                <span className="hidden h-3 w-px bg-[#DCE5DF] sm:inline-block" />
                <span>
                  Review Window:{" "}
                  <strong className="font-mono-tabular text-[#0B0F0D]">
                    {formatDuration(onChainInvoice.review_window_secs)}
                  </strong>
                </span>
              </div>
            )}

            {/* Verified Banner */}
            {commitmentVerified === true && decryptedPayload && (
              <div className="mt-5 flex items-center gap-2 rounded-xl bg-[#E8F7EE] px-4 py-3 text-xs font-medium text-[#1F3D33]">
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

            {/* 4-Step Horizontal Stepper */}
            {onChainInvoice && (
              <div className="mt-8 grid grid-cols-2 gap-4 border-t border-[#E3EAE6] pt-6 sm:grid-cols-4">
                {[
                  { label: "Funded", sub: "In escrow", done: step1Done },
                  { label: "Delivered", sub: "Proof logged", done: step2Done },
                  { label: "Review", sub: "Inspection", done: step3Done },
                  { label: "Released", sub: "Paid out", done: step4Done },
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

          {/* Verified Proof of Delivery Card (when Delivered or later with blob) */}
          {onChainInvoice &&
            (currentStatus === InvoiceStatus.Delivered ||
              currentStatus === InvoiceStatus.Released ||
              currentStatus === InvoiceStatus.Disputed) &&
            hasOnChainDeliveryHash && (
              <section className="rounded-2xl border border-[#E3EAE6] bg-white p-6 sm:p-8">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E8F7EE] text-[#1F3D33]">
                      <PackageCheck className="h-5 w-5" />
                    </div>
                    <div>
                      <h2 className="font-display text-lg font-bold text-[#0B0F0D]">
                        Verified deliverable
                      </h2>
                      <p className="text-xs text-[#4B5E56]">
                        Anchored on-chain with SHA-256 proof of delivery.
                      </p>
                    </div>
                  </div>
                  {deliveryVerified === true && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#E8F7EE] px-2.5 py-1 text-xs font-medium text-[#1F3D33]">
                      <Check className="h-3.5 w-3.5" />
                      Verified
                    </span>
                  )}
                </div>

                {deliveryVerified === false ? (
                  <div className="mt-5 rounded-xl border border-[#DFC4D2] bg-[#F9EFF4] p-4 text-xs text-[#806172]">
                    Delivery payload failed SHA-256 verification against the
                    on-chain delivery hash. Inspect carefully before releasing.
                  </div>
                ) : decryptedDelivery ? (
                  <div className="mt-5 space-y-4">
                    <div>
                      <p className="text-xs font-medium text-[#4B5E56]">
                        Deliverable link
                      </p>
                      {isSafeHttpUrl(decryptedDelivery.url) ? (
                        <a
                          href={decryptedDelivery.url}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1 inline-flex max-w-full items-center gap-1.5 break-all text-sm font-semibold text-[#1F3D33] hover:underline"
                        >
                          {decryptedDelivery.url}
                          <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                        </a>
                      ) : (
                        <p className="mt-1 break-all text-sm text-[#0B0F0D]">
                          {decryptedDelivery.url}
                        </p>
                      )}
                    </div>
                    {decryptedDelivery.notes && (
                      <div>
                        <p className="text-xs font-medium text-[#4B5E56]">
                          Handoff notes
                        </p>
                        <p className="mt-1 whitespace-pre-wrap text-sm leading-[1.6] text-[#0B0F0D]">
                          {decryptedDelivery.notes}
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="mt-4 text-xs text-[#6B7E76]">
                    Open the full <strong>#key=</strong> link to decrypt
                    delivery URL and handoff notes locally.
                  </p>
                )}
              </section>
            )}

          {/* Freelancer Submit Delivery Form (when Funded) */}
          {onChainInvoice &&
            currentStatus === InvoiceStatus.Funded &&
            isFreelancer &&
            !isTampered && (
              <section
                id="submit-delivery-form"
                className="rounded-2xl border border-[#E3EAE6] bg-white p-6 sm:p-8"
              >
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E8F7EE] text-[#1F3D33]">
                    <PackageCheck className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="font-display text-lg font-bold text-[#0B0F0D]">
                      Submit proof of delivery
                    </h2>
                    <p className="mt-0.5 text-sm text-[#4B5E56]">
                      Encrypted with the invoice key. Starts the{" "}
                      {formatDuration(onChainInvoice.review_window_secs)} client
                      review window.
                    </p>
                  </div>
                </div>

                <form
                  onSubmit={(e) => void handleSubmitDelivery(e)}
                  className="mt-6 space-y-4"
                >
                  <div>
                    <label
                      htmlFor="delivery-url"
                      className="block text-sm font-medium text-[#0B0F0D]"
                    >
                      Deliverable URL
                    </label>
                    <input
                      id="delivery-url"
                      type="url"
                      required
                      value={deliveryUrl}
                      onChange={(e) => setDeliveryUrl(e.target.value)}
                      placeholder="https://github.com/..."
                      className="mt-1.5 h-11 w-full rounded-[10px] border border-[#DCE5DF] bg-[#F8FAF9] px-3.5 text-sm text-[#0B0F0D] placeholder:text-[#8A9B93] focus:border-[#1F3D33] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="delivery-notes"
                      className="block text-sm font-medium text-[#0B0F0D]"
                    >
                      Handoff notes
                    </label>
                    <textarea
                      id="delivery-notes"
                      rows={3}
                      value={deliveryNotes}
                      onChange={(e) => setDeliveryNotes(e.target.value)}
                      placeholder="Summary of completed work, credentials, or review instructions."
                      className="mt-1.5 w-full rounded-[10px] border border-[#DCE5DF] bg-[#F8FAF9] px-3.5 py-2.5 text-sm text-[#0B0F0D] placeholder:text-[#8A9B93] focus:border-[#1F3D33] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={activeAction !== null || !activeKey}
                    className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-[#A8E6C1] px-5 text-sm font-semibold text-[#0B0F0D] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto"
                  >
                    {activeAction === "deliver" && (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    )}
                    {activeAction === "deliver"
                      ? "Submitting..."
                      : "Submit Delivery (Gasless)"}
                  </button>
                </form>
              </section>
            )}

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
                      {truncateAddress(
                        bytesToHex(onChainInvoice.metadata_hash),
                        8,
                        6
                      )}
                    </dd>
                  </div>
                  {hasOnChainDeliveryHash && (
                    <div className="flex justify-between py-2.5">
                      <dt className="font-sans text-[#4B5E56]">Delivery hash</dt>
                      <dd className="text-[#0B0F0D]">
                        {truncateAddress(onChainDeliveryHex, 8, 6)}
                      </dd>
                    </div>
                  )}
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

            {/* Collapsible Zero-Knowledge Inspector */}
            <div className="mt-4 border-t border-[#E3EAE6] pt-4">
              <button
                type="button"
                aria-expanded={zkOpen}
                onClick={() => setZkOpen((prev) => !prev)}
                className="flex w-full items-center justify-between text-left text-xs font-semibold text-[#1F3D33] hover:text-[#0B0F0D]"
              >
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4" />
                  Verify Zero-Knowledge Privacy (What the Server Sees)
                </span>
                <ChevronDown
                  className={`h-4 w-4 transition-transform ${
                    zkOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              {zkOpen && (
                <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                  {/* Panel 1: Raw Server Blob */}
                  <div className="rounded-xl border border-[#E3EAE6] bg-[#F8FAF9] p-4">
                    <p className="text-xs font-semibold text-[#0B0F0D]">
                      Raw Server Blob (Upstash Redis)
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#4B5E56]">
                      Unreadable AES-256-GCM ciphertext stored off-chain.
                    </p>

                    {storedInvoice ? (
                      <div className="font-mono-tabular mt-3 space-y-2.5 text-[11px]">
                        <div>
                          <div className="flex items-center justify-between text-[#4B5E56]">
                            <span className="font-sans">ciphertext</span>
                            <button
                              type="button"
                              onClick={() =>
                                void handleCopyZkValue(
                                  "ciphertext",
                                  storedInvoice.ciphertext
                                )
                              }
                              className="inline-flex items-center gap-1 font-sans text-[#1F3D33] hover:underline"
                            >
                              {copiedField === "ciphertext" ? (
                                <Check className="h-3 w-3" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                              {copiedField === "ciphertext" ? "Copied" : "Copy"}
                            </button>
                          </div>
                          <p className="mt-0.5 break-all text-[#0B0F0D]">
                            {truncateAddress(storedInvoice.ciphertext, 18, 12)}
                          </p>
                        </div>

                        <div>
                          <div className="flex items-center justify-between text-[#4B5E56]">
                            <span className="font-sans">iv</span>
                            <button
                              type="button"
                              onClick={() =>
                                void handleCopyZkValue("iv", storedInvoice.iv)
                              }
                              className="inline-flex items-center gap-1 font-sans text-[#1F3D33] hover:underline"
                            >
                              {copiedField === "iv" ? (
                                <Check className="h-3 w-3" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                              {copiedField === "iv" ? "Copied" : "Copy"}
                            </button>
                          </div>
                          <p className="mt-0.5 break-all text-[#0B0F0D]">
                            {storedInvoice.iv}
                          </p>
                        </div>

                        {storedInvoice.deliveryCiphertext &&
                          storedInvoice.deliveryIv && (
                            <div>
                              <div className="flex items-center justify-between text-[#4B5E56]">
                                <span className="font-sans">
                                  deliveryCiphertext
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleCopyZkValue(
                                      "deliveryCiphertext",
                                      storedInvoice.deliveryCiphertext ?? ""
                                    )
                                  }
                                  className="inline-flex items-center gap-1 font-sans text-[#1F3D33] hover:underline"
                                >
                                  {copiedField === "deliveryCiphertext" ? (
                                    <Check className="h-3 w-3" />
                                  ) : (
                                    <Copy className="h-3 w-3" />
                                  )}
                                  {copiedField === "deliveryCiphertext"
                                    ? "Copied"
                                    : "Copy"}
                                </button>
                              </div>
                              <p className="mt-0.5 break-all text-[#0B0F0D]">
                                {truncateAddress(
                                  storedInvoice.deliveryCiphertext,
                                  18,
                                  12
                                )}
                              </p>
                            </div>
                          )}
                      </div>
                    ) : (
                      <p className="mt-3 text-xs text-[#6B7E76]">
                        No server blob available.
                      </p>
                    )}
                  </div>

                  {/* Panel 2: On-Chain Commitment */}
                  <div className="rounded-xl border border-[#E3EAE6] bg-[#F8FAF9] p-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-[#0B0F0D]">
                        On-Chain Commitment (Soroban)
                      </p>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                          commitmentVerified === true
                            ? "bg-[#E8F7EE] text-[#1F3D33]"
                            : commitmentVerified === false
                            ? "bg-[#F9EFF4] text-[#806172]"
                            : "bg-[#EEF3F0] text-[#4B5E56]"
                        }`}
                      >
                        {commitmentVerified === true
                          ? "Parity verified"
                          : commitmentVerified === false
                          ? "Mismatch"
                          : "Pending"}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[#4B5E56]">
                      Live SHA-256 digests read from Stellar Testnet.
                    </p>

                    <div className="font-mono-tabular mt-3 space-y-2.5 text-[11px]">
                      <div>
                        <span className="font-sans text-[#4B5E56]">
                          commitment_hash
                        </span>
                        <p className="mt-0.5 break-all text-[#0B0F0D]">
                          {onChainInvoice
                            ? bytesToHex(onChainInvoice.metadata_hash)
                            : storedInvoice?.metadataHashHex ?? "--"}
                        </p>
                      </div>

                      {hasOnChainDeliveryHash && (
                        <div>
                          <div className="flex items-center justify-between">
                            <span className="font-sans text-[#4B5E56]">
                              delivery_hash
                            </span>
                            {deliveryVerified !== null && (
                              <span
                                className={`font-sans font-medium ${
                                  deliveryVerified
                                    ? "text-[#1F3D33]"
                                    : "text-[#806172]"
                                }`}
                              >
                                {deliveryVerified ? "Verified" : "Mismatch"}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 break-all text-[#0B0F0D]">
                            {onChainDeliveryHex}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Right: Role, Yield, Countdown & Actions */}
        <div>
          <section className="rounded-2xl border border-[#E3EAE6] bg-white p-6">
            <span
              className={`inline-block rounded-lg border px-2.5 py-1 text-xs font-medium ${roleBadge.className}`}
            >
              {roleBadge.label}
            </span>

            {onChainInvoice && isActiveEscrow && (
              <div className="mt-6 border-t border-[#E3EAE6] pt-5">
                <p className="text-xs font-medium text-[#4B5E56]">
                  Live yield · 4.50% APY
                </p>
                <p className="font-mono-tabular mt-1.5 text-[28px] font-bold tracking-tight text-[#1F3D33]">
                  +${formatUsdc(liveYieldStroops, 6)}{" "}
                  <span className="text-sm font-medium">USDC</span>
                </p>
                {currency !== "USD" && (
                  <p className="font-mono-tabular mt-0.5 text-xs text-[#6B7E76]">
                    ≈ +{formatEquivalent(stroopsToUsdcNumber(liveYieldStroops))}
                  </p>
                )}
                <p className="text-xs text-[#6B7E76]">
                  Earning on ${formatUsdc(onChainInvoice.amount)} locked
                </p>
              </div>
            )}

            {currency !== "USD" && (
              <p className="mt-3 text-[11px] text-[#6B7E76]">
                Indicative FX reference; settles in USDC
              </p>
            )}

            {/* Live Timelock Countdown */}
            {onChainInvoice && currentStatus === InvoiceStatus.Funded && (
              <div className="mt-5 rounded-xl border border-[#E3EAE6] bg-[#F8FAF9] px-4 py-3.5">
                <div className="flex items-center gap-1.5 text-xs font-medium text-[#4B5E56]">
                  <Clock className="h-3.5 w-3.5" />
                  <span>
                    {deliveryDeadlineExpired
                      ? "Delivery deadline passed"
                      : "Delivery deadline in"}
                  </span>
                </div>
                <p className="font-mono-tabular mt-1 text-xl font-bold text-[#0B0F0D]">
                  {formatCountdown(deliveryRemainingSecs)}
                </p>
              </div>
            )}

            {onChainInvoice && currentStatus === InvoiceStatus.Delivered && (
              <div className="mt-5 rounded-xl border border-[#BAE6FD] bg-[#E0F2FE] px-4 py-3.5">
                <div className="flex items-center gap-1.5 text-xs font-medium text-[#0369A1]">
                  <Clock className="h-3.5 w-3.5" />
                  <span>
                    {reviewWindowExpired
                      ? "Auto-release unlocked"
                      : "Auto-release in"}
                  </span>
                </div>
                <p className="font-mono-tabular mt-1 text-xl font-bold text-[#0B0F0D]">
                  {formatCountdown(reviewRemainingSecs)}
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
                (currentStatus === InvoiceStatus.Created || isActiveEscrow) ? (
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
                      Connect Stellar Wallet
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
                    {isClient && (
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
                          Approve &amp; release (Gasless)
                        </button>
                        <button
                          type="button"
                          onClick={() => void executeEscrowAction("auto_refund")}
                          disabled={!canAutoRefund || activeAction !== null}
                          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[10px] border border-[#DCE5DF] bg-white px-4 text-sm font-medium text-[#0B0F0D] transition-colors hover:bg-[#F1F5F3] disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          {activeAction === "auto_refund" && (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          )}
                          {deliveryDeadlineExpired
                            ? "Claim Auto-Refund (Gasless)"
                            : `Auto-Refund (${formatCountdown(deliveryRemainingSecs)})`}
                        </button>
                      </>
                    )}
                    {isFreelancer && (
                      <a
                        href="#submit-delivery-form"
                        className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-[#A8E6C1] px-4 text-sm font-semibold text-[#0B0F0D] transition-opacity hover:opacity-90"
                      >
                        Submit Delivery
                      </a>
                    )}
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
                ) : currentStatus === InvoiceStatus.Delivered ? (
                  <>
                    {isClient && (
                      <button
                        type="button"
                        onClick={() => void executeEscrowAction("release")}
                        disabled={!canRelease || activeAction !== null}
                        className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-[#A8E6C1] px-4 text-sm font-semibold text-[#0B0F0D] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        {activeAction === "release" && (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        )}
                        Approve &amp; release (Gasless)
                      </button>
                    )}
                    {isFreelancer && (
                      <button
                        type="button"
                        onClick={() => void executeEscrowAction("auto_release")}
                        disabled={!canAutoRelease || activeAction !== null}
                        className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-[#A8E6C1] px-4 text-sm font-semibold text-[#0B0F0D] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        {activeAction === "auto_release" && (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        )}
                        {reviewWindowExpired
                          ? "Claim Auto-Release (Gasless)"
                          : `Auto-Release (${formatCountdown(reviewRemainingSecs)})`}
                      </button>
                    )}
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
              {isFreelancer && currentStatus === InvoiceStatus.Funded ? (
                <a
                  href="#submit-delivery-form"
                  className="inline-flex h-11 flex-1 items-center justify-center rounded-[10px] bg-[#A8E6C1] px-4 text-sm font-semibold text-[#0B0F0D]"
                >
                  Submit Delivery
                </a>
              ) : isFreelancer && currentStatus === InvoiceStatus.Delivered ? (
                <button
                  type="button"
                  onClick={() => void executeEscrowAction("auto_release")}
                  disabled={!canAutoRelease || activeAction !== null}
                  className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-[10px] bg-[#A8E6C1] px-4 text-sm font-semibold text-[#0B0F0D] disabled:opacity-45"
                >
                  {activeAction === "auto_release" && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  {reviewWindowExpired
                    ? "Auto-Release"
                    : formatCountdown(reviewRemainingSecs)}
                </button>
              ) : currentStatus === InvoiceStatus.Funded &&
                deliveryDeadlineExpired ? (
                <button
                  type="button"
                  onClick={() => void executeEscrowAction("auto_refund")}
                  disabled={!canAutoRefund || activeAction !== null}
                  className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-[10px] bg-[#A8E6C1] px-4 text-sm font-semibold text-[#0B0F0D] disabled:opacity-45"
                >
                  {activeAction === "auto_refund" && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  Auto-Refund
                </button>
              ) : (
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
              )}
            </div>
          )}
        </div>
      )}
      </div>

      {/* Dedicated Printable Swiss-Ledger Audit Receipt */}
      {onChainInvoice && (
        <article className="print-only-receipt hidden print:block">
          <div className="border-b-2 border-[#0B0F0D] pb-4">
            <div className="flex items-baseline justify-between">
              <h1 className="font-display text-2xl font-bold tracking-tight text-[#0B0F0D]">
                KovaVault Audit Receipt
              </h1>
              <span className="font-mono-tabular text-xs text-[#4B5E56]">
                Generated {new Date().toISOString()}
              </span>
            </div>
            <p className="mt-1 text-xs text-[#4B5E56]">
              Stellar Testnet Escrow &amp; Yield Settlement Record
            </p>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-6 border-b border-[#E3EAE6] pb-6 text-sm">
            <div>
              <p className="text-xs font-medium text-[#4B5E56]">Invoice ID</p>
              <p className="font-mono-tabular mt-1 font-bold text-[#0B0F0D]">
                #{invoiceId}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-[#4B5E56]">
                On-Chain Status
              </p>
              <p className="mt-1 font-bold text-[#0B0F0D]">
                {statusLabel(onChainInvoice.status)}
              </p>
            </div>
          </div>

          <div className="mt-6 border-b border-[#E3EAE6] pb-6">
            <p className="text-xs font-medium text-[#4B5E56]">
              Invoice Title &amp; Scope
            </p>
            <h2 className="font-display mt-1 text-lg font-bold text-[#0B0F0D]">
              {decryptedPayload
                ? decryptedPayload.title
                : "Encrypted / Key Not Provided"}
            </h2>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-[1.6] text-[#0B0F0D]">
              {decryptedPayload
                ? decryptedPayload.description
                : "Decryption key (#key=) was not present when generating this receipt."}
            </p>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-4 border-b border-[#E3EAE6] pb-6 text-xs">
            <div>
              <p className="font-medium text-[#4B5E56]">Freelancer Address</p>
              <p className="font-mono-tabular mt-0.5 break-all text-[#0B0F0D]">
                {onChainInvoice.freelancer}
              </p>
            </div>
            <div>
              <p className="font-medium text-[#4B5E56]">Client Address</p>
              <p className="font-mono-tabular mt-0.5 break-all text-[#0B0F0D]">
                {onChainInvoice.client ?? "Unfunded"}
              </p>
            </div>
          </div>

          <div className="mt-6 border-b border-[#E3EAE6] pb-6 text-sm">
            <div className="flex justify-between py-1.5">
              <span className="text-[#4B5E56]">Principal</span>
              <span className="font-mono-tabular font-semibold text-[#0B0F0D]">
                ${formatUsdc(receiptPrincipal)} USDC
              </span>
            </div>
            <div className="flex justify-between py-1.5">
              <span className="text-[#4B5E56]">
                Accrued / Settled Yield (4.50% APY)
              </span>
              <span className="font-mono-tabular font-semibold text-[#1F3D33]">
                +${formatUsdc(receiptYield, 6)} USDC
              </span>
            </div>
            <div className="mt-2 flex justify-between border-t border-[#E3EAE6] pt-2.5 text-base font-bold">
              <span>Total</span>
              <span className="font-mono-tabular text-[#0B0F0D]">
                ${formatUsdc(receiptTotal, 6)} USDC
              </span>
            </div>
          </div>

          <div className="mt-6 space-y-3 text-xs">
            <div>
              <p className="font-medium text-[#4B5E56]">
                On-Chain Commitment Hash (SHA-256)
              </p>
              <p className="font-mono-tabular mt-0.5 break-all text-[#0B0F0D]">
                {bytesToHex(onChainInvoice.metadata_hash)}
              </p>
            </div>
            {hasOnChainDeliveryHash && (
              <div>
                <p className="font-medium text-[#4B5E56]">
                  On-Chain Delivery Hash (SHA-256)
                </p>
                <p className="font-mono-tabular mt-0.5 break-all text-[#0B0F0D]">
                  {onChainDeliveryHex}
                </p>
              </div>
            )}
            <div>
              <p className="font-medium text-[#4B5E56]">Stellar Explorer</p>
              <a
                href={receiptProofUrl}
                className="font-mono-tabular mt-0.5 block break-all text-[#1F3D33] underline"
              >
                {receiptProofUrl}
              </a>
            </div>
          </div>
        </article>
      )}
    </>
  );
}
