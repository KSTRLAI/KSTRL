# Run by Kestrel-Server-Setup.exe before it installs: closes every Kestrel Server on this PC (also under its earlier
# names, Command Server and Launch) and removes the other copies, so exactly one is left: the one being installed.
#
# Closes:  Kestrel-Server.exe / Command-Server.exe / Launch.exe wherever they run from; the server's own processes
#          (its Python runtime and tunnel, under %LOCALAPPDATA%\Launch); and its window (the Edge/Chrome app window
#          that uses %LOCALAPPDATA%\Launch\ui-profile). Never the installer itself, and never your own browser.
# Removes: copies that were running from anywhere but the install folder, the older install folders
#          (Programs\Launch, Programs\Command Server, Programs\Kestrel Server when installing elsewhere) and their
#          shortcuts.
# Keeps:   everything you made: models, accounts, API keys, settings and the downloaded runtime.
param([Parameter(Mandatory = $true)][string]$AppDir)
$ErrorActionPreference = 'SilentlyContinue'
$base = Join-Path $env:LOCALAPPDATA 'Launch'
$log = Join-Path $base 'install-cleanup.log'
New-Item -ItemType Directory -Force $base | Out-Null
function Say($m) { Add-Content -LiteralPath $log -Value ("{0} {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m) }
$app = $AppDir.TrimEnd('\')
$under = { param($path, $dir) $path -and $path.StartsWith($dir.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase) }
$names = 'Kestrel-Server.exe', 'Command-Server.exe', 'Launch.exe'

Say "installing to $app"
$all = @(Get-CimInstance Win32_Process)
$targets = @($all | Where-Object {
    ($names -contains $_.Name) -or
    ((& $under $_.ExecutablePath $base) -and $_.Name -notlike '*Setup*' -and $_.Name -notlike 'unins*') -or
    (($_.Name -eq 'msedge.exe' -or $_.Name -eq 'chrome.exe') -and $_.CommandLine -like "*$base\ui-profile*")
})
$copies = @($targets | Where-Object { $names -contains $_.Name } | ForEach-Object { $_.ExecutablePath } | Where-Object { $_ } | Sort-Object -Unique)
foreach ($p in $targets) {
    Say "closing $($p.Name) (pid $($p.ProcessId)) $($p.ExecutablePath)"
    Stop-Process -Id $p.ProcessId -Force
}
if ($targets.Count) {
    $ids = @($targets | ForEach-Object { $_.ProcessId })
    for ($i = 0; $i -lt 40 -and (Get-Process -Id $ids -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 500 }
}

# Other copies: the ones that were running from somewhere else, and the older install folders.
foreach ($e in $copies) {
    if (-not (& $under $e $app)) {
        for ($i = 0; $i -lt 20 -and (Test-Path -LiteralPath $e); $i++) { Remove-Item -LiteralPath $e -Force; if (Test-Path -LiteralPath $e) { Start-Sleep -Milliseconds 500 } }
        Say "removed the copy at $e$(if (Test-Path -LiteralPath $e) { ' (FAILED: still there)' })"
    }
}
$programs = Join-Path $env:LOCALAPPDATA 'Programs'
foreach ($d in 'Launch', 'Command Server', 'Kestrel Server') {
    $p = Join-Path $programs $d
    if ((Test-Path -LiteralPath $p) -and $p -ne $app) {
        Remove-Item -LiteralPath $p -Recurse -Force
        Say "removed the older install folder $p$(if (Test-Path -LiteralPath $p) { ' (FAILED: still there)' })"
    }
}
$menu = [Environment]::GetFolderPath('Programs'); $desk = [Environment]::GetFolderPath('Desktop')
foreach ($l in 'Launch.lnk', 'Command Server.lnk') {
    foreach ($f in (Join-Path $menu $l), (Join-Path $desk $l)) { if (Test-Path -LiteralPath $f) { Remove-Item -LiteralPath $f -Force; Say "removed the shortcut $f" } }
}
Say "done"
exit 0
