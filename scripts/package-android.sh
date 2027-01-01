#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}
: "${sdk:?Set ANDROID_HOME to an Android SDK containing platform 35 and build tools 35.0.0}"
: "${JAVA_HOME:?Set JAVA_HOME to a JDK 17 installation}"
if [[ ${1:-} != --unsigned ]]; then
: "${GRAVILOG_ANDROID_KEYSTORE:?Set GRAVILOG_ANDROID_KEYSTORE to your Android signing keystore}"
: "${GRAVILOG_ANDROID_KEY_PASSWORD:?Set GRAVILOG_ANDROID_KEY_PASSWORD to the keystore password}"
fi
export JAVA_HOME GRAVILOG_ANDROID_KEY_PASSWORD
export PATH="$JAVA_HOME/bin:$PATH"
build_tools="$sdk/build-tools/35.0.0"
platform="$sdk/platforms/android-35/android.jar"
stage=$(mktemp -d "${TMPDIR:-/tmp}/gravilog-android.XXXXXX")
trap 'rm -rf "$stage"' EXIT

version=$(node -p 'require("node:fs").readFileSync("android/version.txt", "utf8").trim()')
version_code=$(node -p 'require("node:fs").readFileSync("android/version.txt", "utf8").trim().split(".").map(Number).reduce((code, part) => code * 1000 + part, 0)')
mkdir -p "$stage/assets" "$stage/classes" "$stage/dex" dist
# Public Microsoft application ID. A custom distribution can override it or
# explicitly set an empty value to prompt for its own registration on device.
# GitHub Actions expands a missing repository variable to the empty string.
# Official builds must always include the public registration.
if [[ ${GITHUB_REPOSITORY:-} == luxinglong/gravilog && -z ${GRAVILOG_ONEDRIVE_CLIENT_ID:-} ]]; then
  unset GRAVILOG_ONEDRIVE_CLIENT_ID
fi
client_id=${GRAVILOG_ONEDRIVE_CLIENT_ID-35f77ac3-f777-4f6a-add3-003019c43ab3}
if [[ -n "$client_id" ]]; then
  if [[ ! "$client_id" =~ ^[[:xdigit:]]{8}-[[:xdigit:]]{4}-[[:xdigit:]]{4}-[[:xdigit:]]{4}-[[:xdigit:]]{12}$ ]]; then
    printf '%s\n' 'GRAVILOG_ONEDRIVE_CLIENT_ID must be a Microsoft application (client) ID.' >&2
    exit 1
  fi
  printf '%s' "$client_id" > "$stage/assets/onedrive-client-id"
fi
node scripts/stage-android-web.mjs "$stage/assets/web"
"$build_tools/aapt2" compile --dir android/res -o "$stage/resources.zip"
debug=()
suffix=''
if [[ ${GRAVILOG_ANDROID_DEBUG:-0} == 1 ]]; then
  debug=(--debug-mode)
  suffix=-debug
fi
"$build_tools/aapt2" link -I "$platform" --manifest android/AndroidManifest.xml \
  --min-sdk-version 30 --target-sdk-version 35 --version-code "$version_code" --version-name "$version" \
  ${debug[@]+"${debug[@]}"} -A "$stage/assets" -o "$stage/app.apk" "$stage/resources.zip"
"$JAVA_HOME/bin/javac" --release 11 -cp "$platform" -d "$stage/classes" android/src/app/gravilog/mobile/*.java
"$JAVA_HOME/bin/jar" cf "$stage/classes.jar" -C "$stage/classes" .
"$build_tools/d8" --release --lib "$platform" --min-api 30 --output "$stage/dex" "$stage/classes.jar"
(cd "$stage/dex" && zip -q "$stage/app.apk" classes.dex)
"$build_tools/zipalign" -f 4 "$stage/app.apk" "$stage/aligned.apk"
if [[ -n "$client_id" ]]; then
  test "$(unzip -p "$stage/aligned.apk" assets/onedrive-client-id)" = "$client_id"
  unzip -p "$stage/aligned.apk" assets/web/index.html | grep 'onedrive-sync.js' >/dev/null
  unzip -tq "$stage/aligned.apk" assets/web/onedrive-picker.js assets/web/onedrive-sync.js
fi
for file in src/library/*.js src/assets/shelf-david.webp src/assets/shelf-damo.webp src/styles/library.css src/canvas/mermaid/*.{css,html,js} src/canvas/mermaid/engines/*.min.js; do
  unzip -p "$stage/aligned.apk" "assets/web/$file" | cmp - "$file"
done
if [[ ${1:-} == --unsigned ]]; then
  mv "$stage/aligned.apk" "dist/Gravilog-$version-unsigned.apk"
  exit 0
fi
apk="dist/Gravilog-$version-android$suffix.apk"
"$build_tools/apksigner" sign --ks "$GRAVILOG_ANDROID_KEYSTORE" --ks-key-alias gravilog \
  --ks-pass env:GRAVILOG_ANDROID_KEY_PASSWORD --out "$stage/signed.apk" "$stage/aligned.apk"
"$build_tools/apksigner" verify "$stage/signed.apk"
mv "$stage/signed.apk" "$apk"
printf '%s\n' "$root/$apk"
