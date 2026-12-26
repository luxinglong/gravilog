#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
repo=luxinglong/gravilog
case "$(git remote get-url origin)" in
  https://github.com/luxinglong/gravilog|https://github.com/luxinglong/gravilog.git|git@github.com:luxinglong/gravilog.git) ;;
  *) echo 'Unexpected origin';exit 1;;
esac
mode=${1:-status}
case "$mode" in sync|build|publish|finish|status|check) ;; *) exit 2;; esac
v=$(node -p 'require("./package.json").version')
tag=v$v
branch=release/$tag
sha=$(git rev-parse HEAD)
log="dist/release-$v.log"
mkdir -p dist
phase=check
trap 'echo "Failed: $phase. See $log" >&2' ERR
[[ $mode == sync ]] || node scripts/release.cjs check
if [[ $mode == check ]];then exit 0;fi
export GH_REPO="$repo" GH_PROMPT_DISABLED=1
command -v gh >/dev/null
gh auth status --hostname github.com >/dev/null 2>&1
runid(){
  gh run list --branch "$branch" --commit "$sha" --limit 10 --json databaseId,workflowName --jq '[.[] | select(.workflowName=="Gravilog release")][0].databaseId // empty'
}
if [[ $mode == status ]];then
  gh run list --branch "$branch" --limit 1 --json status,conclusion,url
  exit
fi
test -z "$(git status --porcelain --untracked-files=no)"
git -c credential.helper= -c "credential.helper=!gh auth git-credential" fetch -q origin main
main_sha=$(git rev-parse FETCH_HEAD)
if [[ $mode != sync ]];then
  remote_sha=$(git -c credential.helper= -c "credential.helper=!gh auth git-credential" ls-remote origin "refs/heads/$branch" | cut -f1)
  if [[ -n $remote_sha && $remote_sha != "$sha" ]];then
    git -c credential.helper= -c "credential.helper=!gh auth git-credential" fetch -q origin "$branch"
    test "$(git rev-parse FETCH_HEAD)" = "$remote_sha"
    if [[ $(git rev-parse FETCH_HEAD^{tree}) == $(git rev-parse HEAD^{tree}) ]];then sha=$remote_sha
    else git merge-base --is-ancestor "$remote_sha" "$sha";fi
  fi
fi
git merge-base --is-ancestor "$main_sha" "$sha"
if [[ $mode == sync ]];then git -c credential.helper= -c "credential.helper=!gh auth git-credential" push origin "$sha:refs/heads/main";exit;fi
if [[ $mode != finish ]];then
  if [[ ! -d node_modules ]]; then npm ci --no-audit --no-fund >"$log" 2>&1;fi
  phase=test
  npm run lint >"$log" 2>&1 && npm test >>"$log" 2>&1 || { tail -15 "$log";exit 1; }
  phase=push
  git -c credential.helper= -c "credential.helper=!gh auth git-credential" push origin "$sha:refs/heads/$branch"
  echo "$branch ${sha:0:8}"
  if [[ $mode == build ]];then exit;fi
fi
phase=actions
for i in {1..30}; do id=$(runid); [[ -n $id ]] && break; sleep 5; done
test -n "$id"
gh run watch "$id" --exit-status --interval 30 >>"$log" 2>&1
metadata=$(gh release view "$tag" --json isDraft,targetCommitish,databaseId)
release_id=$(node -p 'JSON.parse(process.argv[1]).databaseId' "$metadata")
node -e 'const m=JSON.parse(process.argv[1]);if(!m.isDraft||m.targetCommitish!==process.argv[2])process.exit(1)' "$metadata" "$sha"
phase=sign
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
gh run download "$id" -n android -D "$dir"
gh run download "$id" -n mac -D "$dir"
gh run download "$id" -n windows -D "$dir"
ksdir="$HOME/Library/Application Support/Gravilog Android/signing"
source .agents/skills/gravilog-release/scripts/signing-tools.sh
ks=${GRAVILOG_ANDROID_KEYSTORE:-$ksdir/gravilog.p12}
apk="Gravilog-$v-android.apk"
mac="Gravilog-$v-mac-arm64.dmg"
win=Gravilog-Setup-x64.exe
unsigned=$(find "$dir" -name "Gravilog-$v-unsigned.apk" -type f)
for name in "$mac" "$win"; do
  file=$(find "$dir" -name "$name" -type f)
  test -s "$file"
  if [[ $file != "$dir/$name" ]];then mv "$file" "$dir/$name";fi
done
test -s "$unsigned"
(
  export GRAVILOG_ANDROID_KEY_PASSWORD=${GRAVILOG_ANDROID_KEY_PASSWORD:-$(cat "$ksdir/password")}
  "$signer" sign --ks "$ks" --ks-key-alias gravilog --ks-pass env:GRAVILOG_ANDROID_KEY_PASSWORD --out "$dir/$apk" "$unsigned"
)
"$signer" verify --print-certs "$dir/$apk" > "$dir/signature"
grep -Fq "Signer #1 certificate SHA-256 digest: 62a0bc5b40748e817da4553f3e3e3d0cbbb1f8b41ec51a93b7e830e4466405de" "$dir/signature"
phase=verify
(cd "$dir"; shasum -a 256 "$mac" "$win" "$apk" > SHA256SUMS.txt)
for name in "$mac" "$win" "$apk" SHA256SUMS.txt; do
  digest=$(shasum -a 256 "$dir/$name"|cut -d' ' -f1)
  read_digest(){ gh api "repos/$repo/releases/$release_id/assets" --jq ".[]|select(.name==\"$name\")|.digest"; }
  current=$(read_digest)
  if [[ -z $current ]];then gh release upload "$tag" "$dir/$name";current=$(read_digest);fi
  test "$current" = "sha256:$digest"
done
phase=publish
git -c credential.helper= -c "credential.helper=!gh auth git-credential" push origin "$sha:refs/heads/main"
gh release edit "$tag" --draft=false --latest
gh release view "$tag" --json isDraft,url --jq 'select(.isDraft==false)|.url'
