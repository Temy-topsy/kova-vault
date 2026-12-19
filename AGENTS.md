# Agent & Contributor Instructions (`AGENTS.md`)

## Repository Map

* `contracts/yield-vault/`: Soroban Rust deterministic `4.50% APY` yield vault (`soroban-sdk = "30.0.0"`).
* `contracts/escrow/`: Soroban Rust invoice & escrow contract (`initialize`, `create_invoice`, `fund_escrow`, `approve_release`, `raise_dispute`, `resolve_dispute`, `get_invoice`).
* `packages/contracts-client/`: Generated TypeScript bindings for `escrow` and `yield-vault`.
* `scripts/deployments.json`: Deployed Stellar Testnet Contract IDs and admin public key.
* `apps/web/`: Next.js 16 (App Router) + React 19 + TypeScript + Tailwind CSS v4 frontend and API routes:
  * `src/lib/crypto.ts`: Browser/Node Web Crypto `AES-256-GCM` encryption and `SHA-256` commitment hashing.
  * `src/lib/stellar.ts`: Soroban RPC client, contract wrappers, USDC trustline helper, and formatting utilities.
  * `src/lib/invoice-store.ts`: Ciphertext-only persistence (Upstash Redis REST API with `.data/invoices.json` fallback).
  * `src/app/api/invoices/`: `GET` / `POST` encrypted invoice blobs.
  * `src/app/api/sponsor/route.ts`: Gasless `FeeBumpTransaction` relayer with strict contract ID allowlist.
  * `src/app/api/faucet/route.ts`: Testnet `USDC` SAC minting endpoint.

## Verification Commands

```bash
# 1. Soroban smart contract unit & integration tests
cd contracts && cargo test

# 2. Client-side encryption & commitment hash tests
node apps/web/src/lib/crypto.test.mjs

# 3. Strict TypeScript check and Next.js production build
npm run build
```

## Non-Negotiable Rules

1. **Secrets:** Never commit `.env`, `.env.local`, `.env*.local`, or `RELAYER_SECRET_KEY`.
2. **Confidentiality:** Never send or store plaintext invoice titles, descriptions, or client labels on the server. Only encrypted blobs (`ciphertext`, `iv`, `salt`, `metadataHashHex`) belong in `/api/invoices` and `invoice-store.ts`.
3. **Rust Contracts:** Zero `.unwrap()` or `.expect()` in production `contracts/*/src/` code. Use `Result<T, Error>`, checked arithmetic (`checked_add`, `checked_sub`, `checked_mul`, `checked_div`), `require_auth()`, and `extend_ttl` on every storage write.
4. **TypeScript:** Strict mode with zero `any` types in contract wrappers, `src/lib/`, or `src/app/api/`.
5. **Prose Style:** Follow `cursor_rules.md` (do not use em dashes or en dashes as punctuation substitutes).
6. **Visual Design:** Strictly follow `DESIGN_PRINCIPLES.md` (Obsidian `#0B0F0D`, Forest `#1F3D33`, Vault Mint `#A8E6C1`, Dusty Plum `#806172`, Paper `#F8FAF9`; `Satoshi` headings + `Inter` UI + `tabular-nums` monospace; extracted logo assets in `apps/web/public/brand/`).
