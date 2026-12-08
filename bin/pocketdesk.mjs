#!/usr/bin/env node
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { loadSettings, saveUserConfig } from '../src/config.mjs';
import { fetchGmailMessages, getDemoEmails, sendGmailReply } from '../src/gmail/imap-client.mjs';
import { runAssistantTask } from '../src/ai/assistant.mjs';
import { sendTelegramMessage, startTelegramBotLoop } from '../src/channels/telegram.mjs';
import { createCloudApp } from '../src/server/cloud-server.mjs';
import { LicenseStore } from '../src/server/licenses.mjs';
import {
  getPhoneBattery,
  getPhoneNotifications,
  sendPhoneSms,
  setPhoneClipboard,
  speakOnPhone,
} from '../src/phone/termux-bridge.mjs';

const VERSION = '1.0.0';

function printHelp() {
  console.log(`pocketdesk v${VERSION} — Termux AI Assistant for Gmail, Telegram, Phone & WhatsApp Cloud

Usage:
  pocketdesk demo                         Preview AI digest & draft safety gate on sample emails
  pocketdesk chat                         Interactive conversational AI assistant (talk, ask, draft)
  pocketdesk write "<prompt>"             Write a custom message or reply to any message
  pocketdesk digest [--unread] [--send]   Summarize your inbox (optionally push to Telegram)
  pocketdesk ask "<question>"             Ask AI about your inbox or draft a reply
  pocketdesk reply --to <e> --subject <s> --body <b> [--confirm]
                                          Preview email reply (requires --confirm to send)
  pocketdesk phone <battery|notifications|speak|clipboard|sms>
                                          Run Android Termux:API phone actions
  pocketdesk setup                        Configure Gmail App Password, AI key & Telegram token
  pocketdesk bot                          Run 24/7 Telegram assistant polling in Termux
  pocketdesk server [--port 8787]         Start $9/mo SaaS API, landing page & WhatsApp webhooks
  pocketdesk license issue|approve|list|claims
`);
}

function parseFlags(argv) {
  const args = [...argv];
  const command = args[0] && !args[0].startsWith('-') ? args.shift() : 'help';
  const flags = { _: [] };

  while (args.length > 0) {
    const tok = args.shift();
    if (tok === '-h' || tok === '--help') flags.help = true;
    else if (tok === '-v' || tok === '--version') flags.version = true;
    else if (tok === '--unread') flags.unread = true;
    else if (tok === '--send') flags.send = true;
    else if (tok === '--confirm') flags.confirm = true;
    else if (tok === '--demo') flags.demo = true;
    else if (tok.startsWith('--') && args[0] && !args[0].startsWith('--')) {
      flags[tok.slice(2)] = args.shift();
    } else if (!tok.startsWith('-')) {
      flags._.push(tok);
    } else {
      throw new Error(`Unknown option: ${tok}`);
    }
  }
  return { command, flags };
}

async function runSetup() {
  const rl = readline.createInterface({ input, output });
  try {
    console.log('PocketDesk Interactive Setup (saved to ~/.pocketdesk/config.json)\n');
    const gmailUser = (await rl.question('Gmail address (blank to skip): ')).trim();
    const gmailAppPassword = gmailUser
      ? (await rl.question('Gmail 16-char App Password (from Google Account Security): ')).trim()
      : '';
    const geminiApiKey = (await rl.question('Gemini API key (optional, blank for OpenAI/offline): ')).trim();
    const openaiApiKey = !geminiApiKey
      ? (await rl.question('OpenAI-compatible API key (optional): ')).trim()
      : '';
    const telegramBotToken = (await rl.question('Telegram Bot token from @BotFather (optional): ')).trim();
    const telegramAllowedChatId = telegramBotToken
      ? (await rl.question('Allowed Telegram Chat ID (optional privacy filter): ')).trim()
      : '';

    const savedPath = saveUserConfig({
      ...(gmailUser ? { gmailUser } : {}),
      ...(gmailAppPassword ? { gmailAppPassword } : {}),
      ...(geminiApiKey ? { geminiApiKey } : {}),
      ...(openaiApiKey ? { openaiApiKey } : {}),
      ...(telegramBotToken ? { telegramBotToken } : {}),
      ...(telegramAllowedChatId ? { telegramAllowedChatId } : {}),
    });
    console.log(`\nSaved config securely to ${savedPath}`);
  } finally {
    rl.close();
  }
}

async function loadEmails(settings, { unreadOnly = false, limit = 8, forceDemo = false }) {
  if (forceDemo || !settings.gmailUser || !settings.gmailAppPassword) {
    if (!forceDemo) {
      console.log('Note: Gmail credentials not set; running with sample demo emails.\n');
    }
    return getDemoEmails();
  }
  return fetchGmailMessages({
    gmailUser: settings.gmailUser,
    gmailAppPassword: settings.gmailAppPassword,
    unreadOnly,
    limit,
  });
}

async function main() {
  const { command, flags } = parseFlags(process.argv.slice(2));
  if (flags.version) {
    console.log(VERSION);
    return;
  }
  if (flags.help || command === 'help') {
    printHelp();
    return;
  }

  const settings = loadSettings();

  if (command === 'setup') {
    await runSetup();
    return;
  }

  if (command === 'demo') {
    const emails = getDemoEmails();
    const res = await runAssistantTask({
      prompt: 'Summarize my inbox and flag any suspicious text.',
      emails,
      settings: {},
    });
    console.log(res.answer);
    return;
  }

  if (command === 'write') {
    const prompt = flags._.join(' ').trim();
    if (!prompt) throw new Error('Usage: pocketdesk write "polite message saying I will be 10 mins late"');
    const emails = await loadEmails(settings, { limit: 5, forceDemo: Boolean(flags.demo) });
    const res = await runAssistantTask({ prompt: `Write a message: ${prompt}`, emails, settings });
    console.log(res.answer);
    return;
  }

  if (command === 'chat') {
    const emails = await loadEmails(settings, { limit: 8, forceDemo: Boolean(flags.demo) });
    const history = [];
    const rl = readline.createInterface({ input, output });
    console.log('PocketDesk Interactive Chat (type "exit" to quit)\n');
    try {
      while (true) {
        const line = (await rl.question('you> ')).trim();
        if (!line || line === 'exit' || line === 'quit') break;
        const res = await runAssistantTask({ prompt: line, emails, history, settings });
        history.push({ role: 'user', text: line }, { role: 'assistant', text: res.answer });
        console.log(`\npocketdesk> ${res.answer}\n`);
      }
    } finally {
      rl.close();
    }
    return;
  }

  if (command === 'phone') {
    const action = flags._[0] || 'battery';
    if (action === 'battery') console.log(JSON.stringify(await getPhoneBattery(), null, 2));
    else if (action === 'notifications') console.log(JSON.stringify(await getPhoneNotifications(), null, 2));
    else if (action === 'speak') console.log(JSON.stringify(await speakOnPhone(flags._.slice(1).join(' ') || 'PocketDesk AI ready'), null, 2));
    else if (action === 'clipboard') console.log(JSON.stringify(await setPhoneClipboard(flags._.slice(1).join(' ') || ''), null, 2));
    else if (action === 'sms') {
      console.log(JSON.stringify(await sendPhoneSms({ number: flags.to, text: flags.body || flags._.slice(1).join(' '), confirm: Boolean(flags.confirm) }), null, 2));
    } else {
      throw new Error(`Unknown phone action: ${action}`);
    }
    return;
  }

  if (command === 'digest') {
    const emails = await loadEmails(settings, {
      unreadOnly: Boolean(flags.unread),
      limit: Number(flags.limit || 8),
      forceDemo: Boolean(flags.demo),
    });
    const res = await runAssistantTask({
      prompt: 'Summarize these emails with priority order and action items.',
      emails,
      settings,
    });
    console.log(res.answer);

    if (flags.send && settings.telegramBotToken && settings.telegramAllowedChatId) {
      await sendTelegramMessage({
        token: settings.telegramBotToken,
        chatId: settings.telegramAllowedChatId,
        text: res.answer,
      });
      console.log('\nSent digest to Telegram.');
    }
    return;
  }

  if (command === 'ask') {
    const prompt = flags._.join(' ').trim();
    if (!prompt) throw new Error('Provide a question: pocketdesk ask "summarize invoices"');
    const emails = await loadEmails(settings, {
      unreadOnly: Boolean(flags.unread),
      limit: Number(flags.limit || 8),
      forceDemo: Boolean(flags.demo),
    });
    const res = await runAssistantTask({ prompt, emails, settings });
    console.log(`[provider: ${res.provider}]\n`);
    console.log(res.answer);
    return;
  }

  if (command === 'reply') {
    const to = flags.to || '';
    const subject = flags.subject || '';
    const body = flags.body || '';
    if (!to || !subject || !body) {
      throw new Error('Usage: pocketdesk reply --to <email> --subject <subj> --body <text> [--confirm]');
    }
    if (!flags.confirm) {
      console.log('DRY RUN PREVIEW (pass --confirm to send via Gmail SMTP):');
      console.log(`To: ${to}`);
      console.log(`Subject: ${subject}`);
      console.log(`Body:\n${body}`);
      return;
    }
    const out = await sendGmailReply({
      gmailUser: settings.gmailUser,
      gmailAppPassword: settings.gmailAppPassword,
      to,
      subject,
      body,
    });
    console.log(`Sent reply to ${out.to} (${out.subject}).`);
    return;
  }

  if (command === 'bot') {
    const ac = new AbortController();
    process.on('SIGINT', () => ac.abort());
    await startTelegramBotLoop({ settings, signal: ac.signal });
    return;
  }

  if (command === 'server') {
    const port = Number(flags.port || settings.port || 8787);
    const { server } = createCloudApp(settings);
    server.listen(port, () => {
      console.log(`PocketDesk Cloud SaaS running at http://localhost:${port}`);
    });
    return;
  }

  if (command === 'license') {
    const sub = flags._[0] || 'list';
    const store = new LicenseStore(settings.dataDir || './data');
    if (sub === 'issue') {
      if (!flags.email) throw new Error('Pass --email buyer@example.com');
      const rec = store.issueLicense({
        email: flags.email,
        plan: flags.plan || 'pro',
        durationDays: Number(flags.days || 30),
      });
      console.log(JSON.stringify(rec, null, 2));
      return;
    }
    if (sub === 'approve') {
      if (!flags.tx) throw new Error('Pass --tx <txHash>');
      const res = store.approveCryptoClaim({
        txHash: flags.tx,
        durationDays: Number(flags.days || 30),
      });
      console.log(JSON.stringify(res, null, 2));
      return;
    }
    if (sub === 'claims') {
      console.log(JSON.stringify(store.listClaims(), null, 2));
      return;
    }
    console.log(JSON.stringify(store.listLicenses(), null, 2));
    return;
  }

  throw new Error(`Unknown command "${command}". Run \`pocketdesk --help\`.`);
}

main().catch((err) => {
  console.error(`pocketdesk error: ${err.message}`);
  process.exitCode = 1;
});
