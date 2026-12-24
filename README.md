# KovaVault

**Live App:** [https://kova-vault.vercel.app](https://kova-vault.vercel.app)

Private, gasless, yield-bearing USDC escrow settlement on Stellar (Soroban) for off-platform freelance and agency deals. Built for **Stellar Hacks: Full Orbit** (Dec 14 to Dec 29, 2026).

---

## Core Capabilities

* **Client-Side AES-256-GCM Encryption:** Invoice titles, scopes, client labels, and delivery handoff details are encrypted locally in the browser using the Web Crypto API. The decryption key lives strictly in the `#key=` URL fragment (never transmitted to servers), and salted `SHA-256` commitment hashes are anchored on-chain.
* **Zero-Knowledge Inspector (`/pay/[id]`):** Anyone can expand **"Verify Zero-Knowledge Privacy (What the Server Sees)"** to compare the raw unreadable Upstash Redis `ciphertext` and `iv` side-by-side against the live Soroban `commitment_hash` and `delivery_hash`.
* **Gasless Fee-Bump Relayer (`/api/sponsor`):** Users sign Soroban invocations with Freighter/Varial or a 1-Click Local Keypair and pay `0 XLM` in gas. The backend wraps transactions in a `FeeBumpTransaction` restricted by a strict contract ID allowlist, alongside an auto-trustline Testnet USDC faucet (`/api/faucet`).
* **Automated 4.50% APY Soroban Yield Vault:** Locked USDC principal earns deterministic `4.50% APY` (`450 bps`) from the moment of funding, displayed with a live per-second `tabular-nums` yield ticker (to 6 decimal places) and split on release (`1%` platform fee on principal + `20%` of yield to treasury; remainder to freelancer).
* **Symmetric Anti-Griefing Timelocks:**
  * `submit_delivery` records an encrypted deliverable URL and notes with an on-chain `delivery_hash` (`Funded` -> `Delivered`).
  * `claim_auto_release` lets the freelancer claim payout once the agreed `review_window_secs` expires without a client dispute (stops client ghosting).
  * `claim_auto_refund` lets the client reclaim 100% of principal plus accrued yield with zero platform fee once `delivery_deadline_secs` expires if no delivery was submitted (stops freelancer ghosting).
  * `raise_dispute` freezes funds in either `Funded` or `Delivered` status and blocks timelock claims until resolved by the arbiter.
* **Persistent Dashboard & Audit Receipts:** `/dashboard` hydrates directly from Upstash Redis + live Soroban state across **Issued by Me** and **Paid by Me** tabs (even if browser storage is cleared), includes **Export Key Backup (.json)** / **Import Backup (.json)** and inline `#key=` recovery, and exports clean **PDF Audit Receipts** (`@media print`) from `/pay/[id]`.

---

## Architecture Flow

```text
Browser Encryption (#key= in URL fragment)
  -> Upstash Redis (/api/invoices, ciphertext + iv + salt only)
  -> Soroban Escrow (SHA-256 commitments + symmetric timelocks)
  -> Yield Vault (4.50% APY deterministic Testnet USDC reserve)
  -> Fee-Bump Relayer (/api/sponsor, 0 XLM user gas)
```

---

## Deployed Stellar Testnet Contracts

Network: **Test SDF Network ; September 2015** (`https://soroban-testnet.stellar.org`)

| Component | Contract / Account ID | Explorer |
| :--- | :--- | :--- |
| **Escrow Contract (Pass 1)** | `CA34GNIIVU3AH23HORAZ5RTQ5VSTTVQBM2C4D3S3V5BPBFME3DQMUBK6` | [View on Stellar Expert](https://stellar.expert/explorer/testnet/contract/CA34GNIIVU3AH23HORAZ5RTQ5VSTTVQBM2C4D3S3V5BPBFME3DQMUBK6) |
| **Yield Vault Contract** | `CAU3ZCDNQVCBLDSLGZXD4P3KFVDIVRPOCXC4WQDIU6HWYOVWGFEPKOAC` | [View on Stellar Expert](https://stellar.expert/explorer/testnet/contract/CAU3ZCDNQVCBLDSLGZXD4P3KFVDIVRPOCXC4WQDIU6HWYOVWGFEPKOAC) |
| **Testnet USDC SAC** | `CA4EQPJK33ZONT6U64PUNHKPKVVAJT7BC7S274U25MLYQULCANHZWGOB` | [View on Stellar Expert](https://stellar.expert/explorer/testnet/contract/CA4EQPJK33ZONT6U64PUNHKPKVVAJT7BC7S274U25MLYQULCANHZWGOB) |
| **Admin / Arbiter** | `GDLXXGRPJVXWIOY54474UF7PUXCACDASXVB5KCMPRAYEEK7KKK7LFQDZ` | [View on Stellar Expert](https://stellar.expert/explorer/testnet/account/GDLXXGRPJVXWIOY54474UF7PUXCACDASXVB5KCMPRAYEEK7KKK7LFQDZ) |

---

## Verified Testnet Transactions

* **Pass 1 Escrow Contract Deploy:** [`d5e58b79280f5415c31740f89c68d02b3f8945414feae4738906207f83ad0870`](https://stellar.expert/explorer/testnet/tx/d5e58b79280f5415c31740f89c68d02b3f8945414feae4738906207f83ad0870)
* **Pass 1 Escrow Initialization (`EscrowInitEvent`):** [`c4d5ac60b3dc4ece250297fc42b9d29972cbb360f22a46f86706ea9e189d4c24`](https://stellar.expert/explorer/testnet/tx/c4d5ac60b3dc4ece250297fc42b9d29972cbb360f22a46f86706ea9e189d4c24)
* **v0 End-to-End Settlement (Create / Fund / Release):** [`71a454caadf28e8c7189461636fed7c4fbbcea58d10c0c5238fdb552cf842665`](https://stellar.expert/explorer/testnet/tx/71a454caadf28e8c7189461636fed7c4fbbcea58d10c0c5238fdb552cf842665) / [`818e465c2963a09b4f47c154f6a30bf2f57335b029627bd854ed5705a1bc7dd5`](https://stellar.expert/explorer/testnet/tx/818e465c2963a09b4f47c154f6a30bf2f57335b029627bd854ed5705a1bc7dd5) / [`a468e14eedf1c0bdca8c0640853be9102247fbb0ee4d65a6262cb8d532e39ed0`](https://stellar.expert/explorer/testnet/tx/a468e14eedf1c0bdca8c0640853be9102247fbb0ee4d65a6262cb8d532e39ed0)

---

## Quick Start

Start the demo locally in a single command (installs `apps/web` dependencies automatically if needed):

```bash
npm run demo
```

Run the full verification suite (Soroban Rust tests, client-side crypto tests, and strict Next.js production build):

```bash
npm run test:all
```

---

## 30-Second Judge Testing Guide

1. Open [https://kova-vault.vercel.app](https://kova-vault.vercel.app) and click **Open Dashboard**, then click **1-Click Local Key** (or **Connect Stellar Wallet** / Varial on Stellar Testnet).
2. Click **+1,000 USDC** in the top bar to auto-activate your Testnet account, add the USDC trustline, and mint `1,000.00 Testnet USDC`.
3. Click **Create Invoice**, enter a title, amount, scope, and choose **`2 Minutes (Testnet Demo)`** for both **Delivery Deadline** and **Review Window**, then submit.
4. Copy the generated `/pay/[id]#key=...` link and open it in an **Incognito** window as the client. Click **1-Click Local Key** + **+1,000 USDC**, then click **Fund USDC** (gasless).
5. Expand **"Verify Zero-Knowledge Privacy (What the Server Sees)"** to inspect the raw Upstash Redis ciphertext alongside the live Soroban SHA-256 commitment hash.
6. Back in the freelancer window, submit a deliverable URL + handoff notes via **Submit Delivery (Gasless)**.
7. In the client window, either click **Approve & release (Gasless)** immediately or wait 2 minutes for the freelancer's **Claim Auto-Release (Gasless)** button to unlock, then click **Download Receipt (PDF)** for the printable audit receipt.

---

## Honest Testnet Scope & Governance Disclosure

* **Deterministic Testnet Yield Vault:** `contracts/yield-vault` implements a deterministic `4.50% APY` (`450 bps`) Soroban vault backed by a seeded Testnet USDC reserve so judging never breaks due to external Testnet pool illiquidity.
* **1-Click Local Keypair:** Provided alongside Freighter/Varial so judges without a browser wallet extension can test every flow in seconds.
* **Arbiter Governance:** Testnet uses a single arbiter key (`Config.admin`) for rapid demo verification. On Mainnet, `Config.admin` is configured as a Stellar native `m-of-n` multisig account (via protocol `SetOptions` thresholds) so no single party can unilaterally release or refund disputed funds. Even the arbiter cannot read invoice or delivery plaintext unless `#key=` is shared out-of-band.
