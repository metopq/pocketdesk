import crypto from 'node:crypto';
import http from 'node:http';
import { getDemoEmails, fetchGmailMessages } from '../gmail/imap-client.mjs';
import { runAssistantTask } from '../ai/assistant.mjs';
import {
  extractInboundWhatsAppMessages,
  sendWhatsAppText,
  verifyWebhookChallenge,
} from '../channels/whatsapp-cloud.mjs';
import { LicenseStore, PLAN_LIMITS, verifyHmacSignature } from './licenses.mjs';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function constantTimeMatch(a, b) {
  if (!a || !b) return false;
  const bufA = Buffer.from(String(a), 'utf8');
  const bufB = Buffer.from(String(b), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function renderLandingHtml(settings) {
  const trc20 = settings.cryptoTrc20Wallet || 'THop3BM8Zz9tJFdLm6wrq3PSVQbcF3Zkyf';
  const sol = settings.cryptoSolWallet || '4wRauQXshS9m4Q1hnWRp57HP6A3di12vGLZ3hfwsrH8Q';
  const btc = settings.cryptoBtcWallet || '1EL2AEqxj5YUsRkDSZfdwHayQ3uKpnBCnJ';
  const eth = settings.cryptoEthWallet || '0xe22f846b0a26cdaf66d08e99e5fb9a05ebf7684e';
  const checkout = settings.stripeCheckoutUrl || '#crypto-pay';
  const geminiModel = settings.geminiModel || 'gemini-2.5-flash';
  const openaiModel = settings.openaiModel || 'gpt-4o-mini';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>PocketDesk AI — Termux, Gmail &amp; Messaging Assistant ($9/mo)</title>
  <style>
    * { box-sizing: border-box; }
    html { background: #090d16; min-height: 100%; }
    body { font-family: "Segoe UI", system-ui, sans-serif; background: radial-gradient(circle at top left, #172554, #090d16 60%); background-attachment: fixed; color: #f8fafc; margin: 0; padding: 36px 20px; min-height: 100vh; }
    .wrap { max-width: 960px; margin: 0 auto; }
    .badge { display: inline-block; padding: 5px 12px; border-radius: 999px; background: rgba(56, 189, 248, 0.14); border: 1px solid rgba(56, 189, 248, 0.35); color: #7dd3fc; font-size: 13px; font-weight: 700; }
    h1 { font-size: 2.5rem; margin: 12px 0 8px; letter-spacing: -0.6px; }
    p.lead { color: #cbd5e1; font-size: 1.08rem; line-height: 1.5; max-width: 740px; }
    pre { background: #020617; border: 1px solid #1e293b; padding: 14px 18px; border-radius: 10px; overflow-x: auto; color: #6ee7b7; font-size: 13.5px; }
    .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 20px; margin-top: 24px; }
    .card { background: rgba(15, 23, 42, 0.92); border: 1px solid #334155; border-radius: 14px; padding: 22px; }
    .card.pro { border-color: #38bdf8; box-shadow: 0 12px 32px rgba(14, 165, 233, 0.14); }
    .card.active-card { border-color: #10b981; background: rgba(6, 78, 59, 0.22); margin-top: 18px; display: none; }
    .price { font-size: 2rem; font-weight: 800; color: #38bdf8; margin: 6px 0 12px; }
    ul { padding-left: 18px; color: #cbd5e1; line-height: 1.65; }
    .wallet-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(360px, 1fr)); gap: 12px; margin-top: 14px; }
    .wallet { background: #020617; border: 1px solid #1e293b; border-radius: 10px; padding: 12px 14px; }
    .wallet label { display: block; font-size: 12px; font-weight: 700; color: #38bdf8; margin-bottom: 4px; text-transform: uppercase; }
    .wallet code { font-size: 12.5px; color: #e2e8f0; word-break: break-all; }
    .form-row { display: grid; grid-template-columns: 1fr 180px 1.2fr auto; gap: 10px; margin-top: 16px; }
    @media (max-width: 720px) { .form-row { grid-template-columns: 1fr; } }
    input, select { padding: 10px 12px; border-radius: 8px; border: 1px solid #334155; background: #020617; color: #f8fafc; font-size: 14px; }
    button, .btn { padding: 10px 18px; background: #2563eb; color: #fff; border: none; border-radius: 8px; font-weight: 700; cursor: pointer; text-decoration: none; display: inline-block; }
    button.green-btn { background: #059669; }
    .status-pill { display: inline-block; padding: 4px 10px; border-radius: 999px; background: rgba(16, 185, 129, 0.18); color: #6ee7b7; border: 1px solid rgba(16, 185, 129, 0.4); font-size: 12px; font-weight: 700; }
    .key-box { background: #020617; border: 1px solid #10b981; padding: 12px 14px; border-radius: 10px; margin: 12px 0; font-family: "Cascadia Code", Consolas, monospace; font-size: 14px; color: #6ee7b7; word-break: break-all; }
    #claim-status { margin-top: 10px; font-size: 13.5px; color: #6ee7b7; }
    #live-answer { white-space: pre-wrap; font-family: "Cascadia Code", Consolas, monospace; font-size: 13px; background: #020617; border: 1px solid #1e293b; border-radius: 10px; padding: 14px; color: #e2e8f0; margin-top: 12px; display: none; }
  </style>
</head>
<body>
  <div class="wrap">
    <span class="badge">Termux CLI + Cloud AI SaaS &bull; Active Models: ${escapeHtml(geminiModel)} / ${escapeHtml(openaiModel)} (Continuously Upgraded)</span>
    <h1>PocketDesk AI</h1>
    <p class="lead">Manage your Gmail, Telegram Bot, and official WhatsApp Cloud API workflows directly from Termux or chat. Models are upgraded continuously server-side with zero client reinstall required.</p>
    <pre>pkg install -y nodejs-lts git &amp;&amp; git clone https://github.com/metopq/pocketdesk.git &amp;&amp; node pocketdesk/bin/pocketdesk.mjs demo</pre>

    <div id="active-key-panel" class="card active-card">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
        <span class="status-pill" id="active-pill">PAYMENT VERIFIED &bull; 1-MONTH PRO KEY ACTIVE</span>
        <span style="font-size:13px;color:#cbd5e1;" id="active-meta"></span>
      </div>
      <div class="key-box" id="active-key-display"></div>
      <p style="font-size:13.5px;color:#cbd5e1;margin:0 0 10px;">Use in Termux: <code id="termux-cmd"></code></p>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
        <input id="test-prompt" type="text" value="Summarize my inbox and draft a reply to the invoice" style="flex:1;min-width:260px;" />
        <button id="test-run-btn" type="button" class="green-btn">Run Live Pro Test</button>
      </div>
      <div id="live-answer"></div>
    </div>

    <div class="cards">
      <div class="card">
        <h3>Open-Source CLI</h3>
        <div class="price">$0</div>
        <ul>
          <li>Full Termux CLI &amp; local Gmail App Password IMAP/SMTP</li>
          <li>Prompt-injection sanitizer &amp; dry-run reply safety gate</li>
          <li>Bring-Your-Own AI Key (Gemini / OpenAI)</li>
          <li>${PLAN_LIMITS.free.monthlyActions} hosted cloud actions / month</li>
        </ul>
      </div>
      <div class="card pro">
        <h3>Pro Cloud Pass (1 Month)</h3>
        <div class="price">$9 <span style="font-size:1rem;color:#94a3b8;font-weight:500;">/ 30 days</span></div>
        <ul>
          <li>30-day activated <code>pd_live_...</code> license key</li>
          <li>${PLAN_LIMITS.pro.monthlyActions} AI actions / month (<strong>${escapeHtml(geminiModel)}</strong> &amp; <strong>${escapeHtml(openaiModel)}</strong>)</li>
          <li>24/7 Telegram &amp; Official WhatsApp Cloud API webhooks</li>
          <li>Automatic rolling AI model upgrades included</li>
        </ul>
        <a class="btn" href="${escapeHtml(checkout)}">Get 1-Month Pro Key ($9)</a>
      </div>
    </div>

    <div id="crypto-pay" class="card" style="margin-top:22px;">
      <h3 style="margin-top:0;">1. Pay $9 in Crypto &rarr; 2. Claim &amp; Activate 1-Month (30-Day) Key</h3>
      <p style="color:#94a3b8;font-size:14px;margin:4px 0 10px;">Send <strong>$9 USD equivalent</strong> to any wallet below, then submit your email &amp; TxHash (or paste an existing TxHash to retrieve your active key):</p>
      <div class="wallet-grid">
        <div class="wallet"><label>USDT (TRC-20)</label><code>${escapeHtml(trc20)}</code></div>
        <div class="wallet"><label>Solana (SOL)</label><code>${escapeHtml(sol)}</code></div>
        <div class="wallet"><label>Bitcoin (BTC)</label><code>${escapeHtml(btc)}</code></div>
        <div class="wallet"><label>Ethereum (ETH)</label><code>${escapeHtml(eth)}</code></div>
      </div>

      <form id="claim-form" class="form-row">
        <input id="email" type="email" placeholder="Your email (for key)" required />
        <select id="network">
          <option value="TRC20_USDT">USDT (TRC-20)</option>
          <option value="SOL">Solana (SOL)</option>
          <option value="BTC">Bitcoin (BTC)</option>
          <option value="ETH">Ethereum (ETH)</option>
        </select>
        <input id="txHash" type="text" placeholder="Paste Transaction Hash (TxID)" required minlength="16" />
        <button type="submit">Claim 1-Month Key</button>
      </form>
      <div id="claim-status"></div>
    </div>
  </div>
  <script>
    async function loadTxStatus(txHash, autoTest) {
      const res = await fetch('/v1/payments/crypto/status?txHash=' + encodeURIComponent(txHash));
      if (!res.ok) return;
      const st = await res.json();
      const statusEl = document.getElementById('claim-status');
      if (st.status === 'approved' && st.licenseKey) {
        const panel = document.getElementById('active-key-panel');
        panel.style.display = 'block';
        document.getElementById('active-key-display').textContent = 'License Key: ' + st.licenseKey;
        document.getElementById('active-meta').textContent = 'Plan: Pro ($9/mo) | Expires: ' + (st.expiresAt || '').slice(0, 10);
        document.getElementById('termux-cmd').textContent = 'POCKETDESK_LICENSE_KEY="' + st.licenseKey + '" pocketdesk digest --unread';
        window.__activeKey = st.licenseKey;
        statusEl.textContent = 'Approved! Your 1-month Pro key is active above.';
        if (autoTest) {
          await runLiveTest();
        }
      } else {
        statusEl.textContent = 'Payment claim status: ' + st.status + ' (' + st.network + ')';
      }
    }

    async function runLiveTest() {
      if (!window.__activeKey) return;
      const ansEl = document.getElementById('live-answer');
      const prompt = document.getElementById('test-prompt').value.trim();
      const res = await fetch('/v1/assistant/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + window.__activeKey },
        body: JSON.stringify({ prompt }),
      });
      const data = await res.json();
      ansEl.style.display = 'block';
      if (res.ok) {
        ansEl.textContent = '[Quota used: ' + data.quota.used + '/' + data.quota.limit + ' | Engine: ' + data.provider + ']\\n\\n' + data.answer;
      } else {
        ansEl.textContent = 'Error: ' + (data.error || 'Failed');
      }
    }

    document.getElementById('test-run-btn')?.addEventListener('click', runLiveTest);
    document.getElementById('claim-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const statusEl = document.getElementById('claim-status');
      const email = document.getElementById('email').value.trim();
      const network = document.getElementById('network').value;
      const txHash = document.getElementById('txHash').value.trim();
      const res = await fetch('/v1/payments/crypto/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, network, txHash }),
      });
      const data = await res.json();
      if (res.ok) {
        statusEl.textContent = 'Submitted! Tx recorded (' + data.status + '). Checking status...';
        await loadTxStatus(txHash, false);
      } else {
        statusEl.textContent = 'Notice: ' + (data.error || 'Failed') + ' — checking existing status...';
        await loadTxStatus(txHash, false);
      }
    });

    const params = new URLSearchParams(window.location.search);
    const qTx = params.get('txHash');
    if (qTx) {
      document.getElementById('txHash').value = qTx;
      loadTxStatus(qTx, params.get('autotest') === '1');
    }
  </script>
</body>
</html>`;
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 1_000_000) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload, null, 2));
}

export function createCloudApp(settings) {
  const licenses = new LicenseStore(settings.dataDir || './data');

  const wallets = Object.freeze({
    TRC20_USDT: settings.cryptoTrc20Wallet || 'THop3BM8Zz9tJFdLm6wrq3PSVQbcF3Zkyf',
    SOL: settings.cryptoSolWallet || '4wRauQXshS9m4Q1hnWRp57HP6A3di12vGLZ3hfwsrH8Q',
    BTC: settings.cryptoBtcWallet || '1EL2AEqxj5YUsRkDSZfdwHayQ3uKpnBCnJ',
    ETH: settings.cryptoEthWallet || '0xe22f846b0a26cdaf66d08e99e5fb9a05ebf7684e',
  });

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    try {
      if (req.method === 'GET' && reqUrl.pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(renderLandingHtml(settings));
        return;
      }

      if (req.method === 'GET' && reqUrl.pathname === '/health') {
        sendJson(res, 200, {
          ok: true,
          service: 'pocketdesk-cloud',
          plans: PLAN_LIMITS,
          wallets,
          models: {
            gemini: settings.geminiModel || 'gemini-2.5-flash',
            openaiCompatible: settings.openaiModel || 'gpt-4o-mini',
            continuousUpgrades: true,
          },
        });
        return;
      }

      if (req.method === 'GET' && reqUrl.pathname === '/v1/license/verify') {
        const auth = req.headers.authorization || '';
        const token = auth.replace(/^Bearer\s+/i, '').trim() || reqUrl.searchParams.get('key') || '';
        const rec = licenses.getLicense(token);
        if (!rec) {
          sendJson(res, 404, { valid: false, error: 'License not found' });
          return;
        }
        const expired = Boolean(rec.expiresAt && Date.parse(rec.expiresAt) <= Date.now());
        const limit = PLAN_LIMITS[rec.plan]?.monthlyActions ?? PLAN_LIMITS.free.monthlyActions;
        sendJson(res, 200, {
          valid: rec.status === 'active' && !expired,
          plan: rec.plan,
          status: expired ? 'expired' : rec.status,
          expiresAt: rec.expiresAt,
          usedThisPeriod: rec.usedThisPeriod,
          limit,
        });
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/v1/payments/crypto/claim') {
        const body = JSON.parse((await readRawBody(req)) || '{}');
        const claim = licenses.submitCryptoClaim({
          email: body.email,
          network: body.network,
          txHash: body.txHash,
          amountUsd: body.amountUsd || 9,
        });
        sendJson(res, 202, {
          ok: true,
          status: claim.status,
          network: claim.network,
          payToWallet: wallets[claim.network],
          txHash: claim.txHash,
        });
        return;
      }

      if (req.method === 'GET' && reqUrl.pathname === '/v1/payments/crypto/status') {
        const txHash = reqUrl.searchParams.get('txHash') || '';
        const claim = licenses.listClaims().find((c) => c.txHash === txHash);
        if (!claim) {
          sendJson(res, 404, { error: 'Claim not found' });
          return;
        }
        sendJson(res, 200, {
          txHash: claim.txHash,
          network: claim.network,
          status: claim.status,
          licenseKey: claim.licenseKey,
          expiresAt: claim.licenseKey ? licenses.getLicense(claim.licenseKey)?.expiresAt : null,
        });
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/v1/admin/crypto/approve') {
        const adminHeader =
          req.headers['x-admin-secret'] ||
          String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
        if (!settings.adminSecret || !constantTimeMatch(adminHeader, settings.adminSecret)) {
          sendJson(res, 401, { error: 'Unauthorized admin request' });
          return;
        }
        const body = JSON.parse((await readRawBody(req)) || '{}');
        const approved = licenses.approveCryptoClaim({
          txHash: body.txHash,
          durationDays: Number(body.durationDays || 30),
        });
        sendJson(res, 200, {
          ok: true,
          licenseKey: approved.license.key,
          expiresAt: approved.license.expiresAt,
          plan: approved.license.plan,
        });
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/v1/webhooks/billing') {
        const raw = await readRawBody(req);
        if (settings.billingWebhookSecret) {
          const sig = req.headers['x-signature'] || req.headers['x-hub-signature-256'] || '';
          if (!verifyHmacSignature({ rawBody: raw, signatureHeader: sig, secret: settings.billingWebhookSecret })) {
            sendJson(res, 401, { error: 'Invalid webhook signature' });
            return;
          }
        }
        const evt = JSON.parse(raw || '{}');
        const eventType = String(evt.event || evt.meta?.event_name || evt.payment_status || '');
        const email = evt.email || evt.order_description || evt.data?.attributes?.user_email || '';
        if (!email) {
          sendJson(res, 400, { error: 'Missing customer email' });
          return;
        }

        if (/cancel|expire|refund|failed/i.test(eventType)) {
          const updated = licenses.setStatusByEmail({ email, status: 'cancelled' });
          sendJson(res, 200, { ok: true, action: 'cancelled', count: updated.length });
          return;
        }

        const record = licenses.issueLicense({ email, plan: 'pro', status: 'active', durationDays: 30 });
        sendJson(res, 200, {
          ok: true,
          action: 'activated',
          licenseKey: record.key,
          plan: record.plan,
          expiresAt: record.expiresAt,
        });
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/v1/assistant/ask') {
        const auth = req.headers.authorization || '';
        const key = auth.replace(/^Bearer\s+/i, '').trim();
        const quota = licenses.checkAndConsumeQuota(key);
        if (!quota.ok) {
          sendJson(res, 403, { error: quota.reason });
          return;
        }

        const body = JSON.parse((await readRawBody(req)) || '{}');
        const prompt = String(body.prompt || 'Summarize my inbox.');
        const emails = Array.isArray(body.emails)
          ? body.emails
          : settings.gmailUser && settings.gmailAppPassword
            ? await fetchGmailMessages({
                gmailUser: settings.gmailUser,
                gmailAppPassword: settings.gmailAppPassword,
                limit: 8,
              })
            : getDemoEmails();

        const result = await runAssistantTask({ prompt, emails, settings });
        sendJson(res, 200, {
          ok: true,
          quota,
          provider: result.provider,
          answer: result.answer,
        });
        return;
      }

      if (req.method === 'GET' && reqUrl.pathname === '/webhooks/whatsapp') {
        const check = verifyWebhookChallenge({
          searchParams: reqUrl.searchParams,
          verifyToken: settings.whatsappVerifyToken,
        });
        if (check.ok) {
          res.writeHead(200, { 'Content-Type': 'text/plain' });
          res.end(check.challenge);
        } else {
          res.writeHead(403);
          res.end('Verification failed');
        }
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/webhooks/whatsapp') {
        const payload = JSON.parse((await readRawBody(req)) || '{}');
        const inbound = extractInboundWhatsAppMessages(payload);
        for (const msg of inbound) {
          const emails =
            settings.gmailUser && settings.gmailAppPassword
              ? await fetchGmailMessages({
                  gmailUser: settings.gmailUser,
                  gmailAppPassword: settings.gmailAppPassword,
                  limit: 6,
                })
              : getDemoEmails();
          const out = await runAssistantTask({ prompt: msg.body, emails, settings });
          if (settings.whatsappToken && (msg.phoneNumberId || settings.whatsappPhoneNumberId)) {
            await sendWhatsAppText({
              token: settings.whatsappToken,
              phoneNumberId: msg.phoneNumberId || settings.whatsappPhoneNumberId,
              to: msg.from,
              text: out.answer,
            });
          }
        }
        sendJson(res, 200, { received: inbound.length });
        return;
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
  });

  return { server, licenses, wallets };
}
