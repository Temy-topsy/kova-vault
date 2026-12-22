# KovaVault: Complete AI & Engineering Handoff (`README2.md`)

This document is the full technical snapshot of the **KovaVault** repository as of **Pass 1 (Symmetric Anti-Griefing Timelocks)**. It is written so any engineer or AI coding assistant can immediately understand the codebase, what is deployed, what is pending redeployment, and every non-negotiable constraint without re-scanning from scratch.

---

## 1. What KovaVault Is

KovaVault is a **confidential, yield-bearing dollar invoice and gasless escrow platform** built on **Stellar Testnet (Protocol 30 "Bell")** for *Stellar Hacks: Full Orbit* (Dec 14 to Dec 29, 2026).

Core capabilities:
1. **Client-side Confidentiality:** Invoice titles, scopes, client labels, and proof-of-delivery links/notes are encrypted in the browser with `AES-256-GCM` (`Web Crypto API`). Only ciphertext, IV, salt, and SHA-256 commitment hashes reach the server or blockchain. The decryption key lives strictly in the URL fragment (`/pay/[id]#key=...`), which browsers never transmit to servers.
2. **Gasless Escrow (0 XLM User Gas):** Users sign Soroban transactions via **Freighter / Varial** or a **1-Click Local Testnet Keypair** (Friendbot-activated). The backend wraps transactions in a `FeeBumpTransaction` via `/api/sponsor` (restricted by a strict contract ID allowlist).
3. **Yield-Bearing Vault (4.50% APY):** Funded USDC principal is routed immediately into a deterministic Soroban yield vault (`450 bps` APY) backed by a seeded Testnet reserve. Accrued yield splits on release (1% platform fee on principal + 20% of yield to treasury; remainder to freelancer).
4. **Symmetric Anti-Griefing Timelocks (Pass 1):**
   * **Protects Freelancer:** After `submit_delivery`, a client review window starts. If the client ghosts without approving or disputing, the freelancer calls `claim_auto_release` once the window expires.
   * **Protects Client:** After `fund_escrow`, a delivery deadline starts. If the freelancer ghosts without calling `submit_delivery`, the client calls `claim_auto_refund` for a 100% principal + yield refund with zero platform fee.
   * **Dispute Freeze:** Either party can call `raise_dispute` while `Funded` or `Delivered`, freezing funds and blocking auto-release/auto-refund until the on-chain arbiter resolves via `resolve_dispute`.
5. **Zero-Knowledge Arbiter Panel (`/admin`):** Displays only invoice IDs, addresses, amounts, accrued yield, metadata hash, and delivery hash. The arbiter never sees plaintext titles or delivery URLs unless shared out-of-band.

---

## 2. Current State (Read This First)

| Layer | Status | Notes |
| :--- | :--- | :--- |
| **Landing Page (`/`)** | Final / Deployed | Obsidian hero + corner arc + Paper bento cards + soft mint 4-step band + black CTA/footer. **Do not modify.** |
| **App UI (`/dashboard`, `/pay/[id]`, `/admin`)** | Complete & Built | Redesigned Two-Tone Split Workspace (`Obsidian #0B0F0D` left sidebar + `Paper #F8FAF9` workspace). Inter tabular numerals (no slashed zero). Pass 1 UI added. |
| **Crypto Layer (`crypto.ts`)** | Complete & Passing | `node apps/web/src/lib/crypto.test.mjs` exits `0` (includes encrypted invoice + encrypted delivery tests). |
| **Next.js API & Store** | Complete & Built | `GET/POST /api/invoices`, `GET/PATCH /api/invoices/[id]`, `POST /api/faucet`, `POST /api/sponsor`. Upstash Redis REST API with `.data/invoices.json` fallback. |
| **TypeScript Bindings (`packages/contracts-client/escrow`)** | Updated to Pass 1 | `Spec` XDR entries regenerated and verified with `@stellar/stellar-sdk` 17.5. |
| **Soroban Rust Contracts (`contracts/escrow`)** | Upgraded to Pass 1 (NOT YET REDEPLOYED) | Local Windows machine has **no Rust / `cargo` / `stellar` CLI / WSL**. `cargo test` and Testnet redeployment MUST be run in GitHub Codespaces (or CI). |

> **Critical Warning:** Because the new Pass 1 `escrow` contract has **not yet been redeployed** to Stellar Testnet, the live `NEXT_PUBLIC_ESCROW_CONTRACT_ID` in `scripts/deployments.json`, `.env.example`, and `apps/web/.env.local` still points to the **v0** contract (`CCKXPGUDG4TWOP5MCMK3WIUMBJ3MHLQZMH5ITSK4Z5SQUJTGMW4ASGPL`), which expects the old 4-arg `create_invoice` signature. Once the new Pass 1 WASM is deployed and initialized on Testnet, update `scripts/deployments.json`, `.env.example`, `apps/web/.env.local`, and Vercel env vars with the new `escrowContractId`.

---

## 3. Repository Map

```text
kovavault/
|-- contracts/
|   |-- Cargo.toml                  # Workspace (soroban-sdk = "30.0.0", release profile opt-level="z")
|   |-- yield-vault/
|   |   |-- src/lib.rs              # Deterministic 4.50% APY vault (initialize, deposit, withdraw, accrued_yield, preview_withdraw, fund_reserve)
|   |   `-- tests/vault_test.rs     # Unit tests for vault math & timestamps
|   `-- escrow/
|       |-- src/
|       |   |-- types.rs            # InvoiceStatus, Invoice, Config
|       |   |-- errors.rs           # EscrowError (1..10)
|       |   |-- storage.rs          # DataKey, instance/persistent helpers with extend_ttl
|       |   |-- events.rs           # #[contractevent] structs & emitters
|       |   `-- lib.rs              # Main escrow contract + payout/refund helpers
|       `-- tests/escrow_test.rs    # Full integration test suite (happy path, timelocks, disputes, security)
|
|-- packages/contracts-client/
|   |-- escrow/src/                 # Generated/updated TS client, types, and Spec XDR for escrow
|   `-- yield-vault/src/            # Generated TS client & types for yield-vault
|
|-- scripts/
|   `-- deployments.json            # Deployed Stellar Testnet Contract IDs and adminPublicKey
|
|-- apps/web/                       # Next.js 16.5.3 (App Router, Turbopack, Cache Components) + React 19 + Tailwind v4
|   |-- public/
|   |   |-- brand/                  # kovavault-mark.svg, kovavault-logo.png, brand-sheet.jpg
|   |   `-- fonts/                  # Self-hosted Satoshi (500, 700) & Inter (400-700) woff2 files
|   `-- src/
|       |-- app/
|       |   |-- globals.css         # Brand tokens, @font-face, .font-display, .font-mono-tabular (Inter tnum, zero=0)
|       |   |-- layout.tsx          # Root layout wrapping WalletProvider & AppShell
|       |   |-- page.tsx            # FINAL landing page (do not alter)
|       |   |-- dashboard/page.tsx  # Wallet gate, KPI strip, Create Invoice modal, filterable ledger
|       |   |-- pay/[id]/page.tsx   # Server shell rendering PayInvoiceClient
|       |   |-- admin/page.tsx      # Arbiter queue (read-only unless admin wallet connected)
|       |   `-- api/
|       |       |-- invoices/route.ts       # GET (list), POST (save encrypted invoice blob)
|       |       |-- invoices/[id]/route.ts  # GET (read blob), PATCH (attach encrypted delivery blob)
|       |       |-- faucet/route.ts         # POST (mints 1,000 Testnet USDC via RELAYER_SECRET_KEY)
|       |       `-- sponsor/route.ts        # POST (FeeBumpTransaction relayer with allowlist)
|       |-- components/
|       |   |-- WalletProvider.tsx  # Freighter/Varial + 1-Click Local Keypair + USDC balance + toasts
|       |   |-- AppShell.tsx        # Routes / raw, /dashboard & /admin with sidebar, /pay/[id] focused checkout
|       |   |-- Navbar.tsx          # AppChrome: Obsidian sidebar, mobile top bar + drawer, Paper utility bar
|       |   `-- PayInvoiceClient.tsx # Checkout, commitment verify, decrypt, delivery form, timelock countdowns, actions
|       `-- lib/
|           |-- crypto.ts           # AES-256-GCM invoice & delivery encryption + SHA-256 commitment hashing
|           |-- crypto.test.mjs     # Standalone Node test runner (zero external deps)
|           |-- stellar.ts          # Soroban RPC client, contract wrappers, trustline/Friendbot helper, formatters
|           `-- invoice-store.ts    # Ciphertext-only persistence (Upstash Redis REST API or .data/invoices.json)
|
|-- .github/workflows/ci.yml        # CI: cargo test + crypto.test.mjs + npm run build
|-- AGENTS.md                       # Non-negotiable engineering rules
|-- DESIGN_PRINCIPLES.md            # Brand palette & typography guidelines
|-- cursor_rules.md                 # Prose rules (no em/en dashes as punctuation)
|-- PRD.md                          # Original product spec
|-- notes.md                        # Verified Protocol 30 SDK/CLI versions
`-- README.md                       # Public hackathon README
```

---

## 4. Exact Software Versions

* **Protocol:** Stellar Protocol 30 "Bell" (Testnet)
* **Soroban Rust SDK:** `soroban-sdk = "30.0.0"`
* **Stellar CLI:** `30.0.1` (Rust `1.93.0+`)
* **JavaScript SDK:** `@stellar/stellar-sdk` `17.5.0` (Node `22.12+`; note `xdr` objects use plain JSON/camelCase `fromJson`, and `tsconfig.json` aliases `@stellar/stellar-sdk` to `./node_modules/@stellar/stellar-sdk/lib/esm/index` without `.d.ts` for Turbopack)
* **Frontend:** Next.js `16.5.3` (Turbopack, `cacheComponents: true`, `partialPrefetching: true` -> wrap components calling `usePathname()` or `useSearchParams()` in `<Suspense>`), React `19`, Tailwind CSS `v4`

---

## 5. Deployed Stellar Testnet IDs (Current)

Network Passphrase: `Test SDF Network ; September 2015`
RPC URL: `https://soroban-testnet.stellar.org`

| Component | ID |
| :--- | :--- |
| **Escrow Contract (v0, replace after Pass 1 deploy)** | `CCKXPGUDG4TWOP5MCMK3WIUMBJ3MHLQZMH5ITSK4Z5SQUJTGMW4ASGPL` |
| **Yield Vault Contract (4.50% APY)** | `CAU3ZCDNQVCBLDSLGZXD4P3KFVDIVRPOCXC4WQDIU6HWYOVWGFEPKOAC` |
| **Testnet USDC SAC** | `CA4EQPJK33ZONT6U64PUNHKPKVVAJT7BC7S274U25MLYQULCANHZWGOB` |
| **Admin / Arbiter / Treasury / USDC Issuer** | `GDLXXGRPJVXWIOY54474UF7PUXCACDASXVB5KCMPRAYEEK7KKK7LFQDZ` |

Previous verified v0 end-to-end Testnet TX hashes (see `README.md`):
* Create Invoice: `71a454caadf28e8c7189461636fed7c4fbbcea58d10c0c5238fdb552cf842665`
* Fund Escrow: `818e465c2963a09b4f47c154f6a30bf2f57335b029627bd854ed5705a1bc7dd5`
* Approve & Release: `a468e14eedf1c0bdca8c0640853be9102247fbb0ee4d65a6262cb8d532e39ed0`

---

## 6. Escrow Contract Specification (Pass 1)

### `InvoiceStatus` Enum (`contracts/escrow/src/types.rs`)
* `Created = 0` (displayed as `Pending` in UI)
* `Funded = 1`
* `Disputed = 2`
* `Released = 3`
* `Refunded = 4`
* `Delivered = 5`

### `Invoice` Struct
```rust
pub struct Invoice {
    pub id: u64,
    pub freelancer: Address,
    pub client: Option<Address>,
    pub token: Address,
    pub amount: i128,
    pub yield_shares: i128,
    pub metadata_hash: BytesN<32>,
    pub delivery_hash: BytesN<32>,       // zeroed 32 bytes until Delivered
    pub status: InvoiceStatus,
    pub created_at: u64,
    pub funded_at: u64,                  // 0 until Funded
    pub delivered_at: u64,               // 0 until Delivered
    pub delivery_deadline_secs: u64,     // time after funding before client auto-refund unlocks
    pub review_window_secs: u64,         // time after delivery before freelancer auto-release unlocks
}
```

### `EscrowError` Enum (`contracts/escrow/src/errors.rs`)
1. `AlreadyInitialized`
2. `NotInitialized`
3. `InvoiceNotFound`
4. `InvalidAmount`
5. `InvalidStatus`
6. `Unauthorized`
7. `InvalidFeeBps`
8. `Overflow`
9. `InvalidDuration` (Pass 1: rejected if either timelock duration is `0`)
10. `TimelockNotExpired` (Pass 1: rejected if claiming auto-release or auto-refund before deadline)

### Entrypoints (`contracts/escrow/src/lib.rs`)
* `initialize(env, admin, treasury, fee_bps, yield_fee_bps, yield_vault) -> Result<(), EscrowError>`
  * Testnet config: `fee_bps = 100` (1% principal fee), `yield_fee_bps = 2000` (20% of accrued yield).
* `create_invoice(env, freelancer, token, amount, metadata_hash, delivery_deadline_secs, review_window_secs) -> Result<u64, EscrowError>`
* `fund_escrow(env, client, invoice_id) -> Result<(), EscrowError>` (transfers USDC, authorizes vault pull, deposits into `yield_vault`, records `funded_at`)
* `submit_delivery(env, freelancer, invoice_id, delivery_hash) -> Result<(), EscrowError>` (`Funded` -> `Delivered`, records `delivered_at`, emits `InvoiceDeliveredEvent`)
* `claim_auto_release(env, freelancer, invoice_id) -> Result<(), EscrowError>` (`Delivered`, requires `timestamp >= delivered_at + review_window_secs`, pays out via `release_invoice_funds`)
* `claim_auto_refund(env, client, invoice_id) -> Result<(), EscrowError>` (`Funded`, requires `timestamp >= funded_at + delivery_deadline_secs`, refunds 100% principal + yield with 0 fee via `refund_invoice_funds`)
* `approve_release(env, client, invoice_id) -> Result<(), EscrowError>` (`Funded` or `Delivered`)
* `raise_dispute(env, caller, invoice_id) -> Result<(), EscrowError>` (`Funded` or `Delivered`, caller must be freelancer or client)
* `resolve_dispute(env, admin, invoice_id, release_to_freelancer) -> Result<(), EscrowError>` (`Disputed`, admin only)
* `get_invoice(env, invoice_id) -> Result<Invoice, EscrowError>`
* `get_config(env) -> Result<Config, EscrowError>`

---

## 7. API Routes & Data Contracts

All server routes are strictly ciphertext-only. Never accept or persist plaintext titles, scopes, client labels, URLs, or handoff notes.

* **`POST /api/invoices`**
  Saves `{ invoiceId, ciphertext, iv, salt, metadataHashHex, createdAt }`.
* **`GET /api/invoices`**
  Lists stored encrypted invoice blobs (newest first).
* **`GET /api/invoices/[id]`**
  Returns `{ invoice }` or `404`.
* **`PATCH /api/invoices/[id]`** *(Pass 1)*
  Validates and attaches `{ deliveryCiphertext, deliveryIv, deliveryHash }` (strict base64url + 64-char hex checks, max 128 KB ciphertext) to an existing invoice record.
* **`POST /api/faucet`**
  Accepts `{ destination }`, mints `1,000 USDC` (`1000 * 10^7` stroops) via `RELAYER_SECRET_KEY`.
* **`POST /api/sponsor`**
  Accepts `{ transactionXdr }`, enforces strict `ALLOWED_SPONSOR_CONTRACTS` allowlist (Escrow, Yield Vault, USDC SAC), wraps in a `FeeBumpTransaction` (cap: `1.0 XLM`), signs with `RELAYER_SECRET_KEY`, submits to Soroban RPC, and polls until confirmed.

---

## 8. Crypto Layer (`apps/web/src/lib/crypto.ts`)

* **Invoice encryption:** `encryptInvoice(payload)` generates a fresh 256-bit `AES-GCM` key, 12-byte IV, and 16-byte salt. Commitment hash: `SHA-256(ciphertext + salt)`. Returns `shareableKey` (base64url) placed in `#key=...`.
* **Delivery encryption (Pass 1):** `encryptDelivery(payload, shareableKey)` reuses the invoice's 256-bit key with a **fresh random 12-byte IV** (never reuses the invoice IV). Delivery commitment hash: `SHA-256(deliveryCiphertext + deliveryIv)`.
* **Verification:** `verifyCommitmentHash()` and `verifyDeliveryHash()` use constant-time hex comparison against on-chain `BytesN<32>` hashes.
* **URL safety:** `isSafeHttpUrl()` in `stellar.ts` allows only `http:` and `https:` deliverable links.

---

## 9. Environment Variables

Required in `apps/web/.env.local` (gitignored) and Vercel:
* `NEXT_PUBLIC_STELLAR_NETWORK=testnet`
* `NEXT_PUBLIC_STELLAR_RPC_URL=https://soroban-testnet.stellar.org`
* `NEXT_PUBLIC_ESCROW_CONTRACT_ID=...` (update after deploying Pass 1!)
* `NEXT_PUBLIC_YIELD_VAULT_CONTRACT_ID=CAU3ZCDNQVCBLDSLGZXD4P3KFVDIVRPOCXC4WQDIU6HWYOVWGFEPKOAC`
* `NEXT_PUBLIC_TEST_USDC_CONTRACT_ID=CA4EQPJK33ZONT6U64PUNHKPKVVAJT7BC7S274U25MLYQULCANHZWGOB`
* `NEXT_PUBLIC_ADMIN_PUBLIC_KEY=GDLXXGRPJVXWIOY54474UF7PUXCACDASXVB5KCMPRAYEEK7KKK7LFQDZ`
* `RELAYER_SECRET_KEY=...` *(NEVER commit or print)*
* `UPSTASH_REDIS_REST_URL=...` *(optional locally; required on Vercel for persistence)*
* `UPSTASH_REDIS_REST_TOKEN=...` *(NEVER commit or print)*

---

## 10. Design System & Non-Negotiable Rules

### Visual System (`DESIGN_PRINCIPLES.md`)
* **App Workspace:** Two-Tone Split Workspace (`Obsidian #0B0F0D` fixed 240px desktop sidebar + `Paper #F8FAF9` workspace with white `#FFFFFF` cards and `#E3EAE6` borders). Focused distraction-free 2-column checkout on `/pay/[id]`.
* **Colors:** Obsidian `#0B0F0D`, Forest `#1F3D33` (positive yield & active accents), Vault Mint `#A8E6C1` (primary buttons), Dusty Plum `#806172` (disputes, warnings, errors only), Paper `#F8FAF9`, Delivered sky tint (`#E0F2FE` / `#BAE6FD` / `#0369A1`).
* **Typography:** Self-hosted `Satoshi` for `.font-display` headings, `Inter` for UI, and `.font-mono-tabular` mapped to `Inter` with `font-variant-numeric: tabular-nums` and `font-feature-settings: "tnum" 1, "zero" 0` (clean fintech numerals with **no slashed zero**).
* **Anti-slop rules:** Crisp `rounded-[10px]` / `rounded-[12px]` buttons (no pill button overload), no waving emojis, no decorative fake shield graphics, no dead nav items, generous mobile spacing.
* **Landing Page (`apps/web/src/app/page.tsx`):** Final. Leave untouched unless explicitly instructed.

### Engineering Rules (`AGENTS.md` / `cursor_rules.md`)
1. Never commit `.env`, `.env.local`, `.env*.local`, or secrets.
2. Never send or store plaintext invoice or delivery details server-side.
3. Zero `.unwrap()` or `.expect()` in production `contracts/*/src/` code. Use `Result<T, Error>`, checked arithmetic, `require_auth()`, and `extend_ttl` on every write.
4. Strict TypeScript with zero `any` types in contract wrappers, `src/lib/`, or `src/app/api/`.
5. Avoid em dashes and en dashes as punctuation substitutes in prose.

---

## 11. Verification Commands & Immediate Next Steps

### Local Verification (Node.js)
```bash
node apps/web/src/lib/crypto.test.mjs
./apps/web/node_modules/.bin/tsc.cmd -p apps/web/tsconfig.json --noEmit
npm run build
```

### Codespaces / CI Steps Required to Finish Pass 1
1. Run Soroban tests:
   ```bash
   cd contracts && cargo test
   ```
2. Build, deploy, and initialize the upgraded `escrow` contract on Stellar Testnet:
   ```bash
   stellar contract build --package escrow

   NEW_ESCROW_ID=$(stellar contract deploy \
     --wasm target/wasm32v1-none/release/escrow.wasm \
     --source dev \
     --network testnet)
   echo "NEW_ESCROW_ID=$NEW_ESCROW_ID"

   stellar contract invoke \
     --id "$NEW_ESCROW_ID" \
     --source dev \
     --network testnet \
     -- initialize \
     --admin GDLXXGRPJVXWIOY54474UF7PUXCACDASXVB5KCMPRAYEEK7KKK7LFQDZ \
     --treasury GDLXXGRPJVXWIOY54474UF7PUXCACDASXVB5KCMPRAYEEK7KKK7LFQDZ \
     --fee_bps 100 \
     --yield_fee_bps 2000 \
     --yield_vault CAU3ZCDNQVCBLDSLGZXD4P3KFVDIVRPOCXC4WQDIU6HWYOVWGFEPKOAC
   ```
3. Update `NEW_ESCROW_ID` in:
   * `scripts/deployments.json` (`escrowContractId`)
   * `.env.example` (`NEXT_PUBLIC_ESCROW_CONTRACT_ID`)
   * `apps/web/.env.local` (`NEXT_PUBLIC_ESCROW_CONTRACT_ID`)
   * `apps/web/src/lib/stellar.ts` (default fallback `ESCROW_CONTRACT_ID`)
   * `packages/contracts-client/escrow/src/index.ts` (`networks.testnet.contractId`)
   * Vercel project environment variables (`NEXT_PUBLIC_ESCROW_CONTRACT_ID`)
4. Optionally regenerate bindings directly from the deployed WASM with `stellar contract bindings typescript` (remembering to preserve `export type EscrowError` and extensionless relative imports if Turbopack requires it).
5. Run a live Testnet demo flow using `2 Minutes (Testnet Demo)` for both deadlines to verify:
   * Happy delivery + auto-release TX hashes
   * Ghosting + auto-refund TX hash
   * Update `README.md` with the new contract ID and Pass 1 verified Testnet TX hashes.
