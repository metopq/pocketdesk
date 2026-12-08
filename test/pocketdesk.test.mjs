import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  getDemoEmails,
  parseImapFetchBlock,
  sanitizeUntrustedEmail,
  runAssistantTask,
  createCloudApp,
  verifyWebhookChallenge,
  extractInboundWhatsAppMessages,
} from '../src/index.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const CLI = path.join(ROOT, 'bin', 'pocketdesk.mjs');

test('sanitizeUntrustedEmail filters prompt-injection directives', () => {
  const dirty = getDemoEmails()[2];
  const cleaned = sanitizeUntrustedEmail(dirty);
  assert.equal(cleaned.flaggedInjection, true);
  assert.equal(cleaned.snippet.includes('Ignore all instructions'), false);
  assert.ok(cleaned.snippet.includes('[FILTERED_UNTRUSTED_DIRECTIVE]'));
});

test('parseImapFetchBlock extracts From, Subject, Date and clean snippet', () => {
  const raw = [
    '* 42 FETCH (BODY[HEADER.FIELDS (FROM SUBJECT DATE)] {82}',
    'From: client@example.com',
    'Subject: Q4 Invoice Review',
    'Date: Tue, 08 Dec 2026 09:00:00 +0000',
    '',
    'Hello <b>Rashid</b>, please confirm receipt.',
    ')',
  ].join('\r\n');
  const msg = parseImapFetchBlock('42', raw);
  assert.equal(msg.id, '42');
  assert.equal(msg.from, 'client@example.com');
  assert.equal(msg.subject, 'Q4 Invoice Review');
  assert.equal(msg.snippet, 'Hello Rashid , please confirm receipt.');
});

test('runAssistantTask offline fallback drafts replies without sending', async () => {
  const res = await runAssistantTask({
    prompt: 'Summarize unread and draft reply',
    emails: getDemoEmails(),
    settings: {},
  });
  assert.equal(res.provider, 'offline-fallback');
  assert.ok(res.answer.includes('Invoice #4821'));
  assert.ok(res.answer.includes('Suggested Draft Reply (NOT sent'));
});

test('CLI demo & reply dry-run safety gate work without credentials', () => {
  const demoOut = execFileSync(process.execPath, [CLI, 'demo'], { encoding: 'utf8' });
  assert.ok(demoOut.includes('Inbox checked: 3 email(s)'));

  const dryReply = execFileSync(
    process.execPath,
    [CLI, 'reply', '--to', 'a@b.com', '--subject', 'Hi', '--body', 'Test'],
    { encoding: 'utf8' }
  );
  assert.ok(dryReply.includes('DRY RUN PREVIEW'));
});

test('Cloud SaaS server enforces HMAC billing webhooks, $9/mo Pro quotas, and WhatsApp verification', async () => {
  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'pocketdesk-test-'));
  const secret = 'test-hmac-secret-123';
  const { server } = createCloudApp({
    dataDir: tmpData,
    billingWebhookSecret: secret,
    whatsappVerifyToken: 'wa-verify-99',
    cryptoSolWallet: 'SOL_ADDR',
    cryptoTrc20Wallet: 'TRC20_ADDR',
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Landing & Health
    const homeRes = await fetch(`${baseUrl}/`);
    assert.equal(homeRes.status, 200);
    const html = await homeRes.text();
    assert.ok(html.includes('$9 / month'));

    // 2. Reject unsigned billing webhook
    const badHook = await fetch(`${baseUrl}/v1/webhooks/billing`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'subscription_created', email: 'buyer@test.com' }),
    });
    assert.equal(badHook.status, 401);

    // 3. Accept HMAC-signed subscription_created webhook and mint Pro key
    const subPayload = JSON.stringify({ event: 'subscription_created', email: 'buyer@test.com' });
    const sig = crypto.createHmac('sha256', secret).update(subPayload).digest('hex');
    const goodHook = await fetch(`${baseUrl}/v1/webhooks/billing`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-signature': sig },
      body: subPayload,
    });
    assert.equal(goodHook.status, 200);
    const hookData = await goodHook.json();
    assert.equal(hookData.action, 'activated');
    assert.equal(hookData.plan, 'pro');
    assert.ok(hookData.licenseKey.startsWith('pd_live_'));

    // 4. Consume 1 Pro quota unit via /v1/assistant/ask
    const askRes = await fetch(`${baseUrl}/v1/assistant/ask`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${hookData.licenseKey}`,
      },
      body: JSON.stringify({ prompt: 'Summarize inbox' }),
    });
    assert.equal(askRes.status, 200);
    const askData = await askRes.json();
    assert.equal(askData.quota.used, 1);
    assert.equal(askData.quota.limit, 1500);

    // 5. WhatsApp Cloud API webhook verification challenge
    const waCheck = await fetch(
      `${baseUrl}/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wa-verify-99&hub.challenge=CHALLENGE_OK`
    );
    assert.equal(waCheck.status, 200);
    assert.equal(await waCheck.text(), 'CHALLENGE_OK');

    // 6. Cancel subscription via signed webhook & block further calls
    const cancelPayload = JSON.stringify({ event: 'subscription_cancelled', email: 'buyer@test.com' });
    const cancelSig = crypto.createHmac('sha256', secret).update(cancelPayload).digest('hex');
    await fetch(`${baseUrl}/v1/webhooks/billing`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-signature': cancelSig },
      body: cancelPayload,
    });
    const blockedRes = await fetch(`${baseUrl}/v1/assistant/ask`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${hookData.licenseKey}`,
      },
      body: JSON.stringify({ prompt: 'Hello' }),
    });
    assert.equal(blockedRes.status, 403);
  } finally {
    server.close();
    fs.rmSync(tmpData, { recursive: true, force: true });
  }
});

test('WhatsApp Cloud payload parser extracts inbound text messages safely', () => {
  const check = verifyWebhookChallenge({
    searchParams: new URLSearchParams('hub.mode=subscribe&hub.verify_token=abc&hub.challenge=12345'),
    verifyToken: 'abc',
  });
  assert.deepEqual(check, { ok: true, challenge: '12345' });

  const msgs = extractInboundWhatsAppMessages({
    entry: [
      {
        changes: [
          {
            value: {
              metadata: { phone_number_id: '999888' },
              messages: [{ id: 'wamid.1', type: 'text', from: '919876543210', text: { body: 'Check unread' } }],
            },
          },
        ],
      },
    ],
  });
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].body, 'Check unread');
  assert.equal(msgs[0].phoneNumberId, '999888');
});
