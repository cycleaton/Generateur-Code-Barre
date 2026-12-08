# Construit les deux versions de l'application, sans rien installer :
#   - GenerateurCodeBarre.html : page web autonome (un seul fichier, fonctionne hors ligne)
#   - GenerateurCodeBarre.exe  : application Windows (meme interface, avec la page integree)
#
# Utilisation :  powershell -ExecutionPolicy Bypass -File build.ps1

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$web = Join-Path $root 'src\web'
$win = Join-Path $root 'src\windows'
$vendor = Join-Path $root 'vendor'
$utf8 = New-Object System.Text.UTF8Encoding($false)

function Read-Text($path) { [System.IO.File]::ReadAllText($path, [System.Text.Encoding]::UTF8) }

# ---------- 1. Page web autonome ----------
Write-Host '1/2  Assemblage de la page web autonome...'
$html = Read-Text (Join-Path $web 'index.html')

$css = Read-Text (Join-Path $web 'styles.css')
$html = $html.Replace('<link rel="stylesheet" href="styles.css">', "<style>`n$css</style>")

$scripts = [ordered]@{
  '../../vendor/bwip-js/bwip-js-min.js' = Join-Path $vendor 'bwip-js\bwip-js-min.js'
  'formats.js'   = Join-Path $web 'formats.js'
  'exporters.js' = Join-Path $web 'exporters.js'
  'app.js'       = Join-Path $web 'app.js'
}
foreach ($src in $scripts.Keys) {
  $tag = '<script src="' + $src + '"></script>'
  if (-not $html.Contains($tag)) { throw "Balise introuvable dans index.html : $tag" }
  $code = (Read-Text $scripts[$src]).Replace('</script', '<\/script')
  $html = $html.Replace($tag, "<script>`n$code`n</script>")
}

$logo = [Convert]::ToBase64String([System.IO.File]::ReadAllBytes((Join-Path $web 'assets\logo-192.png')))
$html = $html.Replace('assets/logo-192.png', "data:image/png;base64,$logo")

$htmlOut = Join-Path $root 'GenerateurCodeBarre.html'
[System.IO.File]::WriteAllText($htmlOut, $html, $utf8)
Write-Host ("     -> GenerateurCodeBarre.html ({0:N0} Ko)" -f ((Get-Item $htmlOut).Length / 1KB))

# ---------- 2. Application Windows ----------
Write-Host '2/2  Compilation de l''application Windows...'
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { $csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe' }
if (-not (Test-Path $csc)) { throw 'Compilateur C# introuvable (.NET Framework 4 requis).' }

$wv = Join-Path $vendor 'webview2'
$exeOut = Join-Path $root 'GenerateurCodeBarre.exe'
$cscArgs = @(
  '/nologo', '/target:winexe', '/platform:anycpu', '/optimize+', '/utf8output', '/codepage:65001',
  "/out:$exeOut",
  "/win32icon:$(Join-Path $win 'logo.ico')",
  "/win32manifest:$(Join-Path $win 'app.manifest')",
  '/r:System.dll', '/r:System.Drawing.dll', '/r:System.Windows.Forms.dll', '/r:System.Web.Extensions.dll',
  "/r:$(Join-Path $wv 'Microsoft.Web.WebView2.Core.dll')",
  "/r:$(Join-Path $wv 'Microsoft.Web.WebView2.WinForms.dll')",
  "/resource:$htmlOut,GenerateurCodeBarre.app.html",
  "/resource:$(Join-Path $wv 'Microsoft.Web.WebView2.Core.dll'),GenerateurCodeBarre.Microsoft.Web.WebView2.Core.dll",
  "/resource:$(Join-Path $wv 'Microsoft.Web.WebView2.WinForms.dll'),GenerateurCodeBarre.Microsoft.Web.WebView2.WinForms.dll",
  "/resource:$(Join-Path $wv 'x64\WebView2Loader.dll'),GenerateurCodeBarre.WebView2Loader.x64.dll",
  "/resource:$(Join-Path $wv 'x86\WebView2Loader.dll'),GenerateurCodeBarre.WebView2Loader.x86.dll",
  "/resource:$(Join-Path $wv 'arm64\WebView2Loader.dll'),GenerateurCodeBarre.WebView2Loader.arm64.dll",
  (Join-Path $win 'Program.cs')
)
& $csc $cscArgs
if ($LASTEXITCODE -ne 0) { throw "La compilation a echoue (code $LASTEXITCODE)." }
Write-Host ("     -> GenerateurCodeBarre.exe ({0:N0} Ko)" -f ((Get-Item $exeOut).Length / 1KB))
Write-Host 'Termine.'
