# Product Requirements Document (PRD)

**Project Name:** Borderless Dollar Invoice & Yield Escrow (Working Title)  
**Target Event:** Stellar Hacks: Full Orbit (DoraHacks — Dec 14 to Dec 29, 2026)  
**Target Network:** Stellar Testnet  
**Document Version:** 1.0  

---

## 1. Executive Summary

### 1.1 Overview
A passkey-powered, yield-bearing dollar invoice and escrow platform built on Stellar Testnet. The application enables freelancers and remote agencies—particularly in emerging markets—to generate shareable dollar-denominated invoice links, accept stablecoin payments via gas-sponsored Smart Accounts, earn yield on locked escrow funds during active work periods, and release payouts instantly upon client approval.

### 1.2 Problem Statement
* **High FX & Payout Friction:** Freelancers and agencies in emerging markets lose roughly 3% to 5% in hidden foreign exchange spreads and face multi-day delays on traditional cross-border payment platforms.
* **Trust Deficit in Direct Crypto Transfers:** Freelancers risk non-payment after delivering work without upfront escrow, while international clients hesitate to send raw cryptocurrency transfers without payment protection or familiar UX.
* **Idle Escrow Capital:** Standard escrow mechanisms lock funds without generating yield while work is in progress.

### 1.3 Solution
A Stripe-like invoicing and escrow web application powered by Stellar’s 2026 protocol capabilities:
1. **Passkey Smart Accounts:** WebAuthn passkey login (fingerprint/device PIN) with no seed phrases or mandatory browser wallet extensions.
2. **Gasless User Experience:** A backend Fee-Bump relayer sponsors XLM network fees so neither freelancer nor client manages XLM gas.
3. **Yield-Bearing Escrow:** Locked stablecoins route into a yield vault (targeting Blend v2.1 Testnet with a deterministic Testnet fallback yield vault) to accrue yield while work is underway.
4. **Confidential Invoice Metadata:** Sensitive invoice details (client identity, deliverable scope) are encrypted client-side, while only a cryptographic commitment hash is posted on-chain.

---

## 2. Target Users & Personas

### 2.1 Primary User: Emerging-Market Freelancer / Remote Agency
* **Needs:** Create dollar invoices quickly, share a clean payment link, guarantee funds are locked before starting work, earn yield during the project timeline, and receive instant payout upon approval.
* **Pain Points:** High international wire/platform fees, slow settlement, clients delaying or defaulting on payment.

### 2.2 Secondary User: Global Client
* **Needs:** Pay a clear, trustworthy invoice link without wrestling with seed phrases, trustline opt-ins, or XLM gas fees, while keeping funds protected until work is delivered.
* **Pain Points:** Complex crypto wallet onboarding and fear of irreversible transfers before receiving deliverables.

### 2.3 Hackathon Evaluators (Stellar Hacks: Full Orbit Judges)
* **Needs:** A public GitHub repository with clear setup instructions, verified Stellar Testnet Contract IDs and transaction hashes, reproducible tests (`cargo test`), and an end-to-end working product that connects multiple tracks from the Stellar '26 Mixtape.

---

## 3. Hackathon Alignment & Success Criteria

### 3.1 Judging Rubric Alignment (100 Points Total)
* **Working Product (30 pts — Tiebreaker):** Fully functional end-to-end flow on Stellar Testnet (create invoice -> fund escrow -> accrue yield -> release funds / handle dispute), runnable via a single local command and accessible via a live hosted link.
* **Innovation (25 pts):** Connects multiple 2026 Stellar upgrades—Smart Account Kit / OpenZeppelin Contracts v0.8 (Passkeys & delegated auth), Blend v2.1 yield routing, and confidential invoice commitments.
* **Market Fit (25 pts):** Addresses a verified, high-frequency cross-border payment pain point for remote workers and agencies, with a clear post-hackathon revenue model (1% transaction fee + yield share) and Stellar Community Fund (SCF) grant viability.
* **Code Quality (20 pts):** Modular Soroban Rust workspace, automated unit/integration tests, typed frontend bindings, zero exposed secrets, and transparent documentation of live vs. fallback components.

### 3.2 Mandatory Submission Requirements
* Public GitHub/GitLab/Bitbucket repository with complete source code.
* `README.md` (and `AGENTS.md`) containing: project overview, target audience, exact environment variables (`.env.example`), one-command local startup instructions, deployed Testnet Contract IDs, sample Testnet transaction hashes, and honest disclosure of any mocked/fallback components.

---

## 4. Functional Requirements

### 4.1 Authentication & Wallet Onboarding
* **FR-1 (Passkey Registration & Login):** Users must be able to create and access a Stellar Smart Account using browser WebAuthn Passkeys (`secp256r1`) via OpenZeppelin Smart Account Kit without managing seed phrases.
* **FR-2 (External Wallet Fallback):** Crypto-native users and judges must also be able to connect existing Stellar wallets (e.g., Varial/Freighter, MetaMask) via `@creit.tech/stellar-wallets-kit`.
* **FR-3 (Testnet Faucet Helper):** The dashboard must include a 1-click "Mint Testnet USDC" action so testers and judges can obtain Testnet stablecoins immediately without searching external faucets.

### 4.2 Invoice Creation & Confidentiality
* **FR-4 (Create Invoice):** Freelancers can generate an invoice specifying:
  * Invoice Title & Deliverable Description
  * Client Name / Email (optional off-chain metadata)
  * Settlement Asset (Testnet USDC; extensible to EURC/PYUSD)
  * Amount
  * Deadline / Milestone Date
* **FR-5 (Client-Side Encryption & Commitment):** Sensitive invoice details are encrypted in the browser using Web Crypto API (`AES-GCM`). A salted `SHA-256` hash of the invoice payload is stored on-chain in the Soroban escrow contract so invoice terms cannot be tampered with while keeping private details off the public ledger.
* **FR-6 (Shareable Payment URL):** Creating an invoice generates a unique, shareable payment link (`/pay/[invoice_id]`).

### 4.3 Escrow Funding & Gas Sponsorship
* **FR-7 (Fund Escrow):** Opening `/pay/[invoice_id]` displays the invoice summary and allows the client to lock the exact USDC amount into the Soroban escrow contract.
* **FR-8 (Gasless Fee-Bump Relayer):** When a user signs a transaction, the frontend sends the signed XDR to `/api/sponsor`. The backend wraps it in a Stellar `FeeBumpTransaction` paid by a Testnet relayer account and submits it to Stellar Testnet RPC.

### 4.4 Yield Accrual During Escrow
* **FR-9 (Yield Routing):** Upon escrow funding, the Soroban escrow contract routes locked principal through a modular `yield_adapter` interface into a yield pool (targeting Blend v2.1 Testnet USDC pool, with a deployed deterministic Testnet Mock Yield Vault fallback to guarantee reliability during judging).
* **FR-10 (Live Yield Display):** Both freelancer and client dashboards display the locked principal and real-time accrued yield.

### 4.5 Release, Fee Split & Dispute Handling
* **FR-11 (Milestone Approval & Instant Release):** When the client clicks "Approve & Release," the contract withdraws principal + accrued yield from the yield vault, deducts a **1% platform fee** (plus protocol yield share) routed to the platform treasury address, and transfers the net payout + freelancer yield share directly to the freelancer's wallet.
* **FR-12 (2-of-3 Dispute Freeze):** Either the freelancer or client can trigger "Raise Dispute" while an invoice is funded, freezing funds in the contract until resolved by the designated platform arbiter address (`resolve_dispute` releasing to freelancer or refunding client).
* **FR-13 (On-Chain Proof Links):** Every major state transition (`Created`, `Funded`, `Disputed`, `Released`, `Refunded`) displays a clickable transaction link to Stellar Expert (Testnet).

---

## 5. Non-Functional Requirements & Scope Boundaries

### 5.1 Out of Scope (MVP Exclusions)
* **No Fiat/Naira Bank Off-Ramp:** MVP operates strictly on Testnet stablecoins (no live banking APIs, CBN compliance integrations, or fiat liquidity pools).
* **No Heavy Client-Side ZK Provers:** Uses Web Crypto `AES-GCM` + on-chain `SHA-256` commitment hashes rather than heavy WASM zero-knowledge proving circuits to ensure fast execution across all judge machines.
* **No Multi-Stage Sub-Milestones:** MVP supports single-milestone full escrow per invoice to keep contract state and UI clean within the 15-day build window.

### 5.2 Technical & Performance Constraints
* **Network:** 100% functional on Stellar Testnet (`https://soroban-testnet.stellar.org`).
* **Local Reproducibility:** Cloned repo must install and start with minimal steps and include automated Rust contract tests (`cargo test`).
* **Security:** Private keys (such as `RELAYER_SECRET_KEY`) must never be committed to Git; all secrets reside in `.env` excluded via `.gitignore`.

---

## 6. Technical Architecture & Stack

### 6.1 Smart Contracts (Soroban / Rust)
* **Language & SDK:** Rust + `soroban-sdk` (Protocol 30 compatible)
* **Account Abstraction:** `@openzeppelin/stellar-contracts` (v0.8) & Stellar Smart Account Kit (`secp256r1` passkey verification)
* **Contract Modules (`contracts/`):**
  * `escrow`: Core invoice lifecycle (`create_invoice`, `fund_escrow`, `approve_release`, `raise_dispute`, `resolve_dispute`), fee calculation (1%), and event emissions.
  * `yield-vault`: Trait-based yield adapter supporting Blend v2.1 Testnet integration and a deterministic Testnet fallback yield vault.
  * `smart-account`: Passkey signature verification and delegated session authorization.

### 6.2 Frontend & Backend Glue
* **Framework:** Next.js 15 (App Router), React 19, TypeScript
* **Styling & UI:** Tailwind CSS, shadcn/ui, Lucide Icons
* **Stellar Integration:** `@stellar/stellar-sdk`, Scaffold Stellar generated TypeScript bindings, `@creit.tech/stellar-wallets-kit`
* **Off-Chain Storage:** Supabase (PostgreSQL) for encrypted invoice ciphertext and indexing, with a local JSON/in-memory fallback so judges can run the app locally without configuring external database keys.
* **Hosting & CI:** Vercel (live demo), GitHub Actions (`cargo test` + `npm run build`).

### 6.3 Repository Structure
```text
├── contracts/                  # Soroban Rust workspace
│   ├── escrow/                 # Core invoice lock, release, fee split & dispute logic
│   ├── yield-vault/            # Blend v2.1 adapter + deterministic Testnet yield vault
│   └── smart-account/          # OpenZeppelin v0.8 passkey verifier
├── packages/                   # Auto-generated TypeScript contract bindings
├── apps/web/                   # Next.js frontend + /api/sponsor gas relayer
│   ├── src/app/dashboard/      # Freelancer invoice creator, faucet & yield tracker
│   ├── src/app/pay/[id]/       # Client passkey payment & approval page
│   └── src/app/api/sponsor/    # Stellar FeeBump gasless relayer endpoint
├── scripts/                    # Testnet deployment & seeding scripts
├── AGENTS.md                   # Exact build, test & run instructions
└── README.md                   # Overview, architecture, Contract IDs & TX hashes