#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}
: "${sdk:?Set ANDROID_HOME to an Android SDK containing platform 35 and build tools 35.0.0}"
: "${JAVA_HOME:?Set JAVA_HOME to a JDK 17 installation}"
: "${GRAVILOG_ANDROID_KEYSTORE:?Set GRAVILOG_ANDROID_KEYSTORE to your Android signing keystore}"
: "${GRAVILOG_ANDROID_KEY_PASSWORD:?Set GRAVILOG_ANDROID_KEY_PASSWORD to the keystore password}"
export JAVA_HOME GRAVILOG_ANDROID_KEY_PASSWORD
export PATH="$JAVA_HOME/bin:$PATH"
build_tools="$sdk/build-tools/35.0.0"
platform="$sdk/platforms/android-35/android.jar"
stage=$(mktemp -d "${TMPDIR:-/tmp}/gravilog-android.XXXXXX")
trap 'rm -rf "$stage"' EXIT

version=$(node -p 'require("node:fs").readFileSync("android/version.txt", "utf8").trim()')
version_code=$(node -p 'require("node:fs").readFileSync("android/version.txt", "utf8").trim().split(".").map(Number).reduce((code, part) => code * 1000 + part, 0)')
mkdir -p "$stage/assets" "$stage/classes" "$stage/dex" dist
client_id=${GRAVILOG_ONEDRIVE_CLIENT_ID:-}
if [[ -n "$client_id" ]]; then
  if [[ ! "$client_id" =~ ^[[:xdigit:]]{8}-[[:xdigit:]]{4}-[[:xdigit:]]{4}-[[:xdigit:]]{4}-[[:xdigit:]]{12}$ ]]; then
    printf '%s\n' 'GRAVILOG_ONEDRIVE_CLIENT_ID must be a Microsoft application (client) ID.' >&2
    exit 1
  fi
  printf '%s' "$client_id" > "$stage/assets/onedrive-client-id"
fi
node scripts/stage-android-web.mjs "$stage/assets/web"
# Use the PNG frame from the same macOS icon used by the desktop packages.
mkdir -p "$stage/res/drawable-nodpi"
if [[ -d android/res ]]; then cp -R android/res/. "$stage/res/"; fi
node - "$stage/res/drawable-nodpi/gravilog_icon.png" <<'NODE'
const fs = require('node:fs');
const { getMacIcon } = require('./desktop/mac-icon.cjs');
fs.writeFileSync(process.argv[2], getMacIcon(fs.readFileSync('desktop/Gravilog.icns')));
NODE
"$build_tools/aapt2" compile --dir "$stage/res" -o "$stage/resources.zip"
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
apk="dist/Gravilog-$version-android$suffix.apk"
"$build_tools/apksigner" sign --ks "$GRAVILOG_ANDROID_KEYSTORE" --ks-key-alias gravilog \
  --ks-pass env:GRAVILOG_ANDROID_KEY_PASSWORD --out "$stage/signed.apk" "$stage/aligned.apk"
"$build_tools/apksigner" verify "$stage/signed.apk"
mv "$stage/signed.apk" "$apk"
printf '%s\n' "$root/$apk"
