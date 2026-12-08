import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const PLAN_LIMITS = Object.freeze({
  free: { monthlyActions: 30, priceUsd: 0 },
  pro: { monthlyActions: 1500, priceUsd: 9, durationDays: 30 },
});

const DAY_MS = 24 * 60 * 60 * 1000;

function currentPeriodKey() {
  return new Date().toISOString().slice(0, 7); // YYYY-MM
}

export function verifyHmacSignature({ rawBody, signatureHeader, secret }) {
  if (!secret || !signatureHeader) return false;
  const cleanSig = String(signatureHeader).replace(/^sha256=/i, '').trim();
  const expected = crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
  const a = Buffer.from(cleanSig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export class LicenseStore {
  constructor(dataDir) {
    this.filePath = path.join(dataDir, 'licenses.json');
    fs.mkdirSync(dataDir, { recursive: true });
    this.data = this.#load();
  }

  #load() {
    if (!fs.existsSync(this.filePath)) return { keys: {}, claims: {} };
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      return {
        keys: parsed && typeof parsed.keys === 'object' ? parsed.keys : {},
        claims: parsed && typeof parsed.claims === 'object' ? parsed.claims : {},
      };
    } catch {
      return { keys: {}, claims: {} };
    }
  }

  #save() {
    fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2), 'utf8');
  }

  /**
   * Issues or extends a license key (defaults to a 30-day / 1-month Pro subscription).
   */
  issueLicense({ email, plan = 'pro', status = 'active', durationDays = 30 }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const existingEntry = Object.values(this.data.keys).find((k) => k.email === cleanEmail);
    const key =
      existingEntry?.key ||
      `pd_${plan === 'pro' ? 'live' : 'free'}_${crypto.randomBytes(16).toString('hex')}`;

    const nowMs = Date.now();
    const currentExpiryMs =
      existingEntry?.expiresAt && Date.parse(existingEntry.expiresAt) > nowMs
        ? Date.parse(existingEntry.expiresAt)
        : nowMs;
    const expiresAt =
      durationDays > 0 ? new Date(currentExpiryMs + durationDays * DAY_MS).toISOString() : null;

    const period = currentPeriodKey();
    const record = {
      key,
      email: cleanEmail,
      plan,
      status,
      period,
      usedThisPeriod: existingEntry?.period === period ? existingEntry.usedThisPeriod : 0,
      expiresAt,
      updatedAt: new Date().toISOString(),
    };
    this.data.keys[key] = record;
    this.#save();
    return record;
  }

  setStatusByEmail({ email, status }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const updated = [];
    for (const rec of Object.values(this.data.keys)) {
      if (rec.email === cleanEmail) {
        rec.status = status;
        rec.updatedAt = new Date().toISOString();
        updated.push(rec);
      }
    }
    this.#save();
    return updated;
  }

  getLicense(key) {
    return this.data.keys[key] || null;
  }

  listLicenses() {
    return Object.values(this.data.keys);
  }

  submitCryptoClaim({ email, network, txHash, amountUsd = 9 }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanNet = String(network || '').trim().toUpperCase();
    const cleanTx = String(txHash || '').trim();
    if (!cleanEmail || !cleanTx || cleanTx.length < 16) {
      throw new Error('Provide a valid email and transaction hash (txHash >= 16 chars).');
    }
    if (!['TRC20_USDT', 'SOL', 'BTC', 'ETH'].includes(cleanNet)) {
      throw new Error('Unsupported network. Choose TRC20_USDT, SOL, BTC, or ETH.');
    }
    if (this.data.claims[cleanTx]) {
      throw new Error('Transaction hash has already been submitted.');
    }

    const claim = {
      txHash: cleanTx,
      email: cleanEmail,
      network: cleanNet,
      amountUsd: Number(amountUsd) || 9,
      status: 'pending_review',
      licenseKey: null,
      createdAt: new Date().toISOString(),
    };
    this.data.claims[cleanTx] = claim;
    this.#save();
    return claim;
  }

  approveCryptoClaim({ txHash, durationDays = 30 }) {
    const cleanTx = String(txHash || '').trim();
    const claim = this.data.claims[cleanTx];
    if (!claim) throw new Error(`No crypto payment claim found for txHash: ${cleanTx}`);
    if (claim.status === 'approved' && claim.licenseKey) {
      return { claim, license: this.getLicense(claim.licenseKey), alreadyApproved: true };
    }
    const license = this.issueLicense({
      email: claim.email,
      plan: 'pro',
      status: 'active',
      durationDays,
    });
    claim.status = 'approved';
    claim.licenseKey = license.key;
    claim.approvedAt = new Date().toISOString();
    this.#save();
    return { claim, license, alreadyApproved: false };
  }

  listClaims() {
    return Object.values(this.data.claims);
  }

  checkAndConsumeQuota(key) {
    const rec = this.data.keys[key];
    if (!rec) return { ok: false, reason: 'Invalid license key.' };
    if (rec.status !== 'active') return { ok: false, reason: `Subscription status is "${rec.status}".` };
    if (rec.expiresAt && Date.parse(rec.expiresAt) <= Date.now()) {
      rec.status = 'expired';
      this.#save();
      return { ok: false, reason: `1-month license expired on ${rec.expiresAt}. Renew for $9/mo.` };
    }

    const period = currentPeriodKey();
    if (rec.period !== period) {
      rec.period = period;
      rec.usedThisPeriod = 0;
    }

    const limit = PLAN_LIMITS[rec.plan]?.monthlyActions ?? PLAN_LIMITS.free.monthlyActions;
    if (rec.usedThisPeriod >= limit) {
      return {
        ok: false,
        reason: `Monthly quota reached (${rec.usedThisPeriod}/${limit} actions). Upgrade to $9/mo Pro.`,
      };
    }

    rec.usedThisPeriod += 1;
    rec.updatedAt = new Date().toISOString();
    this.#save();
    return {
      ok: true,
      plan: rec.plan,
      used: rec.usedThisPeriod,
      limit,
      remaining: limit - rec.usedThisPeriod,
      expiresAt: rec.expiresAt,
    };
  }
}
