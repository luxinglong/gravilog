#!/bin/sh

cd "$(dirname "$0")" || exit 1

if [ "${1:-}" != '--web' ]; then
  for app in "$HOME/Applications/Gravilog.app" '/Applications/Gravilog.app' "$PWD/dist/Gravilog-darwin-arm64/Gravilog.app"; do
    if [ -d "$app" ]; then
      exec /usr/bin/open "$app"
    fi
  done
  printf '%s\n' '请先安装 Gravilog.app。网页版可使用 ./start-gravilog.command --web 启动。' \
    'https://github.com/luxinglong/gravilog/releases/latest' >&2
  exit 1
fi

export PATH="$PATH:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin"

if ! command -v node >/dev/null 2>&1; then
  printf '%s\n' '请先安装 Node.js，然后再次双击此脚本。' 'https://nodejs.org/' >&2
  exit 1
fi

exec node scripts/serve-static.cjs
