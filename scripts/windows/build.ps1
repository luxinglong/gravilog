param(
    [Parameter(Mandatory = $true)][string]$InnoCompiler,
    [Parameter(Mandatory = $true)][string]$ElectronZip,
    [Parameter(Mandatory = $true)][string]$ResourceEditor,
    [Parameter(Mandatory = $true)][string]$KatexArchive,
    [Parameter(Mandatory = $true)][string]$HighlightArchive,
    [Parameter(Mandatory = $true)][string]$ExcalidrawLicense,
    [string]$UnpackedDirectory
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$compiler = (Resolve-Path -LiteralPath $InnoCompiler).Path
$electron = (Resolve-Path -LiteralPath $ElectronZip).Path
$rcedit = (Resolve-Path -LiteralPath $ResourceEditor).Path
$katex = (Resolve-Path -LiteralPath $KatexArchive).Path
$highlight = (Resolve-Path -LiteralPath $HighlightArchive).Path
$canvasLicense = (Resolve-Path -LiteralPath $ExcalidrawLicense).Path
$version = (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'release.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
$output = Join-Path $root "dist/windows-$version"
$utf8 = [System.Text.UTF8Encoding]::new($false)

$stage = Join-Path $output ('windows-stage-' + [guid]::NewGuid().ToString('N'))
$runtime = Join-Path $stage 'runtime'
$app = Join-Path $runtime 'resources/app'
$web = Join-Path $app 'web'
New-Item -ItemType Directory -Path $runtime -Force | Out-Null
try {
    & tar.exe -xf $electron -C $runtime
    if ($LASTEXITCODE -ne 0) { throw 'Electron extraction failed.' }
    New-Item -ItemType Directory -Path $web -Force | Out-Null
    $manifest = @{ name = 'gravilog'; productName = 'Gravilog'; version = $version; main = 'main.cjs' }
    Copy-Item -LiteralPath (Join-Path $root 'index.html'), (Join-Path $root 'src') -Destination $web -Recurse

    $vendor = Join-Path $web 'vendor'
    $katexFiles = Join-Path $vendor 'katex'
    $highlightFiles = Join-Path $vendor 'highlight'
    New-Item -ItemType Directory -Path $katexFiles, $highlightFiles -Force | Out-Null
    & tar.exe -xf $katex -C $katexFiles --strip-components 2 package/dist/katex.min.js package/dist/katex.min.css package/dist/fonts
    if ($LASTEXITCODE -ne 0) { throw 'KaTeX extraction failed.' }
    & tar.exe -xf $katex -C $katexFiles --strip-components 1 package/LICENSE
    if ($LASTEXITCODE -ne 0) { throw 'KaTeX license extraction failed.' }
    & tar.exe -xf $highlight -C $highlightFiles --strip-components 1 package/highlight.min.js package/styles/github.min.css package/languages package/LICENSE
    if ($LASTEXITCODE -ne 0) { throw 'highlight.js extraction failed.' }

    $excalidraw = Join-Path $root 'node_modules/@excalidraw/excalidraw'
    $canvasFiles = Join-Path $vendor 'excalidraw'
    New-Item -ItemType Directory -Path $canvasFiles | Out-Null
    Copy-Item -LiteralPath (Join-Path $excalidraw 'dist/prod/fonts') -Destination $canvasFiles -Recurse
    Copy-Item -LiteralPath $canvasLicense -Destination (Join-Path $canvasFiles 'LICENSE')
    $htmlPath = Join-Path $web 'index.html'
    $html = [IO.File]::ReadAllText($htmlPath)
    $html = $html.Replace('https://cdn.jsdelivr.net/npm/katex@0.16.10/dist/', './vendor/katex/')
    $html = $html.Replace('https://cdn.jsdelivr.net/gh/highlightjs/cdn-release@11.9.0/build/', './vendor/highlight/')
    $html = $html.Replace('</head>', '<link rel="stylesheet" href="./titlebar.css"><script>window.EXCALIDRAW_ASSET_PATH = new URL("./vendor/excalidraw/", location.href).href;</script></head>')
    $html = $html.Replace('</body>', '<script src="./settings.js"></script></body>')
    [IO.File]::WriteAllText($htmlPath, $html, $utf8)

    $launcher = Join-Path $runtime 'electron.exe'
    $icon = Join-Path $app 'gravilog.ico'
    $macIcon = Join-Path $root 'desktop/Gravilog.icns'
    $webIcon = Join-Path $web 'gravilog.png'
    $iconProfile = Join-Path $stage 'icon-profile'
    $iconManifest = @{ name = 'gravilog-icon-builder'; main = 'build-icon.cjs' }
    $manifestPath = Join-Path $app 'package.json'
    [IO.File]::WriteAllText($manifestPath, ($iconManifest | ConvertTo-Json), $utf8)
    $iconScript = Join-Path $app 'build-icon.cjs'
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'build-icon.cjs') -Destination $iconScript
    Copy-Item -LiteralPath (Join-Path $root 'desktop/mac-icon.cjs') -Destination $app
    $iconArgs = @(('--icon-icns="' + $macIcon + '"'), ('--icon-ico="' + $icon + '"'), ('--icon-png="' + $webIcon + '"'), ('--user-data-dir="' + $iconProfile + '"'))
    $iconProcess = Start-Process -FilePath $launcher -ArgumentList $iconArgs -WindowStyle Hidden -PassThru
    if (!$iconProcess.WaitForExit(30000)) {
        $iconProcess.Kill()
        throw 'Icon generation timed out.'
    }
    if ($iconProcess.ExitCode -ne 0 -or !(Test-Path -LiteralPath $icon) -or !(Test-Path -LiteralPath $webIcon)) { throw 'Icon generation failed.' }
    Remove-Item -LiteralPath $iconScript, (Join-Path $app 'mac-icon.cjs')
    [IO.File]::WriteAllText($manifestPath, ($manifest | ConvertTo-Json), $utf8)
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'main.cjs'), (Join-Path $PSScriptRoot 'preload.cjs'), (Join-Path $PSScriptRoot 'release.json'), (Join-Path $root 'desktop/release-info.cjs'), (Join-Path $root 'desktop/download.cjs'), (Join-Path $root 'desktop/windows-update.cjs'), (Join-Path $root 'desktop/sync-directory.cjs'), (Join-Path $root 'desktop/journal-db.cjs'), (Join-Path $root 'desktop/editor-menu.cjs'), (Join-Path $root 'desktop/douban.cjs'), (Join-Path $root 'desktop/library-sources.cjs') -Destination $app
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'titlebar.css'), (Join-Path $PSScriptRoot 'settings.js') -Destination $web
    # The icon builder's Electron helpers may still hold its executable open.
    # Edit a fresh copy and never package a partially updated executable.
    $product = Join-Path $runtime 'Gravilog.exe'
    for ($attempt = 1; $attempt -le 4; $attempt++) {
        Copy-Item -LiteralPath $launcher -Destination $product -Force
        & $rcedit $product --set-icon $icon --set-version-string FileDescription 'Gravilog' --set-version-string ProductName 'Gravilog' --set-version-string OriginalFilename 'Gravilog.exe' --set-file-version $version --set-product-version $version
        if ($LASTEXITCODE -eq 0) { break }
        if ($attempt -eq 4) { throw "Electron executable metadata update failed (exit $LASTEXITCODE)." }
        Start-Sleep -Seconds $attempt
    }
    $metadata = [Diagnostics.FileVersionInfo]::GetVersionInfo($product)
    if ($metadata.ProductName -ne 'Gravilog' -or $metadata.ProductVersion -notin @($version, "$version.0")) {
        throw "Unexpected Windows executable metadata: $($metadata.ProductName) $($metadata.ProductVersion)"
    }
    Remove-Item -LiteralPath $launcher
    if ($UnpackedDirectory) {
        if (Test-Path -LiteralPath $UnpackedDirectory) { throw 'Unpacked output directory already exists.' }
        Copy-Item -LiteralPath $runtime -Destination $UnpackedDirectory -Recurse
    }

    & $compiler "/DAppVersion=$version" "/DStageDir=$runtime" "/O$stage" (Join-Path $PSScriptRoot 'gravilog.iss')
    if ($LASTEXITCODE -ne 0) { throw 'Installer compilation failed.' }
    Move-Item -LiteralPath (Join-Path $stage 'Gravilog-Setup-x64.exe') -Destination $output -Force
} finally {
    $resolvedStage = (Resolve-Path -LiteralPath $stage).Path
    if ((Split-Path -Parent $resolvedStage) -eq (Resolve-Path -LiteralPath $output).Path) {
        Remove-Item -LiteralPath $resolvedStage -Recurse -Force
    }
}
