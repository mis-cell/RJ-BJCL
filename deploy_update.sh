#!/usr/bin/env bash
# ==============================================================================
# Bally Jute ERP (RJ-BJCL) - 1-Click Update Script for Ubuntu 24
# ==============================================================================
set -e

echo "🚀 [1/5] Pulling latest code from GitHub..."
git pull origin main

echo "🧹 [2/5] Ensuring clean environment & installing dependencies..."
unset NODE_OPTIONS
npm install

echo "🔨 [3/5] Building production assets (Vite + Express server)..."
npm run build

echo "🔄 [4/5] Restarting PM2 process in production mode..."
if command -v pm2 &> /dev/null && pm2 list | grep -q "rj-bjcl"; then
    NODE_ENV=production pm2 restart rj-bjcl --update-env
    echo "✅ PM2 process 'rj-bjcl' successfully restarted in production mode!"
else
    echo "⚠️ PM2 process 'rj-bjcl' not found. Starting fresh in production mode..."
    NODE_ENV=production pm2 start dist/server.cjs --name "rj-bjcl" --cwd "$(pwd)"
fi

echo "💾 [5/5] Saving PM2 process list..."
pm2 save

echo ""
echo "======================================================================"
echo "🎉 Update completed successfully! The ERP is running the latest build."
echo "======================================================================"
