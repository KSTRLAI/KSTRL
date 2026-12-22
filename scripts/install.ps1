# Kestrel CLI installer for Windows:  [Net.ServicePointManager]::SecurityProtocol='Tls12'; irm https://github.com/KSTRLAI/KSTRL/releases/latest/download/install.ps1 | iex
# Puts the kestrel command (and cmdr, its name while the app was called Command) in %LOCALAPPDATA%\Kestrel and on your PATH. Uses your Node.js (18+) if you have it,
# otherwise downloads a private copy from nodejs.org and checks its SHA-256 first.
$ErrorActionPreference = 'Stop'
# Windows PowerShell 5.1 can default to TLS 1.0, which GitHub closes the connection on.
try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch {}
$ProgressPreference = 'SilentlyContinue'
$base = if ($env:KESTREL_BASE) { $env:KESTREL_BASE } else { 'https://github.com/KSTRLAI/KSTRL/releases/latest/download' }
$root = Join-Path $env:LOCALAPPDATA 'Kestrel'  # the same folder under every name the app has had
$cli = Join-Path $root 'cli'
$bin = Join-Path $root 'bin'
New-Item -ItemType Directory -Force -Path $cli, $bin | Out-Null
Write-Host ''
Write-Host '  Installing Kestrel CLI...' -ForegroundColor Blue

Invoke-WebRequest "$base/kestrel.cjs" -OutFile (Join-Path $cli 'kestrel.cjs') -UseBasicParsing
$yml = Join-Path $cli 'latest.yml'
Invoke-WebRequest "$base/latest.yml" -OutFile $yml -UseBasicParsing
$ver = ((Get-Content $yml | Where-Object { $_ -match '^version:' } | Select-Object -First 1) -replace '^version:\s*', '').Trim()
Remove-Item $yml -Force

$node = $null
$sys = Get-Command node -ErrorAction SilentlyContinue
if ($sys) {
  $v = (& $sys.Source -v) -replace '^v', ''
  if ([int]($v.Split('.')[0]) -ge 18) { $node = $sys.Source }
}
if (-not $node) {
  $nv = '22.20.0'
  $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
  $name = "node-v$nv-win-$arch"
  $nd = Join-Path $root 'node'
  $node = Join-Path $nd 'node.exe'
  if (-not (Test-Path $node)) {
    Write-Host '  Downloading Node.js for Kestrel (about 30 MB)...'
    $tmp = Join-Path $env:TEMP ('kestrel-' + [guid]::NewGuid())
    New-Item -ItemType Directory -Path $tmp | Out-Null
    $zip = Join-Path $tmp "$name.zip"
    $sums = Join-Path $tmp 'SHASUMS256.txt'
    Invoke-WebRequest "https://nodejs.org/dist/v$nv/$name.zip" -OutFile $zip -UseBasicParsing
    Invoke-WebRequest "https://nodejs.org/dist/v$nv/SHASUMS256.txt" -OutFile $sums -UseBasicParsing
    $want = ((Get-Content $sums | Where-Object { $_ -match " $name\.zip$" } | Select-Object -First 1) -split '\s+')[0]
    $got = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
    if ($want -ne $got) { throw 'The Node.js download did not match its published checksum, so it was not used. Try again.' }
    Expand-Archive $zip -DestinationPath $tmp -Force
    New-Item -ItemType Directory -Force -Path $nd | Out-Null
    Copy-Item (Join-Path $tmp "$name\node.exe") $node -Force
    Remove-Item $tmp -Recurse -Force
  }
}

$cmd = "@echo off`r`nchcp 65001 >nul`r`nsetlocal`r`nset KESTREL_VERSION=$ver`r`n`"$node`" `"$cli\kestrel.cjs`" %*`r`n"
foreach ($n in 'cmdr', 'kestrel') { [IO.File]::WriteAllText((Join-Path $bin "$n.cmd"), $cmd, (New-Object Text.UTF8Encoding $false)) }

$p = [Environment]::GetEnvironmentVariable('Path', 'User')
if (-not $p) { $p = '' }
if (($p -split ';') -notcontains $bin) {
  [Environment]::SetEnvironmentVariable('Path', ($p.TrimEnd(';') + ';' + $bin).TrimStart(';'), 'User')
}
if (($env:Path -split ';') -notcontains $bin) { $env:Path = "$env:Path;$bin" }

Write-Host "  Kestrel CLI $ver is installed." -ForegroundColor Green
Write-Host '  Open a project folder in a terminal and type: kestrel'
Write-Host ''
