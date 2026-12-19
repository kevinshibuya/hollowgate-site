#!/usr/bin/env bash
# Builds the Hollowgate vault site: https://hollowgate-vault.pages.dev
#
# Cloudflare Pages runs this from the root of a kevinshibuya/hollowgate checkout (ai-staging) after
# cloning this repo; see README.md. It builds vault/ with a pinned Quartz into ./_site, the
# project's output directory.
#
#   bash <this repo>/build.sh [repo root, default: current directory]
set -euo pipefail

QUARTZ_REPO=https://github.com/jackyzha0/quartz.git
QUARTZ_COMMIT=1d7e5fa

SITE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
ROOT=$(cd "${1:-.}" && pwd)
WORK=$(mktemp -d)
Q=$WORK/quartz
OUT=$ROOT/_site

[[ -d $ROOT/vault ]] || { echo "no vault/ in $ROOT" >&2; exit 1; }

git init -q "$Q"
git -C "$Q" fetch -q --depth 1 "$QUARTZ_REPO" "$QUARTZ_COMMIT" 2>/dev/null ||
  git -C "$Q" fetch -q --filter=blob:none "$QUARTZ_REPO"
git -C "$Q" -c advice.detachedHead=false checkout -q "$QUARTZ_COMMIT"
(cd "$Q" && npm ci --no-audit --no-fund --loglevel=error)

rm -rf "$Q/content"
cp -R "$ROOT/vault" "$Q/content"
cp "$SITE/index.md" "$Q/content/index.md"
cp "$SITE/quartz.config.yaml" "$Q/quartz.config.yaml"
cp "$SITE/custom.scss" "$Q/quartz/styles/custom.scss"
mkdir -p "$Q/plugins"
cp -R "$SITE/plugins/." "$Q/plugins/"

(cd "$Q" && npx quartz plugin install && npx quartz build)

rm -f "$Q/public/CNAME"
cp "$SITE/_headers" "$Q/public/_headers"
rm -rf "$OUT"
mv "$Q/public" "$OUT"
rm -rf "$WORK"
echo "built $(find "$OUT" -name '*.html' | wc -l | tr -d ' ') pages into $OUT"
