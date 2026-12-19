"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Eye,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  Scale,
  ShieldCheck,
} from "lucide-react";
import { useWallet } from "@/components/WalletProvider";
import {
  ADMIN_PUBLIC_KEY,
  InvoiceStatus,
  bytesToHex,
  createEscrowClient,
  fetchOnChainInvoice,
  fetchPreviewWithdraw,
  formatUsdc,
  statusLabel,
  submitSponsoredTransaction,
  truncateAddress,
  type Invoice,
} from "@/lib/stellar";
import type { StoredEncryptedInvoice } from "@/lib/invoice-store";

interface ArbiterInvoiceItem {
  stored: StoredEncryptedInvoice;
  onChain: Invoice;
  accruedYield: bigint;
}

export default function AdminArbiterPage() {
  const { address, signXdr, refreshBalance, showToast } = useWallet();

  const [disputedItems, setDisputedItems] = useState<ArbiterInvoiceItem[]>([]);
  const [resolvedItems, setResolvedItems] = useState<ArbiterInvoiceItem[]>([]);
  const [showResolved, setShowResolved] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [resolvingKey, setResolvingKey] = useState<string | null>(null);

  const isAuthorizedArbiter = address === ADMIN_PUBLIC_KEY;

  const loadQueue = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await fetch("/api/invoices", { cache: "no-store" });
      if (!response.ok) {
        return;
      }
      const data = (await response.json()) as {
        invoices?: StoredEncryptedInvoice[];
      };
      const storedList = data.invoices ?? [];

      const hydrated = await Promise.all(
        storedList.map(async (stored): Promise<ArbiterInvoiceItem | null> => {
          if (!/^\d+$/.test(stored.invoiceId)) {
            return null;
          }

          const onChain = await fetchOnChainInvoice(BigInt(stored.invoiceId));
          if (!onChain) {
            return null;
          }

          let accruedYield = BigInt(0);
          if (
            onChain.status === InvoiceStatus.Disputed &&
            onChain.yield_shares > BigInt(0)
          ) {
            const withdrawable = await fetchPreviewWithdraw(
              onChain.yield_shares
            );
            if (withdrawable > onChain.amount) {
              accruedYield = withdrawable - onChain.amount;
            }
          }

          return {
            stored,
            onChain,
            accruedYield,
          };
        })
      );

      const disputed: ArbiterInvoiceItem[] = [];
      const resolved: ArbiterInvoiceItem[] = [];

      for (const item of hydrated) {
        if (!item) {
          continue;
        }
        if (item.onChain.status === InvoiceStatus.Disputed) {
          disputed.push(item);
        } else if (
          item.onChain.status === InvoiceStatus.Released ||
          item.onChain.status === InvoiceStatus.Refunded
        ) {
          resolved.push(item);
        }
      }

      setDisputedItems(disputed);
      setResolvedItems(resolved);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const handleResolveDispute = async (
    invoiceId: bigint,
    releaseToFreelancer: boolean
  ) => {
    if (!address || address !== ADMIN_PUBLIC_KEY) {
      showToast({
        type: "error",
        message: `Unauthorized: connect the on-chain arbiter wallet (${truncateAddress(
          ADMIN_PUBLIC_KEY,
          5,
          4
        )}) to sign dispute resolutions.`,
      });
      return;
    }

    const key = `${invoiceId.toString()}-${releaseToFreelancer ? "release" : "refund"}`;
    setResolvingKey(key);

    try {
      const escrowClient = createEscrowClient({ publicKey: address });
      const assembled = await escrowClient.resolve_dispute({
        admin: address,
        invoice_id: invoiceId,
        release_to_freelancer: releaseToFreelancer,
      });

      if (assembled.result.isErr()) {
        throw new Error(
          `Contract rejected resolve_dispute: ${assembled.result.unwrapErr().message}`
        );
      }

      const signedXdr = await signXdr(assembled.toXDR());
      const { txHash } = await submitSponsoredTransaction(signedXdr);

      const targetStatus = releaseToFreelancer
        ? InvoiceStatus.Released
        : InvoiceStatus.Refunded;

      for (let attempt = 0; attempt < 6; attempt += 1) {
        const latest = await fetchOnChainInvoice(invoiceId);
        if (latest && latest.status === targetStatus) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 1_200));
      }

      showToast({
        type: "success",
        message: releaseToFreelancer
          ? `Dispute resolved: invoice #${invoiceId.toString()} released to freelancer.`
          : `Dispute resolved: invoice #${invoiceId.toString()} refunded to client.`,
        txHash,
      });

      await Promise.all([loadQueue(), refreshBalance()]);
    } catch (error: unknown) {
      showToast({
        type: "error",
        message:
          error instanceof Error
            ? error.message
            : "Failed to resolve disputed escrow.",
      });
    } finally {
      setResolvingKey(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-[#E4E4E7] pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="font-mono-tabular text-xs uppercase tracking-wider text-[#52525B]">
            2-of-3 Escrow Arbitration
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#09090B]">
            Arbiter Dispute Panel
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void loadQueue()}
          disabled={isLoading}
          className="inline-flex items-center gap-1.5 self-start rounded-md border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-medium text-[#09090B] transition-colors hover:bg-[#FAFAFA] disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 text-[#52525B] ${
              isLoading ? "animate-spin" : ""
            }`}
          />
          Refresh Queue
        </button>
      </div>

      {/* Arbiter Authorization Status Banner */}
      <div
        className={`flex flex-col justify-between gap-3 rounded-lg border px-5 py-4 sm:flex-row sm:items-center ${
          isAuthorizedArbiter
            ? "border-[#A7F3D0] bg-[#ECFDF5]"
            : "border-[#E4E4E7] bg-white"
        }`}
      >
        <div className="flex items-center gap-2.5">
          {isAuthorizedArbiter ? (
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#059669]" />
          ) : (
            <Eye className="h-4 w-4 shrink-0 text-[#52525B]" />
          )}
          <p
            className={`text-xs font-medium ${
              isAuthorizedArbiter ? "text-[#065F46]" : "text-[#09090B]"
            }`}
          >
            {isAuthorizedArbiter
              ? "Arbiter Mode Active (Authorized)"
              : `Read-Only Mode (Only the on-chain arbiter ${truncateAddress(
                  ADMIN_PUBLIC_KEY,
                  5,
                  4
                )} can sign dispute resolutions)`}
          </p>
        </div>
        <span className="font-mono-tabular text-xs text-[#52525B]">
          Admin: {truncateAddress(ADMIN_PUBLIC_KEY, 6, 5)}
        </span>
      </div>

      {/* Privacy Model Notice */}
      <div className="flex items-start gap-3 rounded-lg border border-[#E4E4E7] bg-white px-5 py-4">
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#09090B]" />
        <p className="text-xs leading-relaxed text-[#52525B]">
          <strong className="font-semibold text-[#09090B]">
            Confidentiality Preserved:
          </strong>{" "}
          The arbiter inspects on-chain amounts, addresses, and SHA-256
          commitment hashes without access to encrypted invoice titles or
          descriptions unless a party shares the{" "}
          <code className="font-mono-tabular text-[#09090B]">#key=</code>{" "}
          fragment out-of-band.
        </p>
      </div>

      {/* Disputed Escrows Queue */}
      <section className="rounded-lg border border-[#E4E4E7] bg-white">
        <div className="flex items-center justify-between border-b border-[#E4E4E7] px-6 py-4">
          <div className="flex items-center gap-2">
            <Scale className="h-4 w-4 text-[#DC2626]" />
            <h2 className="text-sm font-semibold text-[#09090B]">
              Disputed Escrows Queue
            </h2>
          </div>
          <span className="font-mono-tabular text-xs text-[#DC2626]">
            {disputedItems.length}{" "}
            {disputedItems.length === 1 ? "dispute" : "disputes"}
          </span>
        </div>

        {isLoading && disputedItems.length === 0 ? (
          <div className="flex items-center justify-center gap-2 p-10 text-xs text-[#52525B]">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading disputed escrows from Stellar Testnet...
          </div>
        ) : disputedItems.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#52525B]">
            No disputed escrows on-chain right now.
          </div>
        ) : (
          <div className="divide-y divide-[#E4E4E7]">
            {disputedItems.map((item) => {
              const idStr = item.onChain.id.toString();
              const isReleasing = resolvingKey === `${idStr}-release`;
              const isRefunding = resolvingKey === `${idStr}-refund`;

              return (
                <div
                  key={idStr}
                  className="flex flex-col justify-between gap-5 p-6 lg:flex-row lg:items-center"
                >
                  <div className="grid flex-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    <div>
                      <p className="text-xs text-[#52525B]">Invoice</p>
                      <p className="font-mono-tabular mt-0.5 text-sm font-semibold text-[#09090B]">
                        #{idStr}
                      </p>
                      <Link
                        href={`/pay/${idStr}`}
                        className="mt-1 inline-block text-xs text-[#0284C7] hover:underline"
                      >
                        View Checkout Proof
                      </Link>
                    </div>

                    <div>
                      <p className="text-xs text-[#52525B]">Parties</p>
                      <p className="font-mono-tabular mt-0.5 text-xs text-[#09090B]">
                        Freelancer:{" "}
                        {truncateAddress(item.onChain.freelancer, 6, 5)}
                      </p>
                      <p className="font-mono-tabular mt-0.5 text-xs text-[#52525B]">
                        Client:{" "}
                        {item.onChain.client
                          ? truncateAddress(item.onChain.client, 6, 5)
                          : "Unfunded"}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-[#52525B]">
                        Principal &amp; Yield
                      </p>
                      <p className="font-mono-tabular mt-0.5 text-xs font-semibold text-[#09090B]">
                        ${formatUsdc(item.onChain.amount)} USDC
                      </p>
                      <p className="font-mono-tabular mt-0.5 text-xs text-[#059669]">
                        +${formatUsdc(item.accruedYield, 4)} yield
                      </p>
                      <p className="font-mono-tabular mt-1 text-[11px] text-[#52525B]">
                        Hash:{" "}
                        {truncateAddress(
                          bytesToHex(item.onChain.metadata_hash),
                          8,
                          6
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        void handleResolveDispute(item.onChain.id, true)
                      }
                      disabled={!isAuthorizedArbiter || resolvingKey !== null}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#059669] px-3.5 py-2 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {isReleasing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      )}
                      Release to Freelancer
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleResolveDispute(item.onChain.id, false)
                      }
                      disabled={!isAuthorizedArbiter || resolvingKey !== null}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[#FECACA] bg-white px-3.5 py-2 text-xs font-medium text-[#DC2626] transition-colors hover:bg-[#FEF2F2] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {isRefunding ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RotateCcw className="h-3.5 w-3.5" />
                      )}
                      Refund to Client
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Audit Log Toggle for Recently Released / Refunded Escrows */}
      <section className="rounded-lg border border-[#E4E4E7] bg-white">
        <div className="flex items-center justify-between px-6 py-4">
          <div>
            <h2 className="text-sm font-semibold text-[#09090B]">
              Settled Escrow Audit Log
            </h2>
            <p className="text-xs text-[#52525B]">
              Recently released or refunded invoices ({resolvedItems.length})
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowResolved((prev) => !prev)}
            className="rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-xs font-medium text-[#09090B] hover:bg-white"
          >
            {showResolved ? "Hide Audit Log" : "Show Audit Log"}
          </button>
        </div>

        {showResolved && (
          <div className="border-t border-[#E4E4E7]">
            {resolvedItems.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#52525B]">
                No released or refunded invoices found yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] font-medium text-[#52525B]">
                      <th className="px-6 py-3">Invoice</th>
                      <th className="px-6 py-3">Outcome</th>
                      <th className="px-6 py-3">Freelancer</th>
                      <th className="px-6 py-3">Client</th>
                      <th className="px-6 py-3 text-right">Principal</th>
                      <th className="px-6 py-3">Commitment Hash</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E4E7]">
                    {resolvedItems.map((item) => {
                      const isReleased =
                        item.onChain.status === InvoiceStatus.Released;
                      return (
                        <tr
                          key={item.onChain.id.toString()}
                          className="hover:bg-[#FAFAFA]"
                        >
                          <td className="font-mono-tabular px-6 py-3 font-semibold text-[#09090B]">
                            #{item.onChain.id.toString()}
                          </td>
                          <td className="px-6 py-3">
                            <span
                              className={`font-mono-tabular inline-flex rounded border px-2 py-0.5 font-medium ${
                                isReleased
                                  ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#059669]"
                                  : "border-[#E4E4E7] bg-[#FAFAFA] text-[#52525B]"
                              }`}
                            >
                              {statusLabel(item.onChain.status)}
                            </span>
                          </td>
                          <td className="font-mono-tabular px-6 py-3 text-[#52525B]">
                            {truncateAddress(item.onChain.freelancer, 6, 5)}
                          </td>
                          <td className="font-mono-tabular px-6 py-3 text-[#52525B]">
                            {item.onChain.client
                              ? truncateAddress(item.onChain.client, 6, 5)
                              : "--"}
                          </td>
                          <td className="font-mono-tabular px-6 py-3 text-right font-medium text-[#09090B]">
                            ${formatUsdc(item.onChain.amount)}
                          </td>
                          <td className="font-mono-tabular px-6 py-3 text-[#52525B]">
                            {truncateAddress(
                              bytesToHex(item.onChain.metadata_hash),
                              8,
                              6
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
