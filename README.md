# PocketDesk AI (`pocketdesk`)

[![CI](https://github.com/metopq/pocketdesk/actions/workflows/ci.yml/badge.svg)](https://github.com/metopq/pocketdesk/actions/workflows/ci.yml)
![Zero Runtime Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)
![Termux Ready](https://img.shields.io/badge/Termux-Android-blue)
![License: MIT](https://img.shields.io/badge/license-MIT-informational)

**Live Website & `$9` Crypto License Portal (Free Forever on GitHub Pages):** https://metopq.github.io/pocketdesk/

**Termux-first AI personal executive assistant for managing your own Gmail, Telegram Bot, and official WhatsApp Cloud API workflows — packaged with a `$9/mo` SaaS backend.**

- **Zero third-party runtime dependencies**: pure Node.js (`>=18`) TLS IMAP/SMTP, HTTP server, Gemini/OpenAI API client, and webhook security checks — installs fast in Android **Termux**.
- **Prompt-injection protection**: strips untrusted control directives found inside external emails before sending context to an LLM, and enforces an explicit `--confirm` safety gate before sending replies.
- **Stage 1 Low-Cost Architecture (`~$0–$15` startup)**:
  - Uses Gmail App Passwords (IMAP/SMTP) or local device OAuth to avoid Google's `$500–$1,000/yr` CASA server audit until you scale past 100 Google OAuth users.
  - Uses **Telegram Bot API** (`$0`) and official **Meta WhatsApp Business Cloud API** (zero unofficial scraping or account ban risk).
  - Ready-to-deploy `$9/mo` (30-day) subscription backend supporting **BTC, ETH, SOL, TRC-20 USDT** claims, HMAC billing webhooks (NOWPayments / LemonSqueezy / Stripe), and monthly action quota metering (`30` Free vs `1,500` Pro).

## Screenshots

### Termux CLI Demo & 1-Month Key Issuance
![PocketDesk Termux CLI Demo](docs/cli-demo-preview.png)

### `$9 / 30-Day` Cloud Portal & Crypto Checkout
![PocketDesk $9/mo SaaS Portal](docs/saas-checkout-preview.png)

### How It Looks After Payment & Live Pro Working
![PocketDesk After Payment and Working](docs/after-payment-working.png)

---

## AI Models Included (Continuously Upgraded)

Subscribers get bundled monthly AI quota (`1,500` Pro actions / 30 days) powered by leading production models configured server-side — **we continuously upgrade the underlying models automatically without requiring users to update Termux**:

| Tier | Models Active Now | Upgrade Policy |
| :--- | :--- | :--- |
| **Pro Cloud Pass (`$9 / 30 days`)** | `gemini-2.5-flash` / `gpt-4o-mini` | **Rolling server-side upgrades** to newer flagship Gemini & OpenAI models at no extra cost |
| **Open-Source CLI (`$0`)** | Bring Your Own Key (Gemini / OpenAI-compatible) | Configure any model in `.env` or `~/.pocketdesk/config.json` |

*(Inspect active server models live anytime at `GET /health`.)*

---

## How to Start a `$9/mo` Subscription & Get Your 1-Month Key

### For Subscribers
1. **Pay `$9 USD` equivalent** to any wallet listed on the portal (`GET /`):
   - **USDT (TRC-20):** `THop3BM8Zz9tJFdLm6wrq3PSVQbcF3Zkyf`
   - **Solana (SOL):** `4wRauQXshS9m4Q1hnWRp57HP6A3di12vGLZ3hfwsrH8Q`
   - **Bitcoin (BTC):** `1EL2AEqxj5YUsRkDSZfdwHayQ3uKpnBCnJ`
   - **Ethereum (ETH):** `0xe22f846b0a26cdaf66d08e99e5fb9a05ebf7684e`
2. **Submit Claim on the Portal (`GET /`):** Enter your **Email**, select the **Network**, paste your **Transaction Hash (`TxID`)**, and click **Claim 1-Month Key**.
3. **Retrieve Your Active Key:** Once confirmed (instantly via webhook or after owner approval), reload `/?txHash=<YOUR_TXHASH>` or check `/v1/payments/crypto/status?txHash=<YOUR_TXHASH>` to reveal your **`pd_live_...`** 30-day key and click **Run Live Pro Test**.
4. **Use in Termux:**
   ```bash
   export POCKETDESK_LICENSE_KEY="pd_live_your_key_here"
   pocketdesk digest --unread
   ```

---

## Termux Quick Start (Free Open-Source CLI)

```bash
pkg update -y && pkg install -y nodejs-lts
git clone https://github.com/metopq/pocketdesk.git
cd pocketdesk

# Try offline demo immediately (no keys needed)
node ./bin/pocketdesk.mjs demo

# Interactive setup for Gmail App Password, Gemini/OpenAI key & Telegram
node ./bin/pocketdesk.mjs setup
```

### Daily Commands

```bash
# Interactive conversational AI (talk, summarize, draft messages, check phone)
node ./bin/pocketdesk.mjs chat

# Write a custom message or reply
node ./bin/pocketdesk.mjs write "polite WhatsApp message saying I will ship tonight"

# Control Android Termux:API phone utilities safely
node ./bin/pocketdesk.mjs phone battery
node ./bin/pocketdesk.mjs phone notifications
node ./bin/pocketdesk.mjs phone speak "You have 2 unread emails"
node ./bin/pocketdesk.mjs phone sms --to "+919876543210" --body "Confirmed" --confirm

# Summarize latest unread emails
pocketdesk digest --unread

# Summarize & push directly to your Telegram chat
pocketdesk digest --unread --send

# Ask anything across your recent inbox
pocketdesk ask "find invoice due dates and draft a reply"

# Preview email reply safely (add --confirm only after checking preview)
pocketdesk reply --to "billing@example.com" --subject "Re: Invoice" --body "Confirmed!" --confirm

# Start 24/7 Telegram assistant inside Termux
termux-wake-lock && pocketdesk bot
```

---

## Run the `$9/mo` Cloud SaaS Backend

```bash
cp .env.example .env
# Edit BILLING_WEBHOOK_SECRET, GEMINI_API_KEY / OPENAI_API_KEY, and WHATSAPP_* tokens
node ./bin/pocketdesk.mjs server --port 8787
```

### Endpoints & 1-Month Crypto Payment Flow
- `GET /` — Clean landing & `$9 / 30-day` checkout page displaying **USDT (TRC-20)**, **SOL**, **BTC**, and **ETH** wallets + TxID claim form
- `GET /health` — Service health, plan limits & active payment wallets
- `POST /v1/payments/crypto/claim` — Customer submits `{ email, network, txHash }` (anti-replay protected, saved as `pending_review`)
- `POST /v1/admin/crypto/approve` — Protected by `POCKETDESK_ADMIN_SECRET`; activates a **30-day (`1-month`) `pd_live_...` key**
- `GET /v1/payments/crypto/status?txHash=...` — Customer checks approval & fetches their active 1-month key
- `POST /v1/webhooks/billing` — HMAC-SHA256 verified webhook for fully automatic instant **30-day** keys via NOWPayments / Coinbase Commerce / LemonSqueezy / Stripe
- `GET /v1/license/verify` — Validates subscriber license key, 30-day expiration & remaining monthly quota
- `POST /v1/assistant/ask` — Metered Pro assistant endpoint
- `GET & POST /webhooks/whatsapp` — Official Meta WhatsApp Business Cloud API webhook handler

### Issuing or Approving 1-Month Keys via CLI
```bash
# Issue a 30-day key immediately after verifying a wallet payment
node ./bin/pocketdesk.mjs license issue --email customer@example.com --days 30

# Review submitted crypto payment claims and approve by TxHash
node ./bin/pocketdesk.mjs license claims
node ./bin/pocketdesk.mjs license approve --tx <txHash> --days 30
```

---

## Support & Donations

If `pocketdesk` helps automate your inbox and Termux workflows, you can support ongoing development directly via crypto:

| Network / Asset | Address |
| :--- | :--- |
| **USDT (TRC-20)** | `THop3BM8Zz9tJFdLm6wrq3PSVQbcF3Zkyf` |
| **Solana (SOL)** | `4wRauQXshS9m4Q1hnWRp57HP6A3di12vGLZ3hfwsrH8Q` |
| **Bitcoin (BTC)** | `1EL2AEqxj5YUsRkDSZfdwHayQ3uKpnBCnJ` |
| **Ethereum (ETH)** | `0xe22f846b0a26cdaf66d08e99e5fb9a05ebf7684e` |
