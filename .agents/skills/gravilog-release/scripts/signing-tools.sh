# Sourced only for signing. Prefer the existing SDK and JDK.
tools="${XDG_CACHE_HOME:-$HOME/.cache}/gravilog-release"
mkdir -p "$tools"
if [[ ! -x ${JAVA_HOME:-/nonexistent}/bin/java ]];then
  JAVA_HOME=$(/usr/libexec/java_home -v 17 2>/dev/null || true)
fi
if [[ ! -x ${JAVA_HOME:-/nonexistent}/bin/java ]];then
  if [[ $(uname -sm) != 'Darwin arm64' ]];then echo 'Set JAVA_HOME to JDK 17';exit 1;fi
  if [[ ! -x "$tools/jre/Contents/Home/bin/java" ]];then
    echo 'Preparing portable Temurin 17 runtime'
    mkdir -p "$dir/jre"
    (
      cd "$dir"
      gh release download --repo adoptium/temurin17-binaries --pattern 'OpenJDK17U-jre_aarch64_mac_hotspot_*.tar.gz' --pattern 'OpenJDK17U-jre_aarch64_mac_hotspot_*.tar.gz.sha256.txt'
      shasum -a 256 -c ./*.sha256.txt
      tar -xzf ./OpenJDK17U-*.tar.gz --strip-components=1 -C jre
      test -x jre/Contents/Home/bin/java
      mv jre "$tools/jre"
    )
  fi
  JAVA_HOME="$tools/jre/Contents/Home"
fi
export JAVA_HOME
export PATH="$JAVA_HOME/bin:$PATH"
signer=${APKSIGNER:-${ANDROID_HOME:-$HOME/Library/Android/sdk}/build-tools/35.0.0/apksigner}
if [[ ! -x $signer ]];then
  [[ $(uname -s) == Darwin ]] || { echo 'Set APKSIGNER';exit 1; }
  signer="$tools/build-tools-35/apksigner"
  if [[ ! -x $signer ]];then
    echo 'Preparing Android Build Tools 35.0.0'
    python3 - "$dir" "$tools" <<'PY'
import hashlib, pathlib, shutil, sys, urllib.request, xml.etree.ElementTree as ET, zipfile
tmp,cache=map(pathlib.Path,sys.argv[1:])
base='https://dl.google.com/android/repository/'
root=ET.fromstring(urllib.request.urlopen(base+'repository2-1.xml',timeout=60).read())
package=next(p for p in root if p.get('path')=='build-tools;35.0.0')
archive=next(a for a in package.iter('archive') if a.findtext('host-os')=='macosx')
url=archive.findtext('complete/url')
if '/' in url or not url.endswith('.zip'):raise ValueError('Unexpected SDK URL')
file=tmp/'tools.zip'
urllib.request.urlretrieve(base+url,file)
expected=archive.findtext('complete/checksum')
if hashlib.sha1(file.read_bytes()).hexdigest()!=expected:raise ValueError('SDK download mismatch')
with zipfile.ZipFile(file) as z:
    for item in ['apksigner','lib/apksigner.jar','NOTICE.txt']:
        name=next(n for n in z.namelist() if n.split('/',1)[-1]==item)
        dest=tmp/'tools'/item
        dest.parent.mkdir(exist_ok=True,parents=True)
        dest.write_bytes(z.read(name))
    (tmp/'tools/apksigner').chmod(0o755)
shutil.move(str(tmp/'tools'),str(cache/'build-tools-35'))
PY
  fi
fi
