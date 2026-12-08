import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const PLAN_LIMITS = Object.freeze({
  free: { monthlyActions: 30, priceUsd: 0 },
  pro: { monthlyActions: 1500, priceUsd: 9 },
});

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
    if (!fs.existsSync(this.filePath)) return { keys: {} };
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      return parsed && typeof parsed.keys === 'object' ? parsed : { keys: {} };
    } catch {
      return { keys: {} };
    }
  }

  #save() {
    fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2), 'utf8');
  }

  issueLicense({ email, plan = 'pro', status = 'active' }) {
    const existingEntry = Object.values(this.data.keys).find((k) => k.email === email);
    const key =
      existingEntry?.key ||
      `pd_${plan === 'pro' ? 'live' : 'free'}_${crypto.randomBytes(16).toString('hex')}`;

    const period = currentPeriodKey();
    const record = {
      key,
      email,
      plan,
      status,
      period,
      usedThisPeriod: existingEntry?.period === period ? existingEntry.usedThisPeriod : 0,
      updatedAt: new Date().toISOString(),
    };
    this.data.keys[key] = record;
    this.#save();
    return record;
  }

  setStatusByEmail({ email, status }) {
    const updated = [];
    for (const rec of Object.values(this.data.keys)) {
      if (rec.email === email) {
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

  checkAndConsumeQuota(key) {
    const rec = this.data.keys[key];
    if (!rec) return { ok: false, reason: 'Invalid license key.' };
    if (rec.status !== 'active') return { ok: false, reason: `Subscription status is "${rec.status}".` };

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
    };
  }
}
