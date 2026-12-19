#!/usr/bin/env bash
# Run from a checkout or the prebuilt private studio archive.
set -euo pipefail
cd "$(dirname "$0")"
umask 077
if [[ -f build.cjs ]]; then
  if [[ ! -d ../../node_modules/blessed ]]; then (cd ../.. && npm ci); fi
  if [[ ! -x node_modules/.bin/wrangler ]]; then npm ci; fi
  npm run build
  wrangler=(node_modules/.bin/wrangler)
else
  test -f dist/player.js && test -f manifest.json || exit 1
  wrangler=(npx --yes wrangler@4.176.0)
fi

# Cloudflare uploads these with the version, before any assets can be viewed.
if [[ -z "${PREVIEW_PASSWORD:-}" ]]; then
  read -r -s -p 'Choose the private station password: ' PREVIEW_PASSWORD
  echo
fi
[[ -n "$PREVIEW_PASSWORD" ]] || { echo "A password is required." >&2; exit 1; }
secret_file="$(mktemp -d)/studio.json"
trap 'rm -f "$secret_file"; rmdir "$(dirname "$secret_file")"' EXIT
printf '%s' "$PREVIEW_PASSWORD" | node -e '
  const password = require("node:fs").readFileSync(0,"utf8");
  if (password.length > 128) throw Error("Password exceeds 128 characters");
  const key = require("node:crypto").randomBytes(32).toString("hex");
  console.log(JSON.stringify({PREVIEW_PASSWORD:password, SESSION_KEY:key}));
' > "$secret_file"
unset PREVIEW_PASSWORD
"${wrangler[@]}" deploy --secrets-file "$secret_file" "$@"
