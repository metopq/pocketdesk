#!/data/data/com.termux/files/usr/bin/bash
set -e

echo "==> Installing Node.js & git in Termux..."
pkg update -y
pkg install -y nodejs-lts git

echo "==> Installing PocketDesk CLI..."
npm install -g .

echo ""
echo "Done! Run 'pocketdesk demo' to preview, or 'pocketdesk setup' to connect your Gmail + Telegram bot."
