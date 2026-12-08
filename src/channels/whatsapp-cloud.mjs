/**
 * Official Meta WhatsApp Business Cloud API adapter (zero unofficial scraping).
 */

export function verifyWebhookChallenge({ searchParams, verifyToken }) {
  const mode = searchParams.get('hub.mode');
  const token = searchParams.get('hub.verify_token');
  const challenge = searchParams.get('hub.challenge');

  if (mode === 'subscribe' && token && token === verifyToken && challenge) {
    return { ok: true, challenge };
  }
  return { ok: false, challenge: '' };
}

export function extractInboundWhatsAppMessages(webhookBody) {
  const messages = [];
  for (const entry of webhookBody?.entry || []) {
    for (const change of entry?.changes || []) {
      const val = change?.value;
      for (const msg of val?.messages || []) {
        if (msg?.type === 'text' && msg?.from && msg?.text?.body) {
          messages.push({
            id: msg.id,
            from: msg.from,
            body: msg.text.body,
            phoneNumberId: val?.metadata?.phone_number_id || '',
          });
        }
      }
    }
  }
  return messages;
}

export async function sendWhatsAppText({ token, phoneNumberId, to, text }) {
  if (!token || !phoneNumberId) {
    throw new Error('Missing WHATSAPP_TOKEN or WHATSAPP_PHONE_NUMBER_ID.');
  }
  const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'text',
      text: { body: String(text).slice(0, 4000) },
    }),
  });
  if (!res.ok) {
    throw new Error(`WhatsApp Cloud API ${res.status}: ${await res.text()}`);
  }
  return res.json();
}
