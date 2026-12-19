# KovaVault Design Principles & Brand System (`DESIGN_PRINCIPLES.md`)

This document is the single source of truth for KovaVault's visual identity, typography, color system, layout structure, and UI rules. All frontend screens and components in `apps/web/` must strictly follow these tokens and guidelines.

---

## 1. Brand Identity & Core Assets

* **Brand Name:** `KovaVault` (two-tone wordmark: `Kova` in primary contrast ink + `Vault` in Vault Mint `#A8E6C1` on dark surfaces, or Forest `#1F3D33` on light surfaces).
* **Tagline:** `Your money works. Your contracts stay private.` (highlight `private.` in Dusty Plum `#806172`).
* **Subtitle / Positioning:** `Private invoicing. Protected settlements. Productive escrow.`
* **Micro-Descriptor:** `INVOICE · ESCROW · YIELD`
* **Footer Line:** `Built on Stellar. Powered by Trust.`
* **Extracted Brand Assets (`apps/web/public/brand/`):**
  * `kovavault-mark.svg`: Transparent vector isometric hexagonal `K` ribbon mark (preferred for navbar, sidebar, favicons, and inline icons).
  * `kovavault-logo.png`: Original high-resolution isometric hexagonal `K` emblem on Obsidian.
  * `brand-sheet.jpg`: Master brand board reference.

---

## 2. Strict Color Palette (5 Core Brand Tokens)

Never invent arbitrary neon colors, generic Tailwind blue/purple gradients, or unapproved accent hues. Use **only** the KovaVault brand palette plus restrained semantic states derived from it:

| Token Name | Hex | Role & Strict Usage |
| :--- | :--- | :--- |
| **Obsidian** | `#0B0F0D` | Primary dark canvas for landing page (`/`), authenticated left sidebar, dark icon badges, and primary dark text on Paper |
| **Forest** | `#1F3D33` | Elevated dark surfaces, active sidebar navigation pill, subtle dark hairline borders, secondary dark fills, and high-contrast mint-family text on Paper |
| **Vault Mint** | `#A8E6C1` | Primary brand accent: primary pill CTAs (`Open Dashboard`, `Create Invoice`), `Vault` half of wordmark on dark, live yield / Testnet indicator dot, wallet connected pill tint |
| **Dusty Plum** | `#806172` | Secondary privacy accent: `private.` word highlight in hero, subtle 4-point star motif, subtle ambient corner glow on dark marketing sections, privacy/confidentiality emphasis |
| **Paper** | `#F8FAF9` | Primary light app workspace canvas (`/dashboard`, `/pay/[id]`, `/admin`), light-mode surface contrast, and primary text on Obsidian |

### Supporting Neutral & Semantic States
* **Pure White Surface:** `#FFFFFF` (cards inside Paper `#F8FAF9` workspace, floating toasts)
* **Light Border:** `#E3EAE6` (subtle sage-tinted hairline border on Paper surfaces; replaces cold generic gray)
* **Dark Border:** `rgba(168, 230, 193, 0.14)` or `#1F3D33` (hairline borders on Obsidian surfaces)
* **Muted Text (on Paper):** `#4B5E56` (Forest-tinted muted slate for labels and helper text)
* **Muted Text (on Obsidian):** `#9FB3AA` (soft mint-gray for secondary descriptions on dark)
* **Status Semantics:**
  * **Live / Verified / Released / Yield:** Forest `#1F3D33` text on `#E8F7EE` (Mint tint) with `#A8E6C1` border (or `#A8E6C1` text on Obsidian)
  * **Funded / Escrow Active:** `#0F5132` / `#1F3D33` or crisp institutional sky `#0284C7` (used sparingly for external explorer links)
  * **Pending / Warning:** `#B45309` on `#FFFBEB` (`#FDE68A` border)
  * **Disputed / Error:** `#DC2626` on `#FEF2F2` (`#FECACA` border)

---

## 3. Typography Rules

| Role | Font Family | Weights & Treatment |
| :--- | :--- | :--- |
| **Headings & Display** | `Satoshi` (fallback: `Inter`, system sans) | `600` to `700`, tight letter-spacing (`-0.025em`), crisp hierarchy |
| **Body & UI Controls** | `Inter` (fallback: system sans) | `400` regular, `500` medium for buttons and labels |
| **Financial Figures & On-Chain Data** | `JetBrains Mono` / `ui-monospace` | **Mandatory `font-variant-numeric: tabular-nums`** on every dollar amount, APY counter, wallet address, commitment hash, and invoice ID |

---

## 4. Two-Tone Layout Architecture

KovaVault uses a deliberate **Dark Marketing / Split Workspace** architecture:

1. **Marketing & Landing Page (`/`):**
   * Full **Obsidian (`#0B0F0D`)** canvas with restrained Forest (`#1F3D33`) and Dusty Plum (`#806172`) geometric/ambient accents.
   * Clean top header with `KovaVault` mark, `Dashboard` and `Arbiter` links, `Testnet` green dot pill, and `Connect Wallet` pill button.
   * Left-aligned hero headline (`Your money works. Your contracts stay private.`) with 3D/glass hexagonal KovaVault vault centerpiece on the right.
   * Bottom trust bar (`Verified on Stellar Testnet` | `4.50% APY` | `Gasless Transactions`) and footer (`Built on Stellar. Powered by Trust.` + 4 dark pill badges: `Privacy-First`, `Gasless`, `Yield-Bearing`, `Borderless`).

2. **Authenticated App Shell (`/dashboard`, `/pay/[id]`, `/admin`):**
   * **Left Sidebar (Obsidian `#0B0F0D`, fixed ~`240px` on desktop, collapsible drawer on mobile):**
     * Top: `KovaVault` logo + two-tone wordmark.
     * Navigation items: `Dashboard`, `Create Invoice`, `Demo Checkout`, `Arbiter`. Active item uses a **Forest (`#1F3D33`)** rounded pill with **Vault Mint (`#A8E6C1`)** icon and `#F8FAF9` label.
     * Bottom pinned card: `4.50% APY Live Yield` dark Forest status card.
   * **Right Main Workspace (Paper `#F8FAF9`):**
     * Top utility bar with notification bell / faucet action (`Get 1,000 Test USDC`), live USDC balance, and Mint-tinted wallet pill (`#E8F7EE` bg, `#A8E6C1` border, green dot + truncated `G...XXXX` address).
     * Clean `#FFFFFF` cards with `1px solid #E3EAE6` borders and soft `12px` to `16px` radius.
     * Generous whitespace and scannable financial tables.

---

## 5. Component & Geometry Rules

* **Primary CTAs:** Pill-shaped (`rounded-full`) in **Vault Mint (`#A8E6C1`)** with **Obsidian (`#0B0F0D`)** medium/semibold text and right-arrow affordance (`Open Dashboard ->`, `Create Invoice ->`).
* **Secondary CTAs (on Dark):** Pill-shaped (`rounded-full`), transparent fill, `1px solid rgba(248, 250, 249, 0.25)` border, `#F8FAF9` text.
* **Secondary CTAs (on Light):** Rounded (`rounded-full` or `rounded-lg`), `#FFFFFF` fill, `1px solid #E3EAE6` border, `#0B0F0D` text.
* **Brand Motifs (Use Sparingly):**
  * 4-point Dusty Plum sparkle (`#806172`) as a subtle decorative marker on dark hero/footer sections.
  * Dual angled Mint + Plum slash (`#A8E6C1` + `#806172`) for section dividers or badge accents.
* **Role & Status Badges:** Always use crisp bordered pills with tabular monospace text.

---

## 6. Non-Negotiable Guardrails (DO / DO NOT)

* **DO** keep Paper (`#F8FAF9`) + White (`#FFFFFF`) for all financial tables, invoice forms, and checkout details so numbers remain effortlessly readable.
* **DO** use Vault Mint (`#A8E6C1`) for primary conversion buttons and positive yield metrics, and Dusty Plum (`#806172`) exclusively for privacy highlights.
* **DO** preserve `tabular-nums` alignment on all currency values and blockchain identifiers.
* **DO NOT** use generic SaaS blue/indigo/violet gradients, neon cyan glow, or rainbow status pills.
* **DO NOT** clutter checkout or dashboard cards with marketing copy; every element in the workspace must serve a financial or cryptographic action.
* **DO NOT** break non-custodial role gating (`/dashboard` wallet gate, `/pay/[id]` role badges, `/admin` read-only default).
