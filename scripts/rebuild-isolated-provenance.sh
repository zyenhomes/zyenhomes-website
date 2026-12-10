#!/usr/bin/env bash
# Local dry-run only. Keep npm's project root separate from both Git checkouts.
set -euo pipefail
: "${RUNNER_TEMP:?missing runner temp}"
: "${GITHUB_WORKSPACE:?missing workspace}"
test "$(git rev-parse HEAD)" = "49e7065f33e9d16c4c41b8bdb3924c09f02f27df"
test -z "${CLOUDFLARE_API_TOKEN:-}"
test -z "${CLOUDFLARE_API_KEY:-}"
test -z "${CLOUDFLARE_ACCOUNT_ID:-}"
toolchain="$RUNNER_TEMP/isolated-provenance-toolchain"
bundle="$RUNNER_TEMP/isolated-provenance-bundle"
test ! -e "$toolchain"
test ! -e "$bundle"
mkdir "$toolchain"
printf '%s\n' '{"name":"isolated-provenance-toolchain","version":"1.0.0","private":true}' > "$toolchain/package.json"
npm install --prefix "$toolchain" --ignore-scripts --no-save --no-package-lock wrangler@4.168.0
wrangler="$toolchain/node_modules/.bin/wrangler"
test -x "$wrangler"
test "$(node -p 'require(process.argv[1]).version' "$toolchain/node_modules/wrangler/package.json")" = "4.168.0"
WRANGLER_SEND_METRICS=false "$wrangler" versions upload --dry-run --config cloudflare/wrangler.nonblocking-controlled-test.toml --outdir "$bundle"
test -s "$bundle/guesty-nonblocking-isolated-worker-candidate.js"
