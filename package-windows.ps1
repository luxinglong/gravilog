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
$setup = (Resolve-Path 'dist/windows-0.2.20/Gravilog-Setup-x64.exe').Path
$old = "$env:RUNNER_TEMP\prior.exe"
curl.exe --retry 3 -fLsS "https://github.com/luxinglong/gravilog/releases/download/v0.2.19/Gravilog-Setup-x64.exe" -o $old
if ((Get-FileHash $old).Hash.ToLower() -ne 'dd5793451edf0dd060175bf4fba5bfce923af6a4ab6bf7b655eb00bc908cde87') { throw 'Previous setup digest mismatch' }
$prior = Start-Process -FilePath $old -ArgumentList '/VERYSILENT','/NORESTART','/SUPPRESSMSGBOXES',"/DIR=$env:RUNNER_TEMP\Gravilog" -PassThru -Wait
if ($prior.ExitCode -ne 0) { throw 'Previous installer failed' }
$proc=Start-Process -FilePath $setup -ArgumentList '/VERYSILENT','/NORESTART','/SUPPRESSMSGBOXES',"/DIR=$env:RUNNER_TEMP\Gravilog" -PassThru -Wait
if ($proc.ExitCode -ne 0) { throw 'Installer failed' }
$app="$env:RUNNER_TEMP\Gravilog\resources\app"
if ((Get-Content "$app/package.json" -Raw | ConvertFrom-Json).version -ne '0.2.20') { throw 'Wrong version' }
foreach ($file in 'src/editor/editor-richtext.js','src/editor/math-editing.js','src/core/state-shell.js','src/storage/diary-encoder.js','src/storage/native-sync.js','src/storage/file-store.js','src/storage/storage-sync.js','src/storage/local-store.js','src/storage/schema.js','src/ui/events.js') {
  if ((Get-FileHash $file).Hash -ne (Get-FileHash "$app/web/$file").Hash) { throw $file }
}
node smoke-windows.cjs
if ($LASTEXITCODE -ne 0) { throw 'Installed editor smoke test failed' }
$hash = (Get-FileHash $setup).Hash.ToLower()
"$hash  Gravilog-Setup-x64.exe" | Set-Content 'dist/windows-0.2.20/SHA256SUMS.txt' -Encoding ascii
Write-Host "Verified installer $hash"
