"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import {
  isConnected as isFreighterConnected,
  requestAccess as requestFreighterAccess,
  signTransaction as signFreighterTransaction,
} from "@stellar/freighter-api";
import {
  STELLAR_NETWORK_PASSPHRASE,
  ensureUsdcTrustline,
  fetchUsdcBalance,
} from "@/lib/stellar";

export type WalletType = "freighter" | "local" | null;

export interface ToastMessage {
  type: "success" | "error";
  message: string;
  txHash?: string;
}

interface WalletContextValue {
  address: string | null;
  walletType: WalletType;
  usdcBalance: bigint | null;
  isConnecting: boolean;
  isMintingFaucet: boolean;
  toast: ToastMessage | null;
  connectFreighter: () => Promise<void>;
  createLocalKeypair: () => Promise<void>;
  disconnect: () => void;
  signXdr: (transactionXdr: string) => Promise<string>;
  refreshBalance: () => Promise<void>;
  requestFaucet: () => Promise<void>;
  showToast: (toast: ToastMessage) => void;
  dismissToast: () => void;
}

const LOCAL_SECRET_STORAGE_KEY = "kovavault_local_testnet_secret";
const WALLET_MODE_STORAGE_KEY = "kovavault_wallet_mode";

const WalletContext = createContext<WalletContextValue | null>(null);

const emptySubscribe = () => () => {};

function useIsHydrated(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const isHydrated = useIsHydrated();
  const [address, setAddress] = useState<string | null>(null);
  const [walletType, setWalletType] = useState<WalletType>(null);
  const [localSecret, setLocalSecret] = useState<string | null>(null);
  const [usdcBalance, setUsdcBalance] = useState<bigint | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isMintingFaucet, setIsMintingFaucet] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const showToast = useCallback((next: ToastMessage) => {
    setToast(next);
  }, []);

  const dismissToast = useCallback(() => {
    setToast(null);
  }, []);

  // Auto-dismiss toasts after a short delay so they don't linger on screen.
  useEffect(() => {
    if (!toast) {
      return;
    }
    const durationMs =
      toast.type === "error" || toast.txHash ? 6_500 : 4_000;
    const timer = window.setTimeout(() => {
      setToast(null);
    }, durationMs);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const refreshBalanceFor = useCallback(async (targetAddress: string) => {
    try {
      const balance = await fetchUsdcBalance(targetAddress);
      setUsdcBalance(balance);
    } catch {
      setUsdcBalance(BigInt(0));
    }
  }, []);

  const refreshBalance = useCallback(async () => {
    if (!address) {
      return;
    }
    await refreshBalanceFor(address);
  }, [address, refreshBalanceFor]);

  // Restore saved local Testnet keypair on mount so judges keep their session across reloads.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const savedMode = window.localStorage.getItem(WALLET_MODE_STORAGE_KEY);
        const savedSecret = window.localStorage.getItem(LOCAL_SECRET_STORAGE_KEY);
        if (savedMode === "local" && savedSecret) {
          const kp = Keypair.fromSecret(savedSecret);
          const pk = kp.publicKey();
          setLocalSecret(savedSecret);
          setAddress(pk);
          setWalletType("local");
          void refreshBalanceFor(pk);
        }
      } catch {
        // Ignore invalid localStorage state.
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [refreshBalanceFor]);

  const connectFreighter = useCallback(async () => {
    setIsConnecting(true);
    try {
      const connected = await isFreighterConnected();
      if (!connected.isConnected) {
        showToast({
          type: "error",
          message:
            "Freighter extension not detected. Use '1-Click Local Key' to test immediately without an extension.",
        });
        return;
      }

      const access = await requestFreighterAccess();
      if (access.error || !access.address) {
        showToast({
          type: "error",
          message:
            typeof access.error === "string"
              ? access.error
              : "Freighter access was declined.",
        });
        return;
      }

      setAddress(access.address);
      setWalletType("freighter");
      setLocalSecret(null);
      window.localStorage.setItem(WALLET_MODE_STORAGE_KEY, "freighter");
      await refreshBalanceFor(access.address);
      showToast({
        type: "success",
        message: "Connected Freighter wallet on Stellar Testnet.",
      });
    } catch (error: unknown) {
      showToast({
        type: "error",
        message:
          error instanceof Error
            ? error.message
            : "Failed to connect Stellar wallet.",
      });
    } finally {
      setIsConnecting(false);
    }
  }, [refreshBalanceFor, showToast]);

  const createLocalKeypair = useCallback(async () => {
    setIsConnecting(true);
    try {
      const kp = Keypair.random();
      const pk = kp.publicKey();
      const secret = kp.secret();

      // Activate account on Stellar Testnet via Friendbot so Soroban transactions have a valid sequence number.
      const friendbotRes = await fetch(
        `https://friendbot.stellar.org?addr=${encodeURIComponent(pk)}`
      );
      if (!friendbotRes.ok) {
        throw new Error(
          "Stellar Testnet Friendbot could not activate the new local keypair. Please retry."
        );
      }

      // Establish Testnet USDC trustline immediately so minting and escrow payouts succeed.
      await ensureUsdcTrustline(pk, async (xdr) => {
        const tx = TransactionBuilder.fromXDR(xdr, STELLAR_NETWORK_PASSPHRASE);
        tx.sign(kp);
        return tx.toXDR();
      });

      window.localStorage.setItem(LOCAL_SECRET_STORAGE_KEY, secret);
      window.localStorage.setItem(WALLET_MODE_STORAGE_KEY, "local");
      setLocalSecret(secret);
      setAddress(pk);
      setWalletType("local");
      await refreshBalanceFor(pk);
      showToast({
        type: "success",
        message:
          "Local Testnet keypair created and activated. Click 'Get 1,000 Test USDC' to fund.",
      });
    } catch (error: unknown) {
      showToast({
        type: "error",
        message:
          error instanceof Error
            ? error.message
            : "Failed to create local Testnet keypair.",
      });
    } finally {
      setIsConnecting(false);
    }
  }, [refreshBalanceFor, showToast]);

  const disconnect = useCallback(() => {
    setAddress(null);
    setWalletType(null);
    setLocalSecret(null);
    setUsdcBalance(null);
    window.localStorage.removeItem(WALLET_MODE_STORAGE_KEY);
    window.localStorage.removeItem(LOCAL_SECRET_STORAGE_KEY);
  }, []);

  const signXdr = useCallback(
    async (transactionXdr: string): Promise<string> => {
      if (!address || !walletType) {
        throw new Error("Connect Stellar Wallet or create a local Testnet keypair first.");
      }

      if (walletType === "local") {
        if (!localSecret) {
          throw new Error("Local Testnet keypair secret is unavailable.");
        }
        const kp = Keypair.fromSecret(localSecret);
        const tx = TransactionBuilder.fromXDR(
          transactionXdr,
          STELLAR_NETWORK_PASSPHRASE
        );
        tx.sign(kp);
        return tx.toXDR();
      }

      const signed = await signFreighterTransaction(transactionXdr, {
        networkPassphrase: STELLAR_NETWORK_PASSPHRASE,
        address,
      });

      if (signed.error || !signed.signedTxXdr) {
        throw new Error(
          typeof signed.error === "string"
            ? signed.error
            : "Transaction signing was rejected in Freighter."
        );
      }

      return signed.signedTxXdr;
    },
    [address, localSecret, walletType]
  );

  const requestFaucet = useCallback(async () => {
    if (!address) {
      showToast({
        type: "error",
        message: "Connect a wallet or create a local Testnet keypair first.",
      });
      return;
    }

    setIsMintingFaucet(true);
    try {
      // Classic G... accounts require a USDC trustline before the SAC can mint to them.
      await ensureUsdcTrustline(address, signXdr);

      const response = await fetch("/api/faucet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ destination: address }),
      });

      const data = (await response.json()) as {
        txHash?: string;
        amount?: string;
        error?: string;
      };

      if (!response.ok || !data.txHash) {
        throw new Error(data.error ?? "Failed to mint Testnet USDC.");
      }

      await refreshBalanceFor(address);
      showToast({
        type: "success",
        message: `Minted ${data.amount ?? "1,000"} Testnet USDC to your wallet.`,
        txHash: data.txHash,
      });
    } catch (error: unknown) {
      showToast({
        type: "error",
        message:
          error instanceof Error ? error.message : "Testnet USDC faucet failed.",
      });
    } finally {
      setIsMintingFaucet(false);
    }
  }, [address, refreshBalanceFor, showToast, signXdr]);

  return (
    <WalletContext.Provider
      value={{
        address: isHydrated ? address : null,
        walletType: isHydrated ? walletType : null,
        usdcBalance: isHydrated ? usdcBalance : null,
        isConnecting,
        isMintingFaucet,
        toast,
        connectFreighter,
        createLocalKeypair,
        disconnect,
        signXdr,
        refreshBalance,
        requestFaucet,
        showToast,
        dismissToast,
      }}
    >
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet(): WalletContextValue {
  const ctx = useContext(WalletContext);
  if (!ctx) {
    throw new Error("useWallet must be used inside <WalletProvider>.");
  }
  return ctx;
}
