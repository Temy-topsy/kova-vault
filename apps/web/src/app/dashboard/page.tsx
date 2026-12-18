"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { useWallet } from "@/components/WalletProvider";
import { buildPaymentUrl, encryptInvoice } from "@/lib/crypto";
import {
  InvoiceStatus,
  TEST_USDC_CONTRACT_ID,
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
}

interface CreatedLinkState {
  invoiceId: string;
  paymentUrl: string;
  txHash: string;
}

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

function statusBadgeClass(status: InvoiceStatus | null): string {
  switch (status) {
    case InvoiceStatus.Funded:
      return "border-[#BAE6FD] bg-[#F0F9FF] text-[#0284C7]";
    case InvoiceStatus.Released:
      return "border-[#A7F3D0] bg-[#ECFDF5] text-[#059669]";
    case InvoiceStatus.Disputed:
      return "border-[#FECACA] bg-[#FEF2F2] text-[#DC2626]";
    case InvoiceStatus.Refunded:
      return "border-[#E4E4E7] bg-[#FAFAFA] text-[#52525B]";
    case InvoiceStatus.Created:
    default:
      return "border-[#FDE68A] bg-[#FFFBEB] text-[#D97706]";
  }
}

export default function DashboardPage() {
  const {
    address,
    isConnecting,
    connectFreighter,
    createLocalKeypair,
    signXdr,
    refreshBalance,
    showToast,
  } = useWallet();

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [clientLabel, setClientLabel] = useState("");
  const [amountInput, setAmountInput] = useState("250");
  const [isCreating, setIsCreating] = useState(false);
  const [createdLink, setCreatedLink] = useState<CreatedLinkState | null>(null);
  const [copied, setCopied] = useState(false);

  const [invoices, setInvoices] = useState<EnrichedInvoice[]>([]);
  const [isLoadingList, setIsLoadingList] = useState(true);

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

          if (/^\d+$/.test(stored.invoiceId)) {
            onChain = await fetchOnChainInvoice(BigInt(stored.invoiceId));
            if (
              onChain &&
              onChain.status === InvoiceStatus.Funded &&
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

          return {
            stored,
            onChain,
            accruedYield,
            localKey: localKeys[stored.invoiceId] ?? null,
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
    void loadInvoices();
  }, [address, loadInvoices]);

  const handleCreateInvoice = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!address) {
      showToast({
        type: "error",
        message:
          "Connect Freighter or click '1-Click Local Key' in the header first.",
      });
      return;
    }

    const trimmedTitle = title.trim();
    const trimmedDescription = description.trim();
    const trimmedClient = clientLabel.trim();

    if (!trimmedTitle || !trimmedDescription) {
      showToast({
        type: "error",
        message: "Provide both an invoice title and deliverable description.",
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
      // 1. Encrypt invoice details locally in the browser (never send plaintext to the server).
      const createdAt = new Date().toISOString();
      const encrypted = await encryptInvoice({
        title: trimmedTitle,
        description: trimmedDescription,
        ...(trimmedClient ? { clientLabel: trimmedClient } : {}),
        createdAt,
      });

      // 2. Build & simulate the Soroban create_invoice transaction to obtain the on-chain ID.
      const escrowClient = createEscrowClient({ publicKey: address });
      const assembled = await escrowClient.create_invoice({
        freelancer: address,
        token: TEST_USDC_CONTRACT_ID,
        amount: amountStroops,
        metadata_hash: encrypted.metadataHashBytes,
      });

      if (assembled.result.isErr()) {
        throw new Error(
          `Contract rejected create_invoice: ${assembled.result.unwrapErr().message}`
        );
      }

      const onChainInvoiceId = assembled.result.unwrap().toString();

      // 3. Sign XDR with connected wallet and submit gaslessly via /api/sponsor.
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

      // 4. Persist encrypted ciphertext blob keyed by the on-chain invoice ID.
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
        throw new Error("Invoice created on-chain, but ciphertext storage failed.");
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
      setAmountInput("250");

      showToast({
        type: "success",
        message: `Encrypted invoice #${onChainInvoiceId} created gaslessly on Stellar Testnet.`,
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

  // Compute live KPI totals from on-chain escrow records.
  const totalLocked = invoices.reduce((sum, item) => {
    if (
      item.onChain &&
      (item.onChain.status === InvoiceStatus.Funded ||
        item.onChain.status === InvoiceStatus.Disputed)
    ) {
      return sum + item.onChain.amount;
    }
    return sum;
  }, BigInt(0));

  const totalAccruedYield = invoices.reduce(
    (sum, item) => sum + item.accruedYield,
    BigInt(0)
  );

  const totalReleased = invoices.reduce((sum, item) => {
    if (item.onChain && item.onChain.status === InvoiceStatus.Released) {
      return sum + item.onChain.amount;
    }
    return sum;
  }, BigInt(0));

  if (!address) {
    return (
      <div className="mx-auto mt-10 max-w-lg rounded-lg border border-[#E4E4E7] bg-white p-8">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[#059669]" />
          <p className="font-mono-tabular text-xs uppercase tracking-wider text-[#52525B]">
            Non-Custodial Identity
          </p>
        </div>

        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-[#09090B]">
          Sign in with Stellar
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#52525B]">
          Your Stellar wallet is your non-custodial identity. Connect Freighter
          or create a 1-click Testnet keypair to encrypt invoices locally,
          publish commitments on-chain with zero XLM gas, and track live escrow
          yield.
        </p>

        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={() => void connectFreighter()}
            disabled={isConnecting}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-md border border-[#E4E4E7] bg-white px-4 py-2.5 text-xs font-medium text-[#09090B] transition-colors hover:bg-[#FAFAFA] disabled:opacity-50"
          >
            <Wallet className="h-4 w-4 text-[#52525B]" />
            Connect Freighter
          </button>
          <button
            type="button"
            onClick={() => void createLocalKeypair()}
            disabled={isConnecting}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-md bg-[#0F172A] px-4 py-2.5 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {isConnecting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <KeyRound className="h-4 w-4" />
            )}
            {isConnecting
              ? "Activating Testnet Key..."
              : "1-Click Local Testnet Key"}
          </button>
        </div>

        <p className="mt-4 text-xs text-[#52525B]">
          For instant judge testing, the 1-Click Local Testnet Key activates a
          fresh Stellar Testnet account and USDC trustline automatically.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col justify-between gap-4 border-b border-[#E4E4E7] pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="font-mono-tabular text-xs uppercase tracking-wider text-[#52525B]">
            Freelancer Ledger
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#09090B]">
            Invoices &amp; Yield-Bearing Escrow
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void loadInvoices()}
          disabled={isLoadingList}
          className="inline-flex items-center gap-1.5 self-start rounded-md border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-medium text-[#09090B] transition-colors hover:bg-[#FAFAFA] disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 text-[#52525B] ${
              isLoadingList ? "animate-spin" : ""
            }`}
          />
          Refresh On-Chain State
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-lg border border-[#E4E4E7] bg-white p-5">
          <p className="text-xs font-medium text-[#52525B]">
            Total Locked Escrow
          </p>
          <p className="font-mono-tabular mt-2 text-2xl font-semibold text-[#0284C7]">
            ${formatUsdc(totalLocked)}
          </p>
        </div>
        <div className="rounded-lg border border-[#E4E4E7] bg-white p-5">
          <p className="text-xs font-medium text-[#52525B]">
            Live Accrued Yield (4.50% APY)
          </p>
          <p className="font-mono-tabular mt-2 text-2xl font-semibold text-[#059669]">
            +${formatUsdc(totalAccruedYield, 4)}
          </p>
        </div>
        <div className="rounded-lg border border-[#E4E4E7] bg-white p-5">
          <p className="text-xs font-medium text-[#52525B]">Released Payouts</p>
          <p className="font-mono-tabular mt-2 text-2xl font-semibold text-[#09090B]">
            ${formatUsdc(totalReleased)}
          </p>
        </div>
      </div>

      {/* Create Encrypted Invoice Form */}
      <section className="rounded-lg border border-[#E4E4E7] bg-white p-6">
        <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-4">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-[#059669]" />
            <h2 className="text-sm font-semibold text-[#09090B]">
              Create Encrypted Invoice
            </h2>
          </div>
          <span className="font-mono-tabular text-xs text-[#52525B]">
            AES-256-GCM / Gasless Fee-Bump
          </span>
        </div>

        <form onSubmit={(e) => void handleCreateInvoice(e)} className="mt-5 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="invoice-title"
                className="block text-xs font-medium text-[#09090B]"
              >
                Invoice Title
              </label>
              <input
                id="invoice-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Brand Identity & Design System"
                className="mt-1.5 w-full rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-2 text-sm text-[#09090B] placeholder:text-[#A1A1AA] focus:border-[#09090B] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="invoice-amount"
                  className="block text-xs font-medium text-[#09090B]"
                >
                  Amount (USDC)
                </label>
                <input
                  id="invoice-amount"
                  type="text"
                  inputMode="decimal"
                  required
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="250.00"
                  className="font-mono-tabular mt-1.5 w-full rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-2 text-sm text-[#09090B] placeholder:text-[#A1A1AA] focus:border-[#09090B] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="invoice-client"
                  className="block text-xs font-medium text-[#09090B]"
                >
                  Client Label (Optional)
                </label>
                <input
                  id="invoice-client"
                  type="text"
                  value={clientLabel}
                  onChange={(e) => setClientLabel(e.target.value)}
                  placeholder="Acme Labs UK"
                  className="mt-1.5 w-full rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-2 text-sm text-[#09090B] placeholder:text-[#A1A1AA] focus:border-[#09090B] focus:bg-white focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div>
            <label
              htmlFor="invoice-description"
              className="block text-xs font-medium text-[#09090B]"
            >
              Deliverable Scope (Encrypted Locally)
            </label>
            <textarea
              id="invoice-description"
              rows={3}
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="List deliverables, milestone acceptance criteria, and timeline..."
              className="mt-1.5 w-full rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-2 text-sm text-[#09090B] placeholder:text-[#A1A1AA] focus:border-[#09090B] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-xs text-[#52525B]">
              Plaintext never leaves your browser. The decryption key is embedded
              only in the shareable URL hash fragment.
            </p>
            <button
              type="submit"
              disabled={isCreating}
              className="inline-flex items-center gap-2 rounded-md bg-[#0F172A] px-4 py-2 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {isCreating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              {isCreating
                ? "Encrypting & Submitting..."
                : "Create Encrypted Invoice (Gasless)"}
            </button>
          </div>
        </form>

        {createdLink && (
          <div className="mt-6 rounded-md border border-[#A7F3D0] bg-[#ECFDF5] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#065F46]">
                Invoice #{createdLink.invoiceId} Ready to Share
              </p>
              <a
                href={stellarExpertTxUrl(createdLink.txHash)}
                target="_blank"
                rel="noreferrer"
                className="font-mono-tabular inline-flex items-center gap-1 text-xs text-[#0284C7] hover:underline"
              >
                On-Chain TX
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-center">
              <code className="font-mono-tabular flex-1 overflow-x-auto rounded border border-[#A7F3D0] bg-white px-3 py-2 text-xs text-[#09090B]">
                {createdLink.paymentUrl}
              </code>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyLink()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#0F172A] px-3 py-2 text-xs font-medium text-white hover:opacity-90"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-[#34D399]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copied ? "Copied" : "Copy Link"}
                </button>
                <Link
                  href={`/pay/${createdLink.invoiceId}#key=${
                    readLocalKeys()[createdLink.invoiceId] ?? ""
                  }`}
                  className="inline-flex items-center rounded-md border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#09090B] hover:bg-[#FAFAFA]"
                >
                  Open
                </Link>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Invoices Ledger Table */}
      <section className="rounded-lg border border-[#E4E4E7] bg-white">
        <div className="flex items-center justify-between border-b border-[#E4E4E7] px-6 py-4">
          <h2 className="text-sm font-semibold text-[#09090B]">
            On-Chain Invoice Ledger
          </h2>
          <span className="font-mono-tabular text-xs text-[#52525B]">
            {invoices.length} {invoices.length === 1 ? "record" : "records"}
          </span>
        </div>

        {isLoadingList && invoices.length === 0 ? (
          <div className="flex items-center justify-center gap-2 p-10 text-xs text-[#52525B]">
            <Loader2 className="h-4 w-4 animate-spin" />
            Syncing encrypted invoices with Stellar Testnet...
          </div>
        ) : invoices.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#52525B]">
            No encrypted invoices yet. Create your first gasless invoice above.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-xs font-medium text-[#52525B]">
                  <th className="px-6 py-3">Invoice</th>
                  <th className="px-6 py-3">Status</th>
                  <th className="px-6 py-3 text-right">Amount</th>
                  <th className="px-6 py-3 text-right">Accrued Yield</th>
                  <th className="px-6 py-3">Commitment Hash</th>
                  <th className="px-6 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E4E7]">
                {invoices.map((item) => {
                  const status = item.onChain ? item.onChain.status : null;
                  const payHref = item.localKey
                    ? `/pay/${item.stored.invoiceId}#key=${item.localKey}`
                    : `/pay/${item.stored.invoiceId}`;

                  return (
                    <tr
                      key={item.stored.invoiceId}
                      className="transition-colors hover:bg-[#FAFAFA]"
                    >
                      <td className="font-mono-tabular px-6 py-3.5 text-xs font-semibold text-[#09090B]">
                        #{item.stored.invoiceId}
                      </td>
                      <td className="px-6 py-3.5">
                        <span
                          className={`font-mono-tabular inline-flex rounded border px-2 py-0.5 text-xs font-medium ${statusBadgeClass(
                            status
                          )}`}
                        >
                          {status !== null ? statusLabel(status) : "Indexing"}
                        </span>
                      </td>
                      <td className="font-mono-tabular px-6 py-3.5 text-right text-xs font-medium text-[#09090B]">
                        {item.onChain
                          ? `$${formatUsdc(item.onChain.amount)}`
                          : "--"}
                      </td>
                      <td className="font-mono-tabular px-6 py-3.5 text-right text-xs font-medium text-[#059669]">
                        {item.accruedYield > BigInt(0)
                          ? `+$${formatUsdc(item.accruedYield, 4)}`
                          : "$0.00"}
                      </td>
                      <td className="font-mono-tabular px-6 py-3.5 text-xs text-[#52525B]">
                        {truncateAddress(item.stored.metadataHashHex, 8, 6)}
                      </td>
                      <td className="px-6 py-3.5 text-right">
                        <Link
                          href={payHref}
                          className="inline-flex items-center gap-1 rounded border border-[#E4E4E7] bg-white px-2.5 py-1 text-xs font-medium text-[#09090B] hover:bg-[#FAFAFA]"
                        >
                          Open Checkout
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
