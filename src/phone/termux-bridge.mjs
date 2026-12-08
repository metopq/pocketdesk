import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

async function runTermuxCmd(bin, args = []) {
  try {
    const { stdout } = await execFileAsync(bin, args, { timeout: 8000 });
    return { available: true, stdout: stdout.trim() };
  } catch (err) {
    if (err.code === 'ENOENT') {
      return {
        available: false,
        reason: `${bin} not found (install Termux:API app + \`pkg install termux-api\` on Android).`,
      };
    }
    return { available: false, reason: err.message };
  }
}

export async function getPhoneBattery() {
  const res = await runTermuxCmd('termux-battery-status');
  if (!res.available) return res;
  try {
    return { available: true, data: JSON.parse(res.stdout) };
  } catch {
    return { available: true, raw: res.stdout };
  }
}

export async function getPhoneNotifications() {
  const res = await runTermuxCmd('termux-notification-list');
  if (!res.available) return res;
  try {
    return { available: true, data: JSON.parse(res.stdout) };
  } catch {
    return { available: true, raw: res.stdout };
  }
}

export async function speakOnPhone(text) {
  return runTermuxCmd('termux-tts-speak', [String(text).slice(0, 500)]);
}

export async function setPhoneClipboard(text) {
  return runTermuxCmd('termux-clipboard-set', [String(text)]);
}

export async function showPhoneToast(text) {
  return runTermuxCmd('termux-toast', [String(text).slice(0, 180)]);
}

export async function sendPhoneSms({ number, text, confirm = false }) {
  const cleanNum = String(number || '').replace(/[^+\d]/g, '');
  if (!cleanNum || cleanNum.length < 7) {
    throw new Error('Provide a valid destination phone number.');
  }
  if (!confirm) {
    return {
      sent: false,
      dryRun: true,
      to: cleanNum,
      text,
      note: 'Dry-run preview only. Pass --confirm to execute `termux-sms-send`.',
    };
  }
  const res = await runTermuxCmd('termux-sms-send', ['-n', cleanNum, String(text).slice(0, 500)]);
  return { sent: res.available, ...res };
}
