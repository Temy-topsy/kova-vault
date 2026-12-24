"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, RefreshCw } from "lucide-react";
import { useWallet } from "@/components/WalletProvider";
import {
  ADMIN_PUBLIC_KEY,
  InvoiceStatus,
  ZERO_HASH_HEX,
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
    const timer = window.setTimeout(() => {
      void loadQueue();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadQueue]);

  const handleResolveDispute = async (
    invoiceId: bigint,
    releaseToFreelancer: boolean
  ) => {
    if (!address || address !== ADMIN_PUBLIC_KEY) {
      showToast({
        type: "error",
        message: "Only the arbiter wallet can resolve.",
      });
      return;
    }

    const key = `${invoiceId.toString()}-${
      releaseToFreelancer ? "release" : "refund"
    }`;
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
          ? `Invoice #${invoiceId.toString()} released to freelancer.`
          : `Invoice #${invoiceId.toString()} refunded to client.`,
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
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-[28px] font-bold tracking-[-0.025em] text-[#0B0F0D] sm:text-[32px]">
            Arbiter
          </h1>
          <p className="mt-1 text-[15px] text-[#4B5E56]">
            Hashes and amounts only. Titles stay encrypted.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadQueue()}
            disabled={isLoading}
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-[#DCE5DF] bg-white px-3.5 text-xs font-medium text-[#0B0F0D] hover:bg-[#F1F5F3] disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`}
            />
            Refresh
          </button>
          <span
            className={`inline-flex h-9 items-center rounded-[10px] border px-3.5 text-xs font-medium ${
              isAuthorizedArbiter
                ? "border-[#BFE6CE] bg-[#E8F7EE] text-[#1F3D33]"
                : "border-[#DCE5DF] bg-white text-[#4B5E56]"
            }`}
          >
            {isAuthorizedArbiter ? "Admin authorized" : "Read-only"}
          </span>
        </div>
      </div>

      {/* Disputed Escrows Queue */}
      {isLoading && disputedItems.length === 0 ? (
        <div className="flex items-center justify-center gap-2.5 rounded-2xl border border-[#E3EAE6] bg-white p-14 text-sm text-[#4B5E56]">
          <Loader2 className="h-4 w-4 animate-spin text-[#1F3D33]" />
          Loading disputes...
        </div>
      ) : disputedItems.length === 0 ? (
        <div className="rounded-2xl border border-[#E3EAE6] bg-white p-14 text-center">
          <p className="font-display text-base font-bold text-[#0B0F0D]">
            No disputed escrows
          </p>
          <p className="mt-1.5 text-sm text-[#4B5E56]">
            Nothing on-chain needs a decision right now.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {disputedItems.map((item) => {
            const idStr = item.onChain.id.toString();
            const isReleasing = resolvingKey === `${idStr}-release`;
            const isRefunding = resolvingKey === `${idStr}-refund`;

            return (
              <div
                key={idStr}
                className="flex flex-col justify-between gap-5 rounded-2xl border border-[#E3EAE6] bg-white p-6 lg:flex-row lg:items-center"
              >
                <div className="grid flex-1 gap-4 text-sm sm:grid-cols-3">
                  <div>
                    <Link
                      href={`/pay/${idStr}`}
                      className="font-mono-tabular font-semibold text-[#0B0F0D] hover:underline"
                    >
                      Invoice #{idStr}
                    </Link>
                    <p className="font-mono-tabular mt-0.5 text-xs text-[#6B7E76]">
                      Hash {truncateAddress(bytesToHex(item.onChain.metadata_hash), 5, 4)}
                    </p>
                    {bytesToHex(item.onChain.delivery_hash) !== ZERO_HASH_HEX && (
                      <p className="font-mono-tabular mt-0.5 text-xs text-[#0369A1]">
                        Delivery {truncateAddress(bytesToHex(item.onChain.delivery_hash), 5, 4)}
                      </p>
                    )}
                  </div>

                  <div>
                    <p className="text-xs text-[#4B5E56]">Parties</p>
                    <p className="font-mono-tabular mt-0.5 text-xs text-[#0B0F0D]">
                      {truncateAddress(item.onChain.freelancer, 4, 4)} →{" "}
                      {item.onChain.client
                        ? truncateAddress(item.onChain.client, 4, 4)
                        : "Unfunded"}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs text-[#4B5E56]">Principal + yield</p>
                    <p className="font-mono-tabular mt-0.5 text-sm font-semibold text-[#0B0F0D]">
                      ${formatUsdc(item.onChain.amount)}{" "}
                      <span className="text-xs font-medium text-[#1F3D33]">
                        +${formatUsdc(item.accruedYield, 2)}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      void handleResolveDispute(item.onChain.id, true)
                    }
                    disabled={!isAuthorizedArbiter || resolvingKey !== null}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-[10px] bg-[#A8E6C1] px-4 text-xs font-semibold text-[#0B0F0D] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {isReleasing && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    Release to freelancer
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleResolveDispute(item.onChain.id, false)
                    }
                    disabled={!isAuthorizedArbiter || resolvingKey !== null}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-[10px] border border-[#DFC4D2] bg-white px-4 text-xs font-medium text-[#806172] transition-colors hover:bg-[#F9EFF4] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {isRefunding && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    Refund client
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {!isAuthorizedArbiter && (
        <p className="text-xs text-[#6B7E76]">
          Only the on-chain arbiter ({truncateAddress(ADMIN_PUBLIC_KEY, 5, 4)})
          can sign resolutions.
        </p>
      )}

      {/* Multisig Governance & Zero-Knowledge Architecture Callout */}
      <section className="rounded-2xl border border-[#E3EAE6] bg-white p-6">
        <h2 className="font-display text-base font-bold text-[#0B0F0D]">
          Governance &amp; Security Architecture
        </h2>
        <div className="mt-4 grid grid-cols-1 gap-4 text-xs leading-[1.6] text-[#4B5E56] sm:grid-cols-3">
          <div className="rounded-xl border border-[#E3EAE6] bg-[#F8FAF9] p-4">
            <p className="font-semibold text-[#0B0F0D]">Testnet Verification</p>
            <p className="mt-1">
              Uses a single arbiter key (
              <span className="font-mono-tabular">
                {truncateAddress(ADMIN_PUBLIC_KEY, 5, 4)}
              </span>
              ) for rapid hackathon testing.
            </p>
          </div>
          <div className="rounded-xl border border-[#E3EAE6] bg-[#F8FAF9] p-4">
            <p className="font-semibold text-[#0B0F0D]">Mainnet Multisig Path</p>
            <p className="mt-1">
              In production, <span className="font-mono-tabular">Config.admin</span> is
              configured as a Stellar native m-of-n multisig account (via protocol{" "}
              <span className="font-mono-tabular">SetOptions</span> thresholds) so
              no single party can unilaterally release or refund disputed funds.
            </p>
          </div>
          <div className="rounded-xl border border-[#E3EAE6] bg-[#F8FAF9] p-4">
            <p className="font-semibold text-[#0B0F0D]">Zero-Knowledge Isolation</p>
            <p className="mt-1">
              Even the arbiter cannot read invoice titles or delivery notes unless
              a party explicitly shares the{" "}
              <span className="font-mono-tabular">#key=</span> out-of-band during a
              dispute.
            </p>
          </div>
        </div>
      </section>

      {/* Collapsible Settled Audit Log */}
      <section className="overflow-hidden rounded-2xl border border-[#E3EAE6] bg-white">
        <div className="flex items-center justify-between px-6 py-4">
          <div>
            <h2 className="font-display text-base font-bold text-[#0B0F0D]">
              Settled audit log
            </h2>
            <p className="text-xs text-[#4B5E56]">
              {resolvedItems.length} released or refunded
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowResolved((prev) => !prev)}
            className="rounded-[10px] border border-[#DCE5DF] bg-white px-3.5 py-1.5 text-xs font-medium text-[#0B0F0D] hover:bg-[#F1F5F3]"
          >
            {showResolved ? "Hide" : "Show"}
          </button>
        </div>

        {showResolved && (
          <div className="border-t border-[#E3EAE6]">
            {resolvedItems.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#4B5E56]">
                No settled escrows yet.
              </div>
            ) : (
              <>
                <div className="hidden sm:block">
                  <table className="font-mono-tabular w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E3EAE6] font-sans font-medium text-[#4B5E56]">
                        <th className="px-6 py-3">Invoice</th>
                        <th className="px-6 py-3">Outcome</th>
                        <th className="px-6 py-3">Freelancer</th>
                        <th className="px-6 py-3">Client</th>
                        <th className="px-6 py-3 text-right">Principal</th>
                        <th className="px-6 py-3 text-right">Hash</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E3EAE6]">
                      {resolvedItems.map((item) => {
                        const isReleased =
                          item.onChain.status === InvoiceStatus.Released;
                        return (
                          <tr
                            key={item.onChain.id.toString()}
                            className="hover:bg-[#F8FAF9]"
                          >
                            <td className="px-6 py-3.5 font-semibold text-[#0B0F0D]">
                              #{item.onChain.id.toString()}
                            </td>
                            <td className="px-6 py-3.5 font-sans">
                              <span
                                className={`inline-block rounded-lg border px-2 py-0.5 font-medium ${
                                  isReleased
                                    ? "border-[#1F3D33] bg-[#1F3D33] text-[#F8FAF9]"
                                    : "border-[#DCE5DF] bg-[#F1F5F3] text-[#4B5E56]"
                                }`}
                              >
                                {statusLabel(item.onChain.status)}
                              </span>
                            </td>
                            <td className="px-6 py-3.5 text-[#4B5E56]">
                              {truncateAddress(item.onChain.freelancer, 4, 4)}
                            </td>
                            <td className="px-6 py-3.5 text-[#4B5E56]">
                              {item.onChain.client
                                ? truncateAddress(item.onChain.client, 4, 4)
                                : "--"}
                            </td>
                            <td className="px-6 py-3.5 text-right font-semibold text-[#0B0F0D]">
                              ${formatUsdc(item.onChain.amount)}
                            </td>
                            <td className="px-6 py-3.5 text-right text-[#6B7E76]">
                              {truncateAddress(
                                bytesToHex(item.onChain.metadata_hash),
                                4,
                                4
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="divide-y divide-[#E3EAE6] sm:hidden">
                  {resolvedItems.map((item) => {
                    const isReleased =
                      item.onChain.status === InvoiceStatus.Released;
                    return (
                      <div
                        key={item.onChain.id.toString()}
                        className="flex items-center justify-between px-5 py-3.5 text-xs"
                      >
                        <div>
                          <p className="font-mono-tabular font-semibold text-[#0B0F0D]">
                            #{item.onChain.id.toString()} · $
                            {formatUsdc(item.onChain.amount)}
                          </p>
                          <p className="font-mono-tabular mt-0.5 text-[#6B7E76]">
                            {truncateAddress(item.onChain.freelancer, 4, 4)} →{" "}
                            {item.onChain.client
                              ? truncateAddress(item.onChain.client, 4, 4)
                              : "--"}
                          </p>
                        </div>
                        <span
                          className={`rounded-lg border px-2 py-0.5 font-medium ${
                            isReleased
                              ? "border-[#1F3D33] bg-[#1F3D33] text-[#F8FAF9]"
                              : "border-[#DCE5DF] bg-[#F1F5F3] text-[#4B5E56]"
                          }`}
                        >
                          {statusLabel(item.onChain.status)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
