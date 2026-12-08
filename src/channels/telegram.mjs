import { fetchGmailMessages, getDemoEmails } from '../gmail/imap-client.mjs';
import { runAssistantTask } from '../ai/assistant.mjs';

export async function sendTelegramMessage({ token, chatId, text }) {
  const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: String(text).slice(0, 4000),
    }),
  });
  if (!res.ok) {
    throw new Error(`Telegram sendMessage failed (${res.status}): ${await res.text()}`);
  }
  return res.json();
}

export async function handleTelegramCommand({ text, settings }) {
  const cmd = String(text || '').trim();
  if (!cmd || cmd === '/start' || cmd === '/help') {
    return [
      'PocketDesk AI Ready.',
      'Commands:',
      '/digest - Summarize unread emails',
      '/demo - Test digest using sample emails',
      'Or send any question/task (e.g. "find invoice emails and draft a reply").',
    ].join('\n');
  }

  let emails = [];
  let prompt = cmd;

  if (cmd === '/demo') {
    emails = getDemoEmails();
    prompt = 'Summarize my inbox and highlight urgent items.';
  } else {
    const unreadOnly = cmd === '/digest';
    if (cmd === '/digest') {
      prompt = 'Summarize my latest unread emails with concise action items.';
    }
    emails =
      settings.gmailUser && settings.gmailAppPassword
        ? await fetchGmailMessages({
            gmailUser: settings.gmailUser,
            gmailAppPassword: settings.gmailAppPassword,
            unreadOnly,
            limit: 8,
          })
        : getDemoEmails();
  }

  const out = await runAssistantTask({ prompt, emails, settings });
  return out.answer;
}

export async function startTelegramBotLoop({ settings, signal }) {
  if (!settings.telegramBotToken) {
    throw new Error('Missing TELEGRAM_BOT_TOKEN. Run `pocketdesk setup` first.');
  }

  let offset = 0;
  console.log('PocketDesk Telegram bot polling started (Ctrl+C to stop)...');
  console.log('Termux tip: run `termux-wake-lock` to prevent Android from sleeping the bot.');

  while (!signal?.aborted) {
    try {
      const url = `https://api.telegram.org/bot${encodeURIComponent(settings.telegramBotToken)}/getUpdates?timeout=25&offset=${offset}`;
      const res = await fetch(url, { signal });
      if (!res.ok) {
        await new Promise((r) => setTimeout(r, 3000));
        continue;
      }
      const payload = await res.json();
      for (const update of payload.result || []) {
        offset = Math.max(offset, Number(update.update_id) + 1);
        const msg = update.message;
        if (!msg?.text || !msg?.chat?.id) continue;

        const chatId = String(msg.chat.id);
        if (settings.telegramAllowedChatId && chatId !== String(settings.telegramAllowedChatId)) {
          continue;
        }

        const reply = await handleTelegramCommand({ text: msg.text, settings });
        await sendTelegramMessage({
          token: settings.telegramBotToken,
          chatId,
          text: reply,
        });
      }
    } catch (err) {
      if (signal?.aborted) break;
      console.error(`Telegram poll error: ${err.message}`);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}
