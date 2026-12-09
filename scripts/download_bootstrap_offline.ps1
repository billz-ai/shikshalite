# Downloads Bootstrap 5.3.9 & Bootstrap Icons 1.13.2 into backend\static\vendor for 100% offline campus use
$ErrorActionPreference = "Stop"
$vendorDir = Join-Path $PSScriptRoot "..\backend\static\vendor"
$fontsDir  = Join-Path $vendorDir "fonts"
New-Item -ItemType Directory -Force -Path $fontsDir | Out-Null

$downloads = @(
  @{ Url = "https://cdn.jsdelivr.net/npm/bootstrap@5.3.9/dist/css/bootstrap.min.css"; Out = Join-Path $vendorDir "bootstrap.min.css" },
  @{ Url = "https://cdn.jsdelivr.net/npm/bootstrap@5.3.9/dist/js/bootstrap.bundle.min.js"; Out = Join-Path $vendorDir "bootstrap.bundle.min.js" },
  @{ Url = "https://cdn.jsdelivr.net/npm/bootstrap-icons@1.13.2/font/bootstrap-icons.min.css"; Out = Join-Path $vendorDir "bootstrap-icons.min.css" },
  @{ Url = "https://cdn.jsdelivr.net/npm/bootstrap-icons@1.13.2/font/fonts/bootstrap-icons.woff2"; Out = Join-Path $fontsDir "bootstrap-icons.woff2" },
  @{ Url = "https://cdn.jsdelivr.net/npm/bootstrap-icons@1.13.2/font/fonts/bootstrap-icons.woff"; Out = Join-Path $fontsDir "bootstrap-icons.woff" }
)

foreach ($item in $downloads) {
  Write-Host "Downloading $($item.Url) ..." -ForegroundColor Cyan
  Invoke-WebRequest -Uri $item.Url -OutFile $item.Out
}

Write-Host "Done! Local offline Bootstrap 5.3.9 assets saved to $vendorDir" -ForegroundColor Green
