#!/bin/sh
# Builds the game for Cloudflare, which runs this before it puts dist online (wrangler.jsonc). Depending on its settings it
# may have built it already.
set -e
[ -f dist/index.html ] && exit 0
[ -x node_modules/.bin/vite ] || npm install --no-audit --no-fund
npm run build
