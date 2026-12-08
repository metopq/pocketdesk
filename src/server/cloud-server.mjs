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

function renderLandingHtml(settings) {
  const checkout = settings.stripeCheckoutUrl || '#pricing';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>PocketDesk AI — Manage Gmail &amp; Messaging from Termux ($9/mo)</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #0b1120; color: #f8fafc; margin: 0; padding: 40px 20px; }
    .wrap { max-width: 820px; margin: 0 auto; }
    h1 { font-size: 2.3rem; margin-bottom: 10px; }
    p.lead { color: #cbd5e1; font-size: 1.1rem; line-height: 1.5; }
    .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 20px; margin-top: 28px; }
    .card { background: #111827; border: 1px solid #334155; border-radius: 12px; padding: 22px; }
    .price { font-size: 1.9rem; font-weight: 800; color: #38bdf8; margin: 8px 0; }
    pre { background: #020617; padding: 14px; border-radius: 8px; overflow-x: auto; color: #a5f3fc; }
    .btn { display: inline-block; margin-top: 12px; padding: 10px 18px; background: #2563eb; color: #fff; text-decoration: none; border-radius: 8px; font-weight: 600; }
    code { color: #7dd3fc; }
  </style>
</head>
<body>
  <div class="wrap">
    <h1>PocketDesk AI</h1>
    <p class="lead">Your personal Termux, Gmail, Telegram &amp; WhatsApp Cloud AI executive assistant. Read, summarize, ask anything, and draft replies — never auto-sends without confirmation.</p>
    <pre>pkg install nodejs-lts &amp;&amp; npx pocketdesk demo</pre>
    <div id="pricing" class="cards">
      <div class="card">
        <h3>Open-Source CLI (Free)</h3>
        <div class="price">$0</div>
        <ul>
          <li>Full Termux CLI &amp; local Gmail App Password IMAP/SMTP</li>
          <li>Bring-Your-Own AI Key (Gemini / OpenAI)</li>
          <li>${PLAN_LIMITS.free.monthlyActions} hosted cloud actions / month</li>
        </ul>
      </div>
      <div class="card">
        <h3>Cloud Pro</h3>
        <div class="price">$9 / month</div>
        <ul>
          <li>24/7 Telegram &amp; Official WhatsApp Cloud API webhooks</li>
          <li>Scheduled morning inbox briefings</li>
          <li>${PLAN_LIMITS.pro.monthlyActions} AI actions / month included</li>
        </ul>
        <a class="btn" href="${escapeHtml(checkout)}">Subscribe $9/mo</a>
        <p style="font-size:0.85rem;color:#94a3b8;margin-top:12px;">
          Crypto: SOL <code>${escapeHtml(settings.cryptoSolWallet)}</code><br/>
          TRC-20 USDT <code>${escapeHtml(settings.cryptoTrc20Wallet)}</code>
        </p>
      </div>
    </div>
  </div>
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

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    try {
      if (req.method === 'GET' && reqUrl.pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(renderLandingHtml(settings));
        return;
      }

      if (req.method === 'GET' && reqUrl.pathname === '/health') {
        sendJson(res, 200, { ok: true, service: 'pocketdesk-cloud', plans: PLAN_LIMITS });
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
        const limit = PLAN_LIMITS[rec.plan]?.monthlyActions ?? PLAN_LIMITS.free.monthlyActions;
        sendJson(res, 200, {
          valid: rec.status === 'active',
          plan: rec.plan,
          status: rec.status,
          usedThisPeriod: rec.usedThisPeriod,
          limit,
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
        const eventType = evt.event || evt.meta?.event_name || '';
        const email = evt.email || evt.data?.attributes?.user_email || '';
        if (!email) {
          sendJson(res, 400, { error: 'Missing customer email' });
          return;
        }

        if (eventType.includes('cancel') || eventType.includes('expire') || eventType.includes('refund')) {
          const updated = licenses.setStatusByEmail({ email, status: 'cancelled' });
          sendJson(res, 200, { ok: true, action: 'cancelled', count: updated.length });
          return;
        }

        const record = licenses.issueLicense({ email, plan: 'pro', status: 'active' });
        sendJson(res, 200, { ok: true, action: 'activated', licenseKey: record.key, plan: record.plan });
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

  return { server, licenses };
}
