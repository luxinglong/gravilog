#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null;then
  for runtime in "$HOME"/.local/share/node-v24*/bin;do
    if [[ -x "$runtime/node" ]];then export PATH="$runtime:$PATH";break;fi
  done
fi
if ! command -v gh >/dev/null;then
  if ! command -v brew >/dev/null;then echo '需要 GitHub CLI，请先安装 gh。';exit 1;fi
  echo '通过 Homebrew 安装 GitHub CLI'
  brew install gh
fi
if ! gh auth status --hostname github.com >/dev/null 2>&1;then
  gh auth login --hostname github.com --web --git-protocol https --scopes workflow
fi
bash .agents/skills/gravilog-release/scripts/release.sh "${1:-publish}"
