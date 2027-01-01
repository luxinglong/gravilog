$ErrorActionPreference = 'Stop'
$compiler = 'C:\Program Files (x86)\Inno Setup 6\ISCC.exe'
if (!(Test-Path $compiler)) { choco install innosetup --yes --no-progress }
$url='https://github.com/electron/electron/releases/download/v45.6.0'
$zip='electron-v45.6.0-win32-x64.zip'
curl.exe --retry 3 -fLsS "$url/$zip" -o $zip
curl.exe --retry 3 -fLsS "$url/SHASUMS256.txt" -o hashes.txt
$hash=(Get-FileHash $zip).Hash.ToLower()
$official = (Get-Content hashes.txt | Where-Object { ($_.Trim() -split '\s+')[-1].TrimStart('*') -eq $zip })
Write-Output "Computed $hash. Official: $official"
if (!$official -or (($official.Trim() -split '\s+')[0] -ne $hash)) { throw 'Electron digest mismatch' }
$rcedit = npm pack rcedit@4 --silent
tar.exe -xf $rcedit package/bin/rcedit-x64.exe
npm pack katex@0.16.10 --silent
npm pack @highlightjs/cdn-assets@11.9.0 --silent
./scripts/windows/build.ps1 -InnoCompiler $compiler -ElectronZip $zip -ResourceEditor package/bin/rcedit-x64.exe -KatexArchive katex-0.16.10.tgz -HighlightArchive highlightjs-cdn-assets-11.9.0.tgz -ExcalidrawLicense android/EXCALIDRAW-LICENSE
$version=(Get-Content scripts/windows/release.json -Raw | ConvertFrom-Json).version
$setup=(Resolve-Path "dist/windows-$version/Gravilog-Setup-x64.exe").Path
$proc=Start-Process -FilePath $setup -ArgumentList '/VERYSILENT','/NORESTART','/SUPPRESSMSGBOXES',"/DIR=$env:RUNNER_TEMP\Gravilog" -PassThru -Wait
if ($proc.ExitCode -ne 0) { throw 'Installer failed' }
$app="$env:RUNNER_TEMP\Gravilog\resources\app"
if ((Get-Content "$app/package.json" -Raw | ConvertFrom-Json).version -ne $version) { throw 'Wrong version' }
foreach ($file in 'src/editor/clipboard.js','src/editor/clipboard-import.js','src/editor/vendor/marked.umd.js','src/library/epub.js','src/library/vendor/zip-native.min.js','src/library/library.js',
    'src/library/artwork.js','src/library/spines.js','src/library/shelves.js','src/library/browse.js','src/styles/library.css','src/assets/shelf-david.webp','src/assets/shelf-damo.webp',
    'src/tasks/task-store.js','src/tasks/task-center.js','src/editor/checklist.js','src/editor/editor-richtext.js','src/editor/math-editing.js','src/core/state-shell.js','src/storage/diary-encoder.js','src/storage/native-sync.js','src/storage/file-store.js','src/storage/storage-sync.js','src/storage/local-store.js','src/storage/schema.js','src/ui/events.js') {
  if ((Get-FileHash $file).Hash -ne (Get-FileHash "$app/web/$file").Hash) { throw $file }
}

foreach ($file in Get-ChildItem -LiteralPath 'src/canvas/mermaid' -Recurse -File) {
  $relative = [IO.Path]::GetRelativePath((Get-Location).Path, $file.FullName)
  if ((Get-FileHash $file.FullName).Hash -ne (Get-FileHash (Join-Path "$app/web" $relative)).Hash) { throw $relative }
}
