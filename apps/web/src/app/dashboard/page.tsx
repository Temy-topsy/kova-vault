"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  Upload,
  X,
} from "lucide-react";
import {
  stroopsToUsdcNumber,
  useCurrency,
} from "@/components/CurrencyProvider";
import { useWallet } from "@/components/WalletProvider";
import {
  buildPaymentUrl,
  decryptInvoice,
  encryptInvoice,
  extractKeyFromHash,
  type InvoicePayload,
} from "@/lib/crypto";
import {
  InvoiceStatus,
  TEST_USDC_CONTRACT_ID,
  computeLiveYieldStroops,
  createEscrowClient,
  fetchOnChainInvoice,
  fetchPreviewWithdraw,
  formatUsdc,
  parseUsdc,
  statusLabel,
  stellarExpertTxUrl,
  truncateAddress,
  type Invoice,
} from "@/lib/stellar";
import type { StoredEncryptedInvoice } from "@/lib/invoice-store";

interface EnrichedInvoice {
  stored: StoredEncryptedInvoice;
  onChain: Invoice | null;
  accruedYield: bigint;
  localKey: string | null;
  decrypted: InvoicePayload | null;
}

interface CreatedLinkState {
  invoiceId: string;
  paymentUrl: string;
  txHash: string;
}

type RoleTab = "issued" | "paid";

type StatusFilter =
  | "All"
  | "Pending"
  | "Funded"
  | "Delivered"
  | "Disputed"
  | "Released";

const FILTER_OPTIONS: readonly StatusFilter[] = [
  "All",
  "Pending",
  "Funded",
  "Delivered",
  "Disputed",
  "Released",
];

const DELIVERY_DEADLINE_OPTIONS: readonly { label: string; secs: string }[] = [
  { label: "7 Days", secs: String(7 * 86_400) },
  { label: "14 Days", secs: String(14 * 86_400) },
  { label: "30 Days", secs: String(30 * 86_400) },
  { label: "2 Minutes (Testnet Demo)", secs: "120" },
];

const REVIEW_WINDOW_OPTIONS: readonly { label: string; secs: string }[] = [
  { label: "3 Days", secs: String(3 * 86_400) },
  { label: "7 Days", secs: String(7 * 86_400) },
  { label: "14 Days", secs: String(14 * 86_400) },
  { label: "2 Minutes (Testnet Demo)", secs: "120" },
];

const LOCAL_KEYS_STORAGE = "kovavault_invoice_keys";

function readLocalKeys(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(LOCAL_KEYS_STORAGE);
    if (!raw) {
      return {};
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      return {};
    }
    return parsed as Record<string, string>;
  } catch {
    return {};
  }
}

function saveLocalKey(invoiceId: string, key: string): void {
  try {
    const current = readLocalKeys();
    current[invoiceId] = key;
    window.localStorage.setItem(LOCAL_KEYS_STORAGE, JSON.stringify(current));
  } catch {
    // Ignore storage quota errors.
  }
}

function normalizeCandidateKey(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return null;
  }
  return extractKeyFromHash(
    trimmed.includes("#") ? trimmed : `#key=${trimmed}`
  );
}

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

function DashboardContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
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

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [clientLabel, setClientLabel] = useState("");
  const [amountInput, setAmountInput] = useState("250.00");
  const [deliveryDeadlineSecs, setDeliveryDeadlineSecs] = useState(
    String(7 * 86_400)
  );
  const [reviewWindowSecs, setReviewWindowSecs] = useState(String(3 * 86_400));
  const [isCreating, setIsCreating] = useState(false);
  const [createdLink, setCreatedLink] = useState<CreatedLinkState | null>(null);
  const [copied, setCopied] = useState(false);

  const [invoices, setInvoices] = useState<EnrichedInvoice[]>([]);
  const [isLoadingList, setIsLoadingList] = useState(true);
  const [roleTab, setRoleTab] = useState<RoleTab>("issued");
  const [activeFilter, setActiveFilter] = useState<StatusFilter>("All");
  const [nowSecs, setNowSecs] = useState<number>(() =>
    Math.floor(Date.now() / 1000)
  );
  const [unlockingId, setUnlockingId] = useState<string | null>(null);
  const [unlockInput, setUnlockInput] = useState("");
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  // Open modal automatically when arriving via sidebar "Create Invoice" link (?create=1).
  useEffect(() => {
    if (!address || searchParams.get("create") !== "1") {
      return;
    }
    const timer = window.setTimeout(() => {
      setCreatedLink(null);
      setIsModalOpen(true);
      router.replace("/dashboard", { scroll: false });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [address, searchParams, router]);

  const loadInvoices = useCallback(async () => {
    setIsLoadingList(true);
    try {
      const response = await fetch("/api/invoices", { cache: "no-store" });
      if (!response.ok) {
        return;
      }
      const data = (await response.json()) as {
        invoices?: StoredEncryptedInvoice[];
      };
      const storedList = data.invoices ?? [];
      const localKeys = readLocalKeys();

      const enriched = await Promise.all(
        storedList.map(async (stored): Promise<EnrichedInvoice> => {
          let onChain: Invoice | null = null;
          let accruedYield = BigInt(0);
          const localKey = localKeys[stored.invoiceId] ?? null;
          let decrypted: InvoicePayload | null = null;

          if (/^\d+$/.test(stored.invoiceId)) {
            onChain = await fetchOnChainInvoice(BigInt(stored.invoiceId));
            if (
              onChain &&
              (onChain.status === InvoiceStatus.Funded ||
                onChain.status === InvoiceStatus.Delivered) &&
              onChain.yield_shares > BigInt(0)
            ) {
              const withdrawable = await fetchPreviewWithdraw(
                onChain.yield_shares
              );
              if (withdrawable > onChain.amount) {
                accruedYield = withdrawable - onChain.amount;
              }
            }
          }

          if (localKey) {
            try {
              decrypted = await decryptInvoice(
                {
                  ciphertext: stored.ciphertext,
                  iv: stored.iv,
                  salt: stored.salt,
                },
                localKey
              );
            } catch {
              decrypted = null;
            }
          }

          return {
            stored,
            onChain,
            accruedYield,
            localKey,
            decrypted,
          };
        })
      );

      setInvoices(enriched);
    } finally {
      setIsLoadingList(false);
    }
  }, []);

  useEffect(() => {
    if (!address) {
      return;
    }
    const timer = window.setTimeout(() => {
      void loadInvoices();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [address, loadInvoices]);

  // Live 1-second yield ticker when any Funded or Delivered invoice is active.
  useEffect(() => {
    const hasActiveYield = invoices.some(
      (item) =>
        item.onChain &&
        (item.onChain.status === InvoiceStatus.Funded ||
          item.onChain.status === InvoiceStatus.Delivered)
    );
    if (!hasActiveYield) {
      return;
    }
    const interval = window.setInterval(() => {
      setNowSecs(Math.floor(Date.now() / 1000));
    }, 1_000);
    return () => window.clearInterval(interval);
  }, [invoices]);

  const handleExportBackup = () => {
    const keys = readLocalKeys();
    const count = Object.keys(keys).length;
    if (count === 0) {
      showToast({
        type: "error",
        message: "No local decryption keys found to export.",
      });
      return;
    }
    const blob = new Blob([JSON.stringify(keys, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `kovavault-keys-backup-${new Date()
      .toISOString()
      .slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast({
      type: "success",
      message: `Exported ${count} invoice ${count === 1 ? "key" : "keys"} to JSON.`,
    });
  };

  const handleImportBackup = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }

    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        throw new Error("Backup file must be a JSON object mapping invoiceId to key.");
      }

      const entries = Object.entries(parsed as Record<string, unknown>);
      let importedCount = 0;
      for (const [id, rawVal] of entries) {
        if (typeof rawVal !== "string") {
          continue;
        }
        const validKey = normalizeCandidateKey(rawVal);
        if (validKey) {
          saveLocalKey(id, validKey);
          importedCount += 1;
        }
      }

      if (importedCount === 0) {
        throw new Error("No valid invoice keys were found in the backup file.");
      }

      showToast({
        type: "success",
        message: `Restored ${importedCount} invoice ${importedCount === 1 ? "key" : "keys"
          } from backup.`,
      });
      await loadInvoices();
    } catch (error: unknown) {
      showToast({
        type: "error",
        message:
          error instanceof Error
            ? error.message
            : "Failed to import key backup.",
      });
    }
  };

  const handleUnlockRow = async (
    item: EnrichedInvoice,
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    const validKey = normalizeCandidateKey(unlockInput);
    if (!validKey) {
      showToast({
        type: "error",
        message: "Paste a valid #key= or full /pay/[id]#key= link.",
      });
      return;
    }

    try {
      const decrypted = await decryptInvoice(
        {
          ciphertext: item.stored.ciphertext,
          iv: item.stored.iv,
          salt: item.stored.salt,
        },
        validKey
      );
      saveLocalKey(item.stored.invoiceId, validKey);
      setInvoices((prev) =>
        prev.map((row) =>
          row.stored.invoiceId === item.stored.invoiceId
            ? { ...row, localKey: validKey, decrypted }
            : row
        )
      );
      setUnlockingId(null);
      setUnlockInput("");
      showToast({
        type: "success",
        message: `Invoice #${item.stored.invoiceId} unlocked locally.`,
      });
    } catch {
      showToast({
        type: "error",
        message: "That key does not decrypt this invoice.",
      });
    }
  };

  const handleCreateInvoice = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!address) {
      showToast({
        type: "error",
        message: "Connect Stellar Wallet or create a 1-Click Local Key first.",
      });
      return;
    }

    const trimmedTitle = title.trim();
    const trimmedDescription = description.trim();
    const trimmedClient = clientLabel.trim();

    if (!trimmedTitle || !trimmedDescription) {
      showToast({
        type: "error",
        message: "Provide both an invoice title and deliverable scope.",
      });
      return;
    }

    let amountStroops: bigint;
    try {
      amountStroops = parseUsdc(amountInput);
      if (amountStroops <= BigInt(0)) {
        throw new Error("Amount must be greater than zero.");
      }
    } catch (error: unknown) {
      showToast({
        type: "error",
        message:
          error instanceof Error ? error.message : "Invalid USDC amount.",
      });
      return;
    }

    setIsCreating(true);
    setCreatedLink(null);

    try {
      const createdAt = new Date().toISOString();
      const encrypted = await encryptInvoice({
        title: trimmedTitle,
        description: trimmedDescription,
        ...(trimmedClient ? { clientLabel: trimmedClient } : {}),
        createdAt,
      });

      const escrowClient = createEscrowClient({ publicKey: address });
      const assembled = await escrowClient.create_invoice({
        freelancer: address,
        token: TEST_USDC_CONTRACT_ID,
        amount: amountStroops,
        metadata_hash: encrypted.metadataHashBytes,
        delivery_deadline_secs: BigInt(deliveryDeadlineSecs),
        review_window_secs: BigInt(reviewWindowSecs),
      });

      if (assembled.result.isErr()) {
        throw new Error(
          `Contract rejected create_invoice: ${assembled.result.unwrapErr().message}`
        );
      }

      const onChainInvoiceId = assembled.result.unwrap().toString();

      const signedXdr = await signXdr(assembled.toXDR());
      const sponsorResult = await fetch("/api/sponsor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transactionXdr: signedXdr }),
      });

      const sponsorData = (await sponsorResult.json()) as {
        txHash?: string;
        error?: string;
      };
      if (!sponsorResult.ok || !sponsorData.txHash) {
        throw new Error(
          sponsorData.error ?? "Gasless transaction submission failed."
        );
      }

      const storeResponse = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceId: onChainInvoiceId,
          ciphertext: encrypted.blob.ciphertext,
          iv: encrypted.blob.iv,
          salt: encrypted.blob.salt,
          metadataHashHex: encrypted.metadataHashHex,
          createdAt,
        }),
      });

      if (!storeResponse.ok) {
        throw new Error(
          "Invoice created on-chain, but ciphertext storage failed."
        );
      }

      saveLocalKey(onChainInvoiceId, encrypted.shareableKey);

      const paymentUrl = buildPaymentUrl(
        window.location.origin,
        onChainInvoiceId,
        encrypted.shareableKey
      );

      setCreatedLink({
        invoiceId: onChainInvoiceId,
        paymentUrl,
        txHash: sponsorData.txHash,
      });
      setTitle("");
      setDescription("");
      setClientLabel("");
      setAmountInput("250.00");
      setDeliveryDeadlineSecs(String(7 * 86_400));
      setReviewWindowSecs(String(3 * 86_400));

      showToast({
        type: "success",
        message: `Encrypted invoice #${onChainInvoiceId} created.`,
        txHash: sponsorData.txHash,
      });

      await Promise.all([loadInvoices(), refreshBalance()]);
    } catch (error: unknown) {
      showToast({
        type: "error",
        message:
          error instanceof Error
            ? error.message
            : "Failed to create encrypted invoice.",
      });
    } finally {
      setIsCreating(false);
    }
  };

  const handleCopyLink = async () => {
    if (!createdLink) {
      return;
    }
    await navigator.clipboard.writeText(createdLink.paymentUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const openCreateModal = () => {
    setCreatedLink(null);
    setIsModalOpen(true);
  };

  // Wallet Gate Screen — centered vertically & horizontally on Paper canvas
  if (!address) {
    return (
      <div className="my-auto flex justify-center py-8">
        <div className="w-full max-w-[480px] rounded-2xl border border-[#E3EAE6] bg-white p-8 sm:p-10">
          <img
            src="/brand/kovavault-mark.svg"
            alt="KovaVault"
            width={36}
            height={36}
            className="h-9 w-9"
          />
          <h1 className="font-display mt-5 text-[28px] font-bold tracking-[-0.025em] text-[#0B0F0D]">
            Sign in with Stellar
          </h1>
          <p className="mt-2.5 text-[15px] leading-[1.6] text-[#4B5E56]">
            Your Stellar wallet is your identity. No email, no password, and
            your keys never leave your device.
          </p>

          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={() => void createLocalKeypair()}
              disabled={isConnecting}
              className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-[10px] bg-[#A8E6C1] px-5 text-sm font-semibold text-[#0B0F0D] transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {isConnecting && <Loader2 className="h-4 w-4 animate-spin" />}
              {isConnecting ? "Activating..." : "1-Click Local Key"}
            </button>
            <button
              type="button"
              onClick={() => void connectFreighter()}
              disabled={isConnecting}
              className="inline-flex h-11 flex-1 items-center justify-center rounded-[10px] border border-[#DCE5DF] bg-white px-5 text-sm font-medium text-[#0B0F0D] transition-colors hover:bg-[#F1F5F3] disabled:opacity-50"
            >
              Connect Stellar Wallet
            </button>
          </div>
        </div>
      </div>
    );
  }

  const issuedInvoices = invoices.filter(
    (item) =>
      item.onChain?.freelancer === address ||
      (!item.onChain && Boolean(item.localKey))
  );
  const paidInvoices = invoices.filter(
    (item) => item.onChain?.client === address
  );
  const walletInvoices = invoices.filter(
    (item) =>
      item.onChain?.freelancer === address ||
      item.onChain?.client === address ||
      (!item.onChain && Boolean(item.localKey))
  );

  const getLiveItemYield = (item: EnrichedInvoice): bigint => {
    if (
      item.onChain &&
      (item.onChain.status === InvoiceStatus.Funded ||
        item.onChain.status === InvoiceStatus.Delivered)
    ) {
      const live = computeLiveYieldStroops(
        item.onChain.amount,
        item.onChain.funded_at,
        nowSecs
      );
      return live > item.accruedYield ? live : item.accruedYield;
    }
    return item.accruedYield;
  };

  // Live KPI totals scoped to connected wallet
  const totalLocked = walletInvoices.reduce((sum, item) => {
    if (
      item.onChain &&
      (item.onChain.status === InvoiceStatus.Funded ||
        item.onChain.status === InvoiceStatus.Delivered ||
        item.onChain.status === InvoiceStatus.Disputed)
    ) {
      return sum + item.onChain.amount;
    }
    return sum;
  }, BigInt(0));

  const totalAccruedYield = walletInvoices.reduce(
    (sum, item) => sum + getLiveItemYield(item),
    BigInt(0)
  );

  const totalReleased = walletInvoices.reduce((sum, item) => {
    if (item.onChain && item.onChain.status === InvoiceStatus.Released) {
      return sum + item.onChain.amount;
    }
    return sum;
  }, BigInt(0));

  // Auto-hiding Getting Started checklist
  const hasUsdc = usdcBalance !== null && usdcBalance > BigInt(0);
  const hasCreated = walletInvoices.length > 0;
  const hasFundedOrReleased = walletInvoices.some(
    (i) =>
      i.onChain &&
      (i.onChain.status === InvoiceStatus.Funded ||
        i.onChain.status === InvoiceStatus.Delivered ||
        i.onChain.status === InvoiceStatus.Released)
  );
  const completedSteps =
    1 + (hasUsdc ? 1 : 0) + (hasCreated ? 1 : 0) + (hasFundedOrReleased ? 1 : 0);

  const steps = [
    { label: "Connect wallet", done: true },
    { label: "Get test USDC", done: hasUsdc },
    { label: "Create invoice", done: hasCreated },
    { label: "Fund & release", done: hasFundedOrReleased },
  ];

  const tabInvoices = roleTab === "issued" ? issuedInvoices : paidInvoices;

  const filteredInvoices = tabInvoices.filter((item) => {
    if (activeFilter === "All") {
      return true;
    }
    if (!item.onChain) {
      return activeFilter === "Pending";
    }
    return statusLabel(item.onChain.status) === activeFilter;
  });

  return (
    <div className="space-y-8">
      {/* Clean Page Title */}
      <div>
        <h1 className="font-display text-[28px] font-bold tracking-[-0.025em] text-[#0B0F0D] sm:text-[32px]">
          Vault Overview
        </h1>
        <p className="mt-1 text-[15px] text-[#4B5E56]">
          Your escrow balances, accrued yield, and invoices.
        </p>
      </div>

      {/* Auto-Hiding Progress Bar (disappears once all 4 steps are done) */}
      {completedSteps < 4 && (
        <div className="flex flex-col gap-3 rounded-2xl border border-[#E3EAE6] bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-sm font-semibold text-[#0B0F0D]">
            Setup · {completedSteps}/4 complete
          </span>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
            {steps.map((step, idx) => (
              <span
                key={step.label}
                className={`inline-flex items-center gap-1.5 font-medium ${step.done ? "text-[#1F3D33]" : "text-[#6B7E76]"
                  }`}
              >
                <span
                  className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold ${step.done
                      ? "bg-[#A8E6C1] text-[#0B0F0D]"
                      : "bg-[#EEF3F0] text-[#6B7E76]"
                    }`}
                >
                  {step.done ? "✓" : idx + 1}
                </span>
                {step.label}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* 3 Airy KPI Cards */}
      <div className="space-y-2">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 sm:gap-5">
          <div className="rounded-2xl border border-[#E3EAE6] bg-white p-6">
            <p className="text-[13px] font-medium text-[#4B5E56]">
              Locked in escrow
            </p>
            <p className="font-mono-tabular mt-2.5 text-[28px] font-bold tracking-tight text-[#0B0F0D]">
              ${formatUsdc(totalLocked)}
            </p>
            {currency !== "USD" && (
              <p className="font-mono-tabular mt-1 text-xs text-[#6B7E76]">
                ≈ {formatEquivalent(stroopsToUsdcNumber(totalLocked))}
              </p>
            )}
          </div>

          <div className="rounded-2xl border border-[#E3EAE6] bg-white p-6">
            <p className="text-[13px] font-medium text-[#4B5E56]">
              Live yield · 4.50% APY
            </p>
            <p className="font-mono-tabular mt-2.5 text-[28px] font-bold tracking-tight text-[#1F3D33]">
              +${formatUsdc(totalAccruedYield, 6)}
            </p>
            {currency !== "USD" && (
              <p className="font-mono-tabular mt-1 text-xs text-[#6B7E76]">
                ≈ +{formatEquivalent(stroopsToUsdcNumber(totalAccruedYield))}
              </p>
            )}
          </div>

          <div className="rounded-2xl border border-[#E3EAE6] bg-white p-6">
            <p className="text-[13px] font-medium text-[#4B5E56]">
              Released payouts
            </p>
            <p className="font-mono-tabular mt-2.5 text-[28px] font-bold tracking-tight text-[#0B0F0D]">
              ${formatUsdc(totalReleased)}
            </p>
            {currency !== "USD" && (
              <p className="font-mono-tabular mt-1 text-xs text-[#6B7E76]">
                ≈ {formatEquivalent(stroopsToUsdcNumber(totalReleased))}
              </p>
            )}
          </div>
        </div>
        {currency !== "USD" && (
          <p className="text-right text-[11px] text-[#6B7E76]">
            Indicative FX reference; settles in USDC
          </p>
        )}
      </div>

      {/* Create Encrypted Invoice Action Banner (opens focused modal) */}
      <section className="flex flex-col justify-between gap-6 rounded-2xl border border-[#E3EAE6] bg-white p-6 sm:flex-row sm:items-center sm:p-8">
        <div className="flex items-start gap-4">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#E8F7EE] text-[#1F3D33]">
            <Lock strokeWidth={1.75} className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-[20px] font-bold tracking-[-0.02em] text-[#0B0F0D]">
              Create Encrypted Invoice
            </h2>
            <p className="mt-1 text-sm text-[#4B5E56]">
              Encrypt invoice details locally and share a private payment link.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-[10px] bg-[#A8E6C1] px-6 text-sm font-semibold text-[#0B0F0D] transition-opacity hover:opacity-90"
        >
          Create Invoice
          <ArrowRight className="h-4 w-4" />
        </button>
      </section>

      {/* Persistent Invoice Ledger */}
      <section className="space-y-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-display text-[20px] font-bold tracking-[-0.02em] text-[#0B0F0D]">
              Invoices
            </h2>
            <div className="inline-flex rounded-[10px] border border-[#E3EAE6] bg-white p-0.5">
              <button
                type="button"
                onClick={() => setRoleTab("issued")}
                className={`rounded-lg px-3 py-1 text-xs font-medium transition-colors ${roleTab === "issued"
                    ? "bg-[#1F3D33] text-[#F8FAF9]"
                    : "text-[#4B5E56] hover:text-[#0B0F0D]"
                  }`}
              >
                Issued by Me ({issuedInvoices.length})
              </button>
              <button
                type="button"
                onClick={() => setRoleTab("paid")}
                className={`rounded-lg px-3 py-1 text-xs font-medium transition-colors ${roleTab === "paid"
                    ? "bg-[#1F3D33] text-[#F8FAF9]"
                    : "text-[#4B5E56] hover:text-[#0B0F0D]"
                  }`}
              >
                Paid by Me ({paidInvoices.length})
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={backupInputRef}
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleImportBackup(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={handleExportBackup}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#DCE5DF] bg-white px-2.5 text-xs font-medium text-[#4B5E56] transition-colors hover:bg-[#F1F5F3] hover:text-[#0B0F0D]"
            >
              <Download className="h-3.5 w-3.5" />
              Export Key Backup (.json)
            </button>
            <button
              type="button"
              onClick={() => backupInputRef.current?.click()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#DCE5DF] bg-white px-2.5 text-xs font-medium text-[#4B5E56] transition-colors hover:bg-[#F1F5F3] hover:text-[#0B0F0D]"
            >
              <Upload className="h-3.5 w-3.5" />
              Import Backup (.json)
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {FILTER_OPTIONS.map((filter) => (
              <button
                key={filter}
                type="button"
                onClick={() => setActiveFilter(filter)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${activeFilter === filter
                    ? "bg-[#1F3D33] text-[#F8FAF9]"
                    : "text-[#4B5E56] hover:bg-[#EDF2EF] hover:text-[#0B0F0D]"
                  }`}
              >
                {filter}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void loadInvoices()}
            disabled={isLoadingList}
            aria-label="Refresh invoices"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#DCE5DF] bg-white px-2.5 text-xs font-medium text-[#4B5E56] transition-colors hover:bg-[#F1F5F3] hover:text-[#0B0F0D]"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isLoadingList ? "animate-spin" : ""}`}
            />
            Sync
          </button>
        </div>

        {isLoadingList && invoices.length === 0 ? (
          <div className="flex items-center justify-center gap-2.5 rounded-2xl border border-[#E3EAE6] bg-white p-12 text-sm text-[#4B5E56]">
            <Loader2 className="h-4 w-4 animate-spin text-[#1F3D33]" />
            Loading invoices...
          </div>
        ) : filteredInvoices.length === 0 ? (
          <div className="rounded-2xl border border-[#E3EAE6] bg-white p-12 text-center">
            <p className="font-display text-base font-bold text-[#0B0F0D]">
              {roleTab === "paid" ? "No paid invoices yet" : "No invoices yet"}
            </p>
            <p className="mt-1.5 text-sm text-[#4B5E56]">
              {roleTab === "paid"
                ? "Invoices funded by this wallet appear here automatically."
                : "Create your first encrypted invoice to get started."}
            </p>
            {roleTab === "issued" && (
              <button
                type="button"
                onClick={openCreateModal}
                className="mt-5 inline-flex h-10 items-center justify-center gap-1.5 rounded-[10px] bg-[#A8E6C1] px-5 text-xs font-semibold text-[#0B0F0D] transition-opacity hover:opacity-90"
              >
                Create Invoice
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-[#E3EAE6] bg-white">
            {/* Desktop Table */}
            <div className="hidden sm:block">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E3EAE6] text-xs font-medium text-[#4B5E56]">
                    <th className="px-6 py-3.5">Invoice</th>
                    <th className="px-6 py-3.5">
                      {roleTab === "issued" ? "Client" : "Freelancer"}
                    </th>
                    <th className="px-6 py-3.5 text-right">Amount</th>
                    <th className="px-6 py-3.5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3EAE6]">
                  {filteredInvoices.map((item) => {
                    const status = item.onChain ? item.onChain.status : null;
                    const liveYield = getLiveItemYield(item);
                    const payHref = item.localKey
                      ? `/pay/${item.stored.invoiceId}#key=${item.localKey}`
                      : `/pay/${item.stored.invoiceId}`;
                    const displayTitle =
                      item.decrypted?.title ??
                      `Encrypted invoice #${item.stored.invoiceId}`;
                    const counterpartyLabel =
                      roleTab === "issued"
                        ? item.decrypted?.clientLabel ??
                        (item.onChain?.client
                          ? truncateAddress(item.onChain.client, 5, 4)
                          : "Private")
                        : item.onChain
                          ? truncateAddress(item.onChain.freelancer, 5, 4)
                          : "Private";
                    const isUnlocking = unlockingId === item.stored.invoiceId;
                    const needsKey = !item.localKey;

                    return (
                      <tr
                        key={item.stored.invoiceId}
                        onClick={() => {
                          if (!isUnlocking) {
                            router.push(payHref);
                          }
                        }}
                        className="cursor-pointer transition-colors hover:bg-[#F8FAF9]"
                      >
                        <td className="px-6 py-4">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <Link
                              href={payHref}
                              onClick={(e) => e.stopPropagation()}
                              className="font-semibold text-[#0B0F0D] hover:underline"
                            >
                              {displayTitle}
                            </Link>
                            {needsKey && !isUnlocking && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setUnlockingId(item.stored.invoiceId);
                                  setUnlockInput("");
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#DFC4D2] bg-[#F9EFF4] px-2 py-0.5 text-[11px] font-medium text-[#806172] hover:bg-[#F3E3EC]"
                              >
                                <KeyRound className="h-3 w-3" />
                                Paste #key= to Unlock
                              </button>
                            )}
                          </div>
                          <p className="font-mono-tabular mt-0.5 text-xs text-[#6B7E76]">
                            #{item.stored.invoiceId}
                          </p>
                          {isUnlocking && (
                            <form
                              onSubmit={(e) => void handleUnlockRow(item, e)}
                              onClick={(e) => e.stopPropagation()}
                              className="mt-2.5 flex items-center gap-2"
                            >
                              <input
                                type="text"
                                value={unlockInput}
                                onChange={(e) => setUnlockInput(e.target.value)}
                                placeholder="Paste #key=... or full link"
                                className="h-8 flex-1 rounded-lg border border-[#DCE5DF] bg-[#F8FAF9] px-2.5 text-xs text-[#0B0F0D] focus:border-[#1F3D33] focus:bg-white focus:outline-none"
                              />
                              <button
                                type="submit"
                                className="inline-flex h-8 items-center rounded-lg bg-[#A8E6C1] px-3 text-xs font-semibold text-[#0B0F0D]"
                              >
                                Unlock
                              </button>
                              <button
                                type="button"
                                onClick={() => setUnlockingId(null)}
                                className="inline-flex h-8 items-center rounded-lg border border-[#DCE5DF] bg-white px-2.5 text-xs text-[#4B5E56]"
                              >
                                Cancel
                              </button>
                            </form>
                          )}
                        </td>
                        <td className="px-6 py-4 text-[#4B5E56]">
                          {counterpartyLabel}
                        </td>
                        <td className="font-mono-tabular px-6 py-4 text-right">
                          <span className="font-semibold text-[#0B0F0D]">
                            {item.onChain
                              ? `$${formatUsdc(item.onChain.amount)}`
                              : "--"}
                          </span>
                          {item.onChain && currency !== "USD" && (
                            <p className="text-[11px] text-[#6B7E76]">
                              ≈{" "}
                              {formatEquivalent(
                                stroopsToUsdcNumber(item.onChain.amount)
                              )}
                            </p>
                          )}
                          {liveYield > BigInt(0) && (
                            <p className="text-[11px] font-medium text-[#1F3D33]">
                              +${formatUsdc(liveYield, 6)}
                            </p>
                          )}
                        </td>
                        <td className="px-6 py-4 text-right">
                          <span
                            className={`inline-block rounded-lg border px-2.5 py-1 text-xs font-medium ${statusBadgeClass(
                              status
                            )}`}
                          >
                            {status !== null ? statusLabel(status) : "Indexing"}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile List */}
            <div className="divide-y divide-[#E3EAE6] sm:hidden">
              {filteredInvoices.map((item) => {
                const status = item.onChain ? item.onChain.status : null;
                const liveYield = getLiveItemYield(item);
                const payHref = item.localKey
                  ? `/pay/${item.stored.invoiceId}#key=${item.localKey}`
                  : `/pay/${item.stored.invoiceId}`;
                const displayTitle =
                  item.decrypted?.title ??
                  `Encrypted invoice #${item.stored.invoiceId}`;
                const displaySub = item.decrypted?.clientLabel
                  ? `${item.decrypted.clientLabel} · #${item.stored.invoiceId}`
                  : `#${item.stored.invoiceId}`;
                const isUnlocking = unlockingId === item.stored.invoiceId;
                const needsKey = !item.localKey;

                return (
                  <div key={item.stored.invoiceId} className="px-5 py-4">
                    <Link href={payHref} className="block">
                      <div className="flex items-start justify-between gap-3">
                        <p className="truncate text-sm font-semibold text-[#0B0F0D]">
                          {displayTitle}
                        </p>
                        <span
                          className={`inline-block shrink-0 rounded-lg border px-2 py-0.5 text-xs font-medium ${statusBadgeClass(
                            status
                          )}`}
                        >
                          {status !== null ? statusLabel(status) : "Indexing"}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-xs">
                        <span className="text-[#4B5E56]">{displaySub}</span>
                        <span className="font-mono-tabular font-semibold text-[#0B0F0D]">
                          {item.onChain
                            ? `$${formatUsdc(item.onChain.amount)}`
                            : "--"}
                          {item.onChain && currency !== "USD" && (
                            <span className="ml-1.5 font-normal text-[#6B7E76]">
                              (≈{" "}
                              {formatEquivalent(
                                stroopsToUsdcNumber(item.onChain.amount)
                              )}
                              )
                            </span>
                          )}
                          {liveYield > BigInt(0) && (
                            <span className="ml-1.5 font-medium text-[#1F3D33]">
                              (+${formatUsdc(liveYield, 6)})
                            </span>
                          )}
                        </span>
                      </div>
                    </Link>

                    {needsKey && !isUnlocking && (
                      <button
                        type="button"
                        onClick={() => {
                          setUnlockingId(item.stored.invoiceId);
                          setUnlockInput("");
                        }}
                        className="mt-2.5 inline-flex items-center gap-1 rounded-lg border border-[#DFC4D2] bg-[#F9EFF4] px-2.5 py-1 text-[11px] font-medium text-[#806172]"
                      >
                        <KeyRound className="h-3 w-3" />
                        Paste #key= to Unlock
                      </button>
                    )}

                    {isUnlocking && (
                      <form
                        onSubmit={(e) => void handleUnlockRow(item, e)}
                        className="mt-2.5 flex items-center gap-2"
                      >
                        <input
                          type="text"
                          value={unlockInput}
                          onChange={(e) => setUnlockInput(e.target.value)}
                          placeholder="Paste #key=... or full link"
                          className="h-8 flex-1 rounded-lg border border-[#DCE5DF] bg-[#F8FAF9] px-2.5 text-xs text-[#0B0F0D] focus:border-[#1F3D33] focus:bg-white focus:outline-none"
                        />
                        <button
                          type="submit"
                          className="inline-flex h-8 items-center rounded-lg bg-[#A8E6C1] px-3 text-xs font-semibold text-[#0B0F0D]"
                        >
                          Unlock
                        </button>
                        <button
                          type="button"
                          onClick={() => setUnlockingId(null)}
                          className="inline-flex h-8 items-center rounded-lg border border-[#DCE5DF] bg-white px-2.5 text-xs text-[#4B5E56]"
                        >
                          Cancel
                        </button>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Create Encrypted Invoice Modal / Mobile Sheet */}
      {isModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-invoice-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#0B0F0D]/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
        >
          <div className="max-h-[92dvh] w-full max-w-[480px] overflow-y-auto rounded-t-2xl border border-[#E3EAE6] bg-white p-6 shadow-2xl sm:rounded-2xl sm:p-8">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2
                  id="create-invoice-title"
                  className="font-display text-[22px] font-bold tracking-[-0.02em] text-[#0B0F0D]"
                >
                  {createdLink
                    ? `Invoice #${createdLink.invoiceId} ready`
                    : "New encrypted invoice"}
                </h2>
                <p className="mt-1 text-sm text-[#4B5E56]">
                  {createdLink
                    ? "Share this full link with your client."
                    : "Encrypted locally before leaving your browser."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                aria-label="Close modal"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#4B5E56] hover:bg-[#F1F5F3] hover:text-[#0B0F0D]"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            {!createdLink ? (
              <form
                onSubmit={(e) => void handleCreateInvoice(e)}
                className="mt-6 space-y-4"
              >
                <div>
                  <label
                    htmlFor="modal-invoice-title"
                    className="block text-sm font-medium text-[#0B0F0D]"
                  >
                    Title
                  </label>
                  <input
                    id="modal-invoice-title"
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Brand identity, phase 2"
                    className="mt-1.5 h-11 w-full rounded-[10px] border border-[#DCE5DF] bg-[#F8FAF9] px-3.5 text-sm text-[#0B0F0D] placeholder:text-[#8A9B93] focus:border-[#1F3D33] focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="modal-invoice-amount"
                      className="block text-sm font-medium text-[#0B0F0D]"
                    >
                      Amount (USDC)
                    </label>
                    <input
                      id="modal-invoice-amount"
                      type="text"
                      inputMode="decimal"
                      required
                      value={amountInput}
                      onChange={(e) => setAmountInput(e.target.value)}
                      placeholder="1,250.00"
                      className="font-mono-tabular mt-1.5 h-11 w-full rounded-[10px] border border-[#DCE5DF] bg-[#F8FAF9] px-3.5 text-sm text-[#0B0F0D] placeholder:text-[#8A9B93] focus:border-[#1F3D33] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="modal-invoice-client"
                      className="block text-sm font-medium text-[#0B0F0D]"
                    >
                      Client (optional)
                    </label>
                    <input
                      id="modal-invoice-client"
                      type="text"
                      value={clientLabel}
                      onChange={(e) => setClientLabel(e.target.value)}
                      placeholder="Northwind Studio"
                      className="mt-1.5 h-11 w-full rounded-[10px] border border-[#DCE5DF] bg-[#F8FAF9] px-3.5 text-sm text-[#0B0F0D] placeholder:text-[#8A9B93] focus:border-[#1F3D33] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="modal-invoice-description"
                    className="block text-sm font-medium text-[#0B0F0D]"
                  >
                    Scope
                  </label>
                  <textarea
                    id="modal-invoice-description"
                    rows={3}
                    required
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Deliverables and acceptance criteria."
                    className="mt-1.5 w-full rounded-[10px] border border-[#DCE5DF] bg-[#F8FAF9] px-3.5 py-2.5 text-sm text-[#0B0F0D] placeholder:text-[#8A9B93] focus:border-[#1F3D33] focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="modal-delivery-deadline"
                      className="block text-sm font-medium text-[#0B0F0D]"
                    >
                      Delivery Deadline
                    </label>
                    <select
                      id="modal-delivery-deadline"
                      value={deliveryDeadlineSecs}
                      onChange={(e) => setDeliveryDeadlineSecs(e.target.value)}
                      className="mt-1.5 h-11 w-full rounded-[10px] border border-[#DCE5DF] bg-[#F8FAF9] px-3 text-sm text-[#0B0F0D] focus:border-[#1F3D33] focus:bg-white focus:outline-none"
                    >
                      {DELIVERY_DEADLINE_OPTIONS.map((opt) => (
                        <option key={opt.secs} value={opt.secs}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="modal-review-window"
                      className="block text-sm font-medium text-[#0B0F0D]"
                    >
                      Review Window
                    </label>
                    <select
                      id="modal-review-window"
                      value={reviewWindowSecs}
                      onChange={(e) => setReviewWindowSecs(e.target.value)}
                      className="mt-1.5 h-11 w-full rounded-[10px] border border-[#DCE5DF] bg-[#F8FAF9] px-3 text-sm text-[#0B0F0D] focus:border-[#1F3D33] focus:bg-white focus:outline-none"
                    >
                      {REVIEW_WINDOW_OPTIONS.map((opt) => (
                        <option key={opt.secs} value={opt.secs}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="inline-flex h-11 flex-1 items-center justify-center rounded-[10px] border border-[#DCE5DF] bg-white px-4 text-sm font-medium text-[#0B0F0D] hover:bg-[#F1F5F3]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isCreating}
                    className="inline-flex h-11 flex-[1.5] items-center justify-center gap-2 rounded-[10px] bg-[#A8E6C1] px-5 text-sm font-semibold text-[#0B0F0D] transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    {isCreating && <Loader2 className="h-4 w-4 animate-spin" />}
                    {isCreating ? "Creating..." : "Create Invoice"}
                  </button>
                </div>
              </form>
            ) : (
              <div className="mt-6 space-y-4">
                <code className="font-mono-tabular block break-all rounded-xl border border-[#BFE6CE] bg-[#E8F7EE] p-3.5 text-xs text-[#1F3D33]">
                  {createdLink.paymentUrl}
                </code>

                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => void handleCopyLink()}
                    className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-[10px] bg-[#A8E6C1] px-4 text-sm font-semibold text-[#0B0F0D]"
                  >
                    {copied ? (
                      <Check className="h-4 w-4" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                    {copied ? "Copied" : "Copy link"}
                  </button>
                  <Link
                    href={`/pay/${createdLink.invoiceId}#key=${readLocalKeys()[createdLink.invoiceId] ?? ""
                      }`}
                    onClick={() => setIsModalOpen(false)}
                    className="inline-flex h-11 flex-1 items-center justify-center rounded-[10px] border border-[#DCE5DF] bg-white px-4 text-sm font-medium text-[#0B0F0D] hover:bg-[#F1F5F3]"
                  >
                    Open checkout
                  </Link>
                </div>

                <div className="flex items-center justify-between pt-2 text-xs text-[#4B5E56]">
                  <span>Key never reaches our server.</span>
                  <a
                    href={stellarExpertTxUrl(createdLink.txHash)}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono-tabular inline-flex items-center gap-1 font-medium text-[#1F3D33] hover:underline"
                  >
                    On-chain TX
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center gap-2 py-20 text-sm text-[#4B5E56]">
          <Loader2 className="h-4 w-4 animate-spin text-[#1F3D33]" />
          Loading dashboard...
        </div>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}
