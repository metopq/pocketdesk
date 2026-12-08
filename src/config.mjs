import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const CONFIG_DIR = path.join(os.homedir(), '.pocketdesk');
export const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

export function parseDotEnv(content) {
  const result = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    result[key] = val;
  }
  return result;
}

export function loadSettings(cwd = process.cwd()) {
  const envFile = path.join(cwd, '.env');
  const dotEnv = fs.existsSync(envFile) ? parseDotEnv(fs.readFileSync(envFile, 'utf8')) : {};

  let saved = {};
  if (fs.existsSync(CONFIG_FILE)) {
    try {
      saved = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    } catch {
      saved = {};
    }
  }

  const get = (envKey, cfgKey, fallback = '') =>
    process.env[envKey] ?? saved[cfgKey] ?? dotEnv[envKey] ?? fallback;

  return {
    gmailUser: get('GMAIL_USER', 'gmailUser'),
    gmailAppPassword: get('GMAIL_APP_PASSWORD', 'gmailAppPassword'),
    geminiApiKey: get('GEMINI_API_KEY', 'geminiApiKey'),
    geminiModel: get('GEMINI_MODEL', 'geminiModel', 'gemini-2.5-flash'),
    openaiApiKey: get('OPENAI_API_KEY', 'openaiApiKey'),
    openaiBaseUrl: get('OPENAI_BASE_URL', 'openaiBaseUrl', 'https://api.openai.com/v1'),
    openaiModel: get('OPENAI_MODEL', 'openaiModel', 'gpt-4o-mini'),
    telegramBotToken: get('TELEGRAM_BOT_TOKEN', 'telegramBotToken'),
    telegramAllowedChatId: get('TELEGRAM_ALLOWED_CHAT_ID', 'telegramAllowedChatId'),
    whatsappToken: get('WHATSAPP_TOKEN', 'whatsappToken'),
    whatsappPhoneNumberId: get('WHATSAPP_PHONE_NUMBER_ID', 'whatsappPhoneNumberId'),
    whatsappVerifyToken: get('WHATSAPP_VERIFY_TOKEN', 'whatsappVerifyToken', 'pocketdesk-verify-token'),
    cloudUrl: get('POCKETDESK_CLOUD_URL', 'cloudUrl'),
    licenseKey: get('POCKETDESK_LICENSE_KEY', 'licenseKey'),
    port: Number(get('PORT', 'port', '8787')),
    dataDir: get('POCKETDESK_DATA_DIR', 'dataDir', path.join(cwd, 'data')),
    billingWebhookSecret: get('BILLING_WEBHOOK_SECRET', 'billingWebhookSecret'),
    adminSecret: get('POCKETDESK_ADMIN_SECRET', 'adminSecret'),
    stripeCheckoutUrl: get('STRIPE_CHECKOUT_URL', 'stripeCheckoutUrl'),
    cryptoTrc20Wallet: get('CRYPTO_TRC20_WALLET', 'cryptoTrc20Wallet', 'THop3BM8Zz9tJFdLm6wrq3PSVQbcF3Zkyf'),
    cryptoSolWallet: get('CRYPTO_SOL_WALLET', 'cryptoSolWallet', '4wRauQXshS9m4Q1hnWRp57HP6A3di12vGLZ3hfwsrH8Q'),
    cryptoBtcWallet: get('CRYPTO_BTC_WALLET', 'cryptoBtcWallet', '1EL2AEqxj5YUsRkDSZfdwHayQ3uKpnBCnJ'),
    cryptoEthWallet: get('CRYPTO_ETH_WALLET', 'cryptoEthWallet', '0xe22f846b0a26cdaf66d08e99e5fb9a05ebf7684e'),
  };
}

export function saveUserConfig(patch) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  let existing = {};
  if (fs.existsSync(CONFIG_FILE)) {
    try {
      existing = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    } catch {
      existing = {};
    }
  }
  const next = { ...existing, ...patch, updatedAt: new Date().toISOString() };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
  return CONFIG_FILE;
}
