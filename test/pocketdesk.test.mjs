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
  LicenseStore,
  sendPhoneSms,
  getPhoneBattery,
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

test('runAssistantTask handles greetings, custom message writing, replies, and summaries', async () => {
  const emails = getDemoEmails();
  const hiRes = await runAssistantTask({ prompt: 'hi what can you do', emails, settings: {} });
  assert.ok(hiRes.answer.includes('PocketDesk AI'));

  const writeRes = await runAssistantTask({
    prompt: 'write a WhatsApp message saying I am delivering the release tonight',
    emails,
    settings: {},
  });
  assert.ok(writeRes.answer.includes('Composed Message Draft'));

  const replyRes = await runAssistantTask({
    prompt: 'reply to the talent email say tomorrow 4pm works',
    emails,
    settings: {},
  });
  assert.ok(replyRes.answer.includes('Drafted Reply Ready'));

  const res = await runAssistantTask({
    prompt: 'Summarize unread emails',
    emails,
    settings: {},
  });
  assert.equal(res.provider, 'offline-fallback');
  assert.ok(res.answer.includes('Invoice #4821'));
});

test('phone bridge dry-run gates SMS send and handles missing Termux binaries gracefully', async () => {
  const drySms = await sendPhoneSms({ number: '+919876543210', text: 'On my way', confirm: false });
  assert.equal(drySms.sent, false);
  assert.equal(drySms.dryRun, true);

  const bat = await getPhoneBattery();
  assert.equal(typeof bat.available, 'boolean');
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

test('LicenseStore enforces 30-day (1-month) expiration accurately', () => {
  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'pocketdesk-exp-'));
  try {
    const store = new LicenseStore(tmpData);
    const lic = store.issueLicense({ email: 'user@example.com', plan: 'pro', durationDays: 30 });
    assert.ok(lic.expiresAt);

    // Simulate expired key by setting expiresAt in the past
    store.data.keys[lic.key].expiresAt = new Date(Date.now() - 60_000).toISOString();
    const expiredCheck = store.checkAndConsumeQuota(lic.key);
    assert.equal(expiredCheck.ok, false);
    assert.ok(expiredCheck.reason.includes('expired'));
  } finally {
    fs.rmSync(tmpData, { recursive: true, force: true });
  }
});

test('Cloud SaaS server displays all 4 crypto wallets, handles 1-month crypto claims, HMAC webhooks & WhatsApp', async () => {
  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'pocketdesk-test-'));
  const secret = 'test-hmac-secret-123';
  const adminSecret = 'admin-secret-999';
  const { server } = createCloudApp({
    dataDir: tmpData,
    billingWebhookSecret: secret,
    adminSecret,
    whatsappVerifyToken: 'wa-verify-99',
    cryptoTrc20Wallet: 'THop3BM8Zz9tJFdLm6wrq3PSVQbcF3Zkyf',
    cryptoSolWallet: '4wRauQXshS9m4Q1hnWRp57HP6A3di12vGLZ3hfwsrH8Q',
    cryptoBtcWallet: '1EL2AEqxj5YUsRkDSZfdwHayQ3uKpnBCnJ',
    cryptoEthWallet: '0xe22f846b0a26cdaf66d08e99e5fb9a05ebf7684e',
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Landing shows all 4 crypto addresses, model lineup & $9 / 30 days
    const homeRes = await fetch(`${baseUrl}/`);
    assert.equal(homeRes.status, 200);
    const html = await homeRes.text();
    for (const expected of [
      'THop3BM8Zz9tJFdLm6wrq3PSVQbcF3Zkyf',
      '4wRauQXshS9m4Q1hnWRp57HP6A3di12vGLZ3hfwsrH8Q',
      '1EL2AEqxj5YUsRkDSZfdwHayQ3uKpnBCnJ',
      '0xe22f846b0a26cdaf66d08e99e5fb9a05ebf7684e',
      'gemini-2.5-flash',
      'gpt-4o-mini',
    ]) {
      assert.ok(html.includes(expected), `Landing page missing expected item: ${expected}`);
    }

    const healthRes = await fetch(`${baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.models.continuousUpgrades, true);

    // 2. Customer submits crypto payment claim (anti-replay & pending review)
    const txHash = '0xabc123def45678901234567890abcdef1234';
    const claimRes = await fetch(`${baseUrl}/v1/payments/crypto/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'crypto-buyer@test.com', network: 'ETH', txHash }),
    });
    assert.equal(claimRes.status, 202);

    // Duplicate TxID rejected
    const replayRes = await fetch(`${baseUrl}/v1/payments/crypto/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'other@test.com', network: 'ETH', txHash }),
    });
    assert.equal(replayRes.status, 500);

    // Unauthorized admin approve rejected
    const unauthApprove = await fetch(`${baseUrl}/v1/admin/crypto/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ txHash }),
    });
    assert.equal(unauthApprove.status, 401);

    // Authorized admin approves -> issues 30-day key retrievable via status endpoint
    const approveRes = await fetch(`${baseUrl}/v1/admin/crypto/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-secret': adminSecret },
      body: JSON.stringify({ txHash, durationDays: 30 }),
    });
    assert.equal(approveRes.status, 200);
    const approved = await approveRes.json();
    assert.ok(approved.licenseKey.startsWith('pd_live_'));
    assert.ok(approved.expiresAt);

    const statusRes = await fetch(`${baseUrl}/v1/payments/crypto/status?txHash=${encodeURIComponent(txHash)}`);
    assert.equal(statusRes.status, 200);
    const statusData = await statusRes.json();
    assert.equal(statusData.status, 'approved');
    assert.equal(statusData.licenseKey, approved.licenseKey);

    // 3. Reject unsigned billing webhook
    const badHook = await fetch(`${baseUrl}/v1/webhooks/billing`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'subscription_created', email: 'buyer@test.com' }),
    });
    assert.equal(badHook.status, 401);

    // 4. Accept HMAC-signed webhook, mint 30-day key, consume quota, then cancel
    const subPayload = JSON.stringify({ event: 'subscription_created', email: 'buyer@test.com' });
    const sig = crypto.createHmac('sha256', secret).update(subPayload).digest('hex');
    const goodHook = await fetch(`${baseUrl}/v1/webhooks/billing`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-signature': sig },
      body: subPayload,
    });
    assert.equal(goodHook.status, 200);
    const hookData = await goodHook.json();
    assert.ok(hookData.expiresAt);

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

    // 5. WhatsApp Cloud API verification challenge
    const waCheck = await fetch(
      `${baseUrl}/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wa-verify-99&hub.challenge=CHALLENGE_OK`
    );
    assert.equal(waCheck.status, 200);
    assert.equal(await waCheck.text(), 'CHALLENGE_OK');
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
