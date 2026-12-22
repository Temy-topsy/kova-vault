# KovaVault

**Confidential, Yield-Bearing Dollar Invoices & Gasless Escrow on Stellar Testnet**

Built for **Stellar Hacks: Full Orbit** (Dec 14 to Dec 29, 2026). KovaVault enables freelancers and remote agencies to issue dollar-denominated USDC invoices with client-side `AES-256-GCM` encryption, lock client funds in Soroban escrow with zero XLM gas fees, earn `4.50% APY` yield while work is underway, and settle payouts or disputes on-chain.

---

## Architecture

```text
+-------------------------------------------------------------------------+
| 1. Browser (Freelancer / Client)                                        |
|    - Web Crypto AES-256-GCM encrypts invoice title, scope, clientLabel  |
|    - Computes salted SHA-256 commitment hash (BytesN<32>)               |
|    - Shares decryption key strictly via URL fragment (/pay/[id]#key=..) |
+------------------------------------+------------------------------------+
                                     |
          +--------------------------+--------------------------+
          | Ciphertext + IV + Salt                              | Signed XDR
          v                                                     v
+-------------------+                                 +-------------------+
| /api/invoices     |                                 | /api/sponsor      |
| (Upstash Redis or |                                 | FeeBump Relayer   |
|  .data/invoices)  |                                 | (Contract Allow-  |
+-------------------+                                 |  list Enforced)   |
                                                      +---------+---------+
                                                                |
                                                                v
+-------------------------------------------------------------------------+
| 2. Stellar Testnet (Protocol 30 "Bell")                                 |
|                                                                         |
|   [EscrowContract] ----deposit / withdraw----> [YieldVaultContract]     |
|    - create_invoice (stores SHA-256 hash)       - 4.50% APY (450 bps)   |
|    - fund_escrow (locks USDC in vault)          - Time-based share rate |
|    - approve_release (1% fee + yield split)                             |
|    - raise_dispute / resolve_dispute                                    |
+-------------------------------------------------------------------------+
```

---

## Deployed Stellar Testnet Contracts

Network: **Test SDF Network ; September 2015** (`https://soroban-testnet.stellar.org`)

| Component | Contract / Account ID | Explorer |
| :--- | :--- | :--- |
| **Escrow Contract** | `CA34GNIIVU3AH23HORAZ5RTQ5VSTTVQBM2C4D3S3V5BPBFME3DQMUBK6` | [View on Stellar Expert](https://stellar.expert/explorer/testnet/contract/CA34GNIIVU3AH23HORAZ5RTQ5VSTTVQBM2C4D3S3V5BPBFME3DQMUBK6) |
| **Yield Vault Contract** | `CAU3ZCDNQVCBLDSLGZXD4P3KFVDIVRPOCXC4WQDIU6HWYOVWGFEPKOAC` | [View on Stellar Expert](https://stellar.expert/explorer/testnet/contract/CAU3ZCDNQVCBLDSLGZXD4P3KFVDIVRPOCXC4WQDIU6HWYOVWGFEPKOAC) |
| **Testnet USDC SAC** | `CA4EQPJK33ZONT6U64PUNHKPKVVAJT7BC7S274U25MLYQULCANHZWGOB` | [View on Stellar Expert](https://stellar.expert/explorer/testnet/contract/CA4EQPJK33ZONT6U64PUNHKPKVVAJT7BC7S274U25MLYQULCANHZWGOB) |
| **Admin / Arbiter** | `GDLXXGRPJVXWIOY54474UF7PUXCACDASXVB5KCMPRAYEEK7KKK7LFQDZ` | [View on Stellar Expert](https://stellar.expert/explorer/testnet/account/GDLXXGRPJVXWIOY54474UF7PUXCACDASXVB5KCMPRAYEEK7KKK7LFQDZ) |

---

## Verified Testnet Transactions

Live end-to-end flow executed on Stellar Testnet:

* **Create Encrypted Invoice:** [`71a454caadf28e8c7189461636fed7c4fbbcea58d10c0c5238fdb552cf842665`](https://stellar.expert/explorer/testnet/tx/71a454caadf28e8c7189461636fed7c4fbbcea58d10c0c5238fdb552cf842665)
* **Fund Escrow (Gasless Fee-Bump):** [`818e465c2963a09b4f47c154f6a30bf2f57335b029627bd854ed5705a1bc7dd5`](https://stellar.expert/explorer/testnet/tx/818e465c2963a09b4f47c154f6a30bf2f57335b029627bd854ed5705a1bc7dd5)
* **Approve & Release Payout + Yield:** [`a468e14eedf1c0bdca8c0640853be9102247fbb0ee4d65a6262cb8d532e39ed0`](https://stellar.expert/explorer/testnet/tx/a468e14eedf1c0bdca8c0640853be9102247fbb0ee4d65a6262cb8d532e39ed0)

---

## 30-Second Judge Test Guide

1. Open the app (local `http://localhost:3000` or your Vercel deployment) and click **1-Click Local Key** in the top bar (or **Connect Freighter** / Varial on Stellar Testnet).
2. Click **Get 1,000 Test USDC** in the header to establish a Testnet USDC trustline and mint `1,000.00 USDC`.
3. Navigate to **Dashboard** (`/dashboard`), fill in an invoice title, deliverable scope, and amount, and click **Create Encrypted Invoice (Gasless)**.
4. Copy the generated payment URL (`/pay/[id]#key=...`).
5. Open the link in another browser profile (or disconnect and click **1-Click Local Key** for a fresh client wallet, then mint `1,000 Test USDC`), verify the **On-Chain SHA-256 Verified** badge, and click **Fund Escrow (Gasless)**.
6. Click **Approve & Release (Gasless)** to withdraw principal plus accrued yield from the vault and settle the freelancer payout and 1% platform fee on-chain.

---

## Local Setup

### Prerequisites
* Node.js `22.12+` and npm
* Rust `1.93.0+` and Stellar CLI `30.0.1` (only needed to recompile or run Soroban contract tests)

### 1. Configure Environment
Copy `.env.example` to `apps/web/.env.local` and set `RELAYER_SECRET_KEY` to a funded Stellar Testnet secret key (`S...`) that is also the `USDC` issuer for faucet minting:

```bash
cp .env.example apps/web/.env.local
```

### 2. Install & Run
```bash
npm --prefix apps/web install
npm run dev
```

### 3. Run Automated Tests
```bash
# Client-side AES-256-GCM + SHA-256 commitment tests
node apps/web/src/lib/crypto.test.mjs

# Next.js production build & strict TypeScript check
npm run build

# Soroban Rust unit & integration tests (requires Rust + Soroban toolchain)
cd contracts && cargo test
```

---

## Honest Disclosure of Testnet Scope & Fallbacks

* **Deterministic Testnet Yield Vault:** Instead of relying on external Testnet Blend v2.1 pool liquidity (which can be paused or illiquid during judging), `contracts/yield-vault` implements a deployed, deterministic `4.50% APY` (`450 bps`) Soroban yield vault backed by a seeded Testnet USDC reserve.
* **Wallet Onboarding:** Supports Freighter/Varial browser extensions alongside a **1-Click Local Testnet Key** (Friendbot-activated) so judges without a browser wallet extension can test the complete end-to-end flow immediately.
* **Encrypted Off-Chain Storage:** Only encrypted ciphertext, IV, salt, and commitment hash are sent to `/api/invoices`. Uses Upstash Redis REST API when `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are configured (recommended for Vercel), and automatically falls back to `.data/invoices.json` locally.
* **MVP Exclusions:** Strictly Stellar Testnet USDC (no fiat/Naira bank off-ramps, no WASM ZK circuits, single-milestone escrow per invoice).

### Governance & Security Architecture

* **Testnet Verification:** Uses a single arbiter key (`GDLXXGRPJVXWIOY54474UF7PUXCACDASXVB5KCMPRAYEEK7KKK7LFQDZ`) for rapid hackathon verification.
* **Mainnet Multisig Path:** In production, `Config.admin` is configured as a Stellar native `m-of-n` multisig account (via protocol `SetOptions` thresholds) so no single party can unilaterally release or refund disputed funds.
* **Zero-Knowledge Isolation:** Even the arbiter cannot read invoice titles or delivery notes unless a party explicitly shares the `#key=` out-of-band during a dispute.
