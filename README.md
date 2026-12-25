# Clearbook — Universal Accounting, Analytics & Integrations for Commerce

**Clearbook** is an automated double-entry accounting, multi-channel operations, and analytics platform built for modern e-commerce, omnichannel, and creator-commerce teams (**FastAPI + Next.js 15 + Supabase PostgreSQL**).

---

## Key Capabilities

- **Strict Double-Entry General Ledger:** Every transaction (`sale`, `purchase`, `expense`, `ad_spend`, `settlement`, `withdrawal`, `capital`) enforces `debit == credit` inside integer minor units (`100` minor units per currency unit via `Decimal` rounding) alongside immutable dated cost-price history (`product_price_history`).
- **Universal Multi-Currency Books (`11` Currencies):** Configure and switch workspaces across `USD`, `EUR`, `GBP`, `BDT`, `INR`, `AED`, `SAR`, `CAD`, `AUD`, `SGD`, and `JPY` with localized formatting and FX conversion rates on cross-border ad spend.
- **39 Universal & Regional Integrations:** Unified control room (`/dashboard?tab=integrations`) with encrypted credentials at rest (`enc:v1:`), masked API summaries, category/status filters, live search, webhook signature verification (`/webhooks/universal/{provider}`), and test/sync endpoints across 5 categories:
  - **Storefronts & Marketplaces (`12`):** Shopify (OAuth 2.0 + GraphQL/Storefront sync + HMAC webhooks), WooCommerce, Custom Website REST API, Facebook Shop, Daraz Open Platform, Amazon Seller Central, eBay Commerce, Etsy Marketplace, TikTok Shop, BigCommerce, Adobe Commerce / Magento, Squarespace Commerce.
  - **Payments & Payouts (`9`):** Stripe (`Stripe-Signature`), PayPal Commerce, Square POS & Payments, Razorpay, Wise Business, Payoneer, Adyen, SSLCommerz Gateway, bKash & Nagad.
  - **Shipping & 3PL (`9`):** DHL Express, FedEx, UPS, USPS, EasyPost Multi-Carrier, Shippo Shipping, Pathao, Steadfast, RedX.
  - **Ads & Attribution (`4`):** Meta Ads, Google Ads, TikTok Ads Manager, Snapchat Ads.
  - **Accounting, Messaging & Automation (`5`):** QuickBooks Online & Xero Accounting (balanced double-entry journal JSON export), WhatsApp Cloud API, Slack / Teams Alerts, Zapier / Make / Outbound Webhooks.
- **Analytics Dashboard, Kanban & POS:** Bento analytics overview (`AnalyticsBento`), delivery pipeline & calendar (`FernlyCalendarView`), offline POS register, carrier settlement sheet reconciliation, discrepancy quarantine (`Needs attention`), and multi-tenant light/dark theming.
- **Source-Cited AI Assistant & WhatsApp Accounting:** Grounded financial Q&A (`/api/assistant`) with role-aware visibility rules and sentence-level source citations (`CitedAnswerChatInput`), plus WhatsApp Cloud draft parsing with two-step owner confirmation.
- **Role-Based Access Control (RBAC) & Tenant Isolation:** Enforces scoped permissions across `super_admin`, `agency_owner`, `admin`, `accountant`, `manager`, and `operator` roles with RLS-backed multi-tenant boundaries.

---

## Project Structure

```text
.
├── .github/workflows/ci.yml        # Automated CI (ruff, pytest, tsc, eslint, smoke tests, next build)
├── backend/                        # FastAPI backend API & accounting engine
│   ├── app/
│   │   ├── api/                    # Route handlers (auth, dashboard, integrations, webhooks, money, orders, pos, assistant, admin)
│   │   ├── db/                     # PostgreSQL/SQLite session pool & canonical schema
│   │   ├── domain/                 # Double-entry ledger, universal integrations registry, orders, products, reports, roles
│   │   ├── lib/                    # Security/encryption, Shopify client, couriers, money helpers, scheduler
│   │   └── whatsapp/               # WhatsApp Cloud parser & confirmation state machine
│   ├── scripts/                    # Database migration & ledger backfill scripts
│   ├── tests/                      # 34 pytest suites covering ledger, security, webhooks & integrations
│   ├── Dockerfile                  # Backend container image
│   ├── pyproject.toml              # Python project metadata
│   ├── requirements.txt            # Production Python dependencies
│   ├── requirements-dev.txt        # CI/dev dependencies (pytest, pytest-asyncio, ruff)
│   └── run_backend.py              # Uvicorn server entrypoint
├── frontend/                       # Next.js 15 App Router frontend (TypeScript + Tailwind CSS)
│   ├── src/
│   │   ├── app/                    # Routes (/, /login, /signup, /dashboard, robots.ts, sitemap.ts)
│   │   ├── components/             # Workspace views, Bento charts, UniversalConnectorModal, UI primitives (src/components/ui/)
│   │   ├── lib/                    # Typed API client, currency formatting & theme context
│   │   ├── sections/               # Landing showcase sections
│   │   └── types/                  # Shared TypeScript interfaces
│   ├── tests/smoke.test.js         # Structure, CSV sanitization, money formatting & lint hygiene checks
│   ├── components.json             # shadcn/UI component configuration
│   ├── Dockerfile                  # Multi-stage Next.js container build
│   ├── next.config.ts              # Next.js config & backend /api proxy rewrites
│   └── package.json                # Frontend workspace dependencies
├── supabase/                       # Supabase PostgreSQL project config & schema
│   ├── migrations/                 # Versioned SQL migrations
│   ├── config.jsonc                # Supabase CLI project configuration
│   ├── schema.sql                  # Canonical PostgreSQL schema
│   └── seed.sql                    # Sample seed records
├── docs/                           # Architecture notes, test infrastructure & WhatsApp guide
├── docker-compose.yml              # Multi-service local container setup
├── vercel.json                     # Vercel fullstack routing configuration
├── package.json                    # Monorepo root workspace scripts
├── .env.example                    # Environment configuration template
├── LICENSE                         # Repository license
├── SECURITY.md                     # Security disclosure policy
└── CONTRIBUTING.md                 # Contribution guidelines
```

---

## Quickstart (Local Development)

### 1. Prerequisites
- **Python 3.11+**
- **Node.js 20+** and **npm**
- Optional: **Docker** (for containerized local stack) or **Supabase PostgreSQL** project

### 2. Environment Setup
Copy the environment template to `.env` and fill in your values (for production, set `DATABASE_URL` and `TOKEN_ENCRYPTION_KEY`; when unset locally, Clearbook falls back cleanly to SQLite):
```bash
cp .env.example .env
```

Install dependencies:
```bash
npm install
pip install -r backend/requirements-dev.txt
```

### 3. Run Locally
```bash
# Terminal 1 — Start FastAPI backend (http://127.0.0.1:8000)
npm run dev:backend

# Terminal 2 — Start Next.js frontend (http://localhost:3000)
npm run dev:frontend
```

Or run both services via Docker Compose:
```bash
docker compose up --build
```

---

## Testing & CI Checks

All checks mirror `.github/workflows/ci.yml`:

```bash
# Backend lint (syntax & undefined names)
ruff check backend/ --select E9,F63,F7,F82

# Full backend suite (uses isolated in-memory DB fixtures)
pytest backend/tests/ -v

# Frontend TypeScript, ESLint, smoke tests & production build
node frontend/node_modules/typescript/bin/tsc --noEmit -p frontend/tsconfig.json
npm run lint:frontend
npm run test:frontend
npm run build:frontend
```

---

## Core Architecture Guarantees

1. **Strict Double-Entry Integrity:** Every ledger posting validates `SUM(amount) == 0` across debit and credit legs.
2. **Encrypted Integration Secrets:** Storefront, courier, payment gateway, ad, and ERP tokens are encrypted at rest (`enc:v1:`) using `TOKEN_ENCRYPTION_KEY` and masked in all read responses (`has_secrets` booleans only).
3. **Immutable Purchase Cost History:** Historical unit costs are preserved by effective timestamp; retroactive profit recalculation is prevented.
4. **Multi-Tenant Isolation:** Every business table scopes queries by `merchant_id`, reinforced by role checks on sensitive routes and financial exports.
5. **Accrual-to-Cash Settlement & Discrepancy Quarantine:** Carrier COD remittances, delivery deductions, unmatched uploads, and unpriced SKUs are reconciled or isolated to **Needs attention** rather than corrupting net profit.
