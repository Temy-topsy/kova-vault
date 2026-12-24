# Agent & Contributor Instructions (`AGENTS.md`)

## Repository Map

* `contracts/yield-vault/`: Soroban Rust deterministic `4.50% APY` yield vault (`soroban-sdk = "30.0.0"`).
* `contracts/escrow/`: Soroban Rust invoice & escrow contract (`initialize`, `create_invoice`, `fund_escrow`, `submit_delivery`, `claim_auto_release`, `claim_auto_refund`, `approve_release`, `raise_dispute`, `resolve_dispute`, `get_invoice`, `get_config`).
* `packages/contracts-client/`: Generated TypeScript bindings for `escrow` and `yield-vault`.
* `scripts/deployments.json`: Deployed Stellar Testnet Contract IDs and admin public key.
* `apps/web/`: Next.js 16 (App Router) + React 19 + TypeScript + Tailwind CSS v4 frontend and API routes:
  * `src/app/dashboard/page.tsx`: Persistent wallet-gated ledger (`Issued by Me` / `Paid by Me`), `#key=` JSON backup/import, inline key recovery, and invoice creation modal.
  * `src/app/pay/[id]/page.tsx` + `src/components/PayInvoiceClient.tsx`: Checkout, encrypted delivery submission, timelock countdowns, Zero-Knowledge Inspector, live per-second yield ticker, and `@media print` PDF audit receipt.
  * `src/app/admin/page.tsx`: Read-only-by-default Arbiter panel for `resolve_dispute` and multisig governance disclosure.
  * `src/lib/crypto.ts`: Browser/Node Web Crypto `AES-256-GCM` encryption and `SHA-256` commitment hashing for invoices and delivery proofs.
  * `src/lib/stellar.ts`: Soroban RPC client, contract wrappers, USDC trustline helper, live yield math, and formatting utilities.
  * `src/lib/invoice-store.ts`: Ciphertext-only persistence (Upstash Redis REST API with `.data/invoices.json` fallback).
  * `src/app/api/invoices/route.ts`: `GET` / `POST` encrypted invoice blobs.
  * `src/app/api/invoices/[id]/route.ts`: `GET` encrypted invoice blob and `PATCH` to attach encrypted delivery blobs (`deliveryCiphertext`, `deliveryIv`, `deliveryHash`).
  * `src/app/api/sponsor/route.ts`: Gasless `FeeBumpTransaction` relayer with strict contract ID allowlist.
  * `src/app/api/faucet/route.ts`: Testnet `USDC` SAC minting endpoint.

## Quick Start & Verification Commands

```bash
# Start the local Next.js demo in one command (installs apps/web deps if missing)
npm run demo

# Run the full verification suite (Soroban Rust tests + crypto tests + Next.js build)
npm run test:all

# Individual verification commands:
cd contracts && cargo test
node apps/web/src/lib/crypto.test.mjs
npm --prefix apps/web run build
```

## Non-Negotiable Security Rules

1. **Secrets & Local Data:** Never commit `.env`, `.env.local`, `.env*.local`, `.data/`, or `RELAYER_SECRET_KEY`.
2. **Confidentiality:** Never send or store plaintext invoice details, client labels, delivery URLs, or handoff notes server-side. Only encrypted blobs belong in `/api/invoices`, `/api/invoices/[id]`, and `invoice-store.ts`.
3. **Arbiter Authorization:** Never wire `/admin` dispute resolution to `RELAYER_SECRET_KEY`; `resolve_dispute` must remain strictly gated by on-chain `Config.admin` wallet auth.
4. **Rust Contracts:** Zero `.unwrap()` or `.expect()` in production `contracts/*/src/` code. Use `Result<T, Error>`, checked arithmetic (`checked_add`, `checked_sub`, `checked_mul`, `checked_div`), `require_auth()`, and `extend_ttl` on every storage write.
5. **TypeScript:** Strict mode with zero `any` types in contract wrappers, `src/lib/`, or `src/app/api/`.
6. **Prose & Visual Design:** Follow `cursor_rules.md` (no em dashes or en dashes as punctuation substitutes) and `DESIGN_PRINCIPLES.md` (`Obsidian #0B0F0D`, `Forest #1F3D33`, `Vault Mint #A8E6C1`, `Dusty Plum #806172`, `Paper #F8FAF9`).
