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

export type DisplayCurrency = "USD" | "EUR" | "GBP" | "NGN";

export const DISPLAY_CURRENCIES: readonly DisplayCurrency[] = [
  "USD",
  "EUR",
  "GBP",
  "NGN",
];

type FxRates = Record<DisplayCurrency, number>;

const FALLBACK_RATES: FxRates = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  NGN: 1_550,
};

const CURRENCY_SYMBOLS: Record<DisplayCurrency, string> = {
  USD: "$",
  EUR: "€",
  GBP: "£",
  NGN: "₦",
};

const STORAGE_KEY = "kovavault_display_currency";
const FX_ENDPOINT = "https://open.er-api.com/v6/latest/USD";

interface CurrencyContextValue {
  currency: DisplayCurrency;
  rates: FxRates;
  setCurrency: (next: DisplayCurrency) => void;
  formatEquivalent: (usdcAmount: number, fractionDigits?: number) => string;
}

const CurrencyContext = createContext<CurrencyContextValue | null>(null);

const emptySubscribe = () => () => {};

function useIsHydrated(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}

function isDisplayCurrency(value: unknown): value is DisplayCurrency {
  return (
    value === "USD" || value === "EUR" || value === "GBP" || value === "NGN"
  );
}

export function stroopsToUsdcNumber(stroops: bigint): number {
  return Number(stroops) / 10_000_000;
}

export function CurrencyProvider({ children }: { children: ReactNode }) {
  const isHydrated = useIsHydrated();
  const [currency, setCurrencyState] = useState<DisplayCurrency>("USD");
  const [rates, setRates] = useState<FxRates>(FALLBACK_RATES);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const saved = window.localStorage.getItem(STORAGE_KEY);
        if (isDisplayCurrency(saved)) {
          setCurrencyState(saved);
        }
      } catch {
        // Ignore storage read errors.
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function loadRates() {
      try {
        const res = await fetch(FX_ENDPOINT, {
          signal: controller.signal,
          cache: "force-cache",
        });
        if (!res.ok) {
          return;
        }
        const data = (await res.json()) as {
          rates?: Record<string, unknown>;
        };
        if (!active || !data.rates) {
          return;
        }

        const eur = data.rates.EUR;
        const gbp = data.rates.GBP;
        const ngn = data.rates.NGN;

        setRates({
          USD: 1,
          EUR: typeof eur === "number" && eur > 0 ? eur : FALLBACK_RATES.EUR,
          GBP: typeof gbp === "number" && gbp > 0 ? gbp : FALLBACK_RATES.GBP,
          NGN: typeof ngn === "number" && ngn > 0 ? ngn : FALLBACK_RATES.NGN,
        });
      } catch {
        // Keep safe static fallback rates when offline or blocked.
      }
    }

    void loadRates();
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  const setCurrency = useCallback((next: DisplayCurrency) => {
    setCurrencyState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage write errors.
    }
  }, []);

  const formatEquivalent = useCallback(
    (usdcAmount: number, fractionDigits?: number): string => {
      const safeAmount = Number.isFinite(usdcAmount) ? usdcAmount : 0;
      const converted = safeAmount * rates[currency];
      const symbol = CURRENCY_SYMBOLS[currency];

      const defaultDecimals =
        currency === "NGN"
          ? Math.abs(converted) >= 100
            ? 0
            : 2
          : 2;
      const decimals = fractionDigits ?? defaultDecimals;

      const formatted = converted.toLocaleString("en-US", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      });

      return `${symbol}${formatted}`;
    },
    [currency, rates]
  );

  return (
    <CurrencyContext.Provider
      value={{
        currency: isHydrated ? currency : "USD",
        rates,
        setCurrency,
        formatEquivalent,
      }}
    >
      {children}
    </CurrencyContext.Provider>
  );
}

export function useCurrency(): CurrencyContextValue {
  const ctx = useContext(CurrencyContext);
  if (!ctx) {
    throw new Error("useCurrency must be used inside <CurrencyProvider>.");
  }
  return ctx;
}
