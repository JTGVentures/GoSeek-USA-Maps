# Installs the app silently on a real Windows machine, checks what the installer did, starts the
# app once, then uninstalls and checks that the app is gone and the user's data is still there.
param([Parameter(Mandatory = $true)][string]$Setup)
$ErrorActionPreference = 'Stop'
$name = 'GoSeek Offline Maps'
$fails = @()
function Check($what, $ok) { if ($ok) { Write-Host "PASS $what" } else { Write-Host "FAIL $what"; $script:fails += $what } }

$inst = Join-Path $env:LOCALAPPDATA "Programs\$name"
$start = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\$name"
$desktop = [Environment]::GetFolderPath('Desktop')
$docs = [Environment]::GetFolderPath('MyDocuments')
$data = Join-Path $docs $name
$key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\GoSeekOfflineMaps'

Write-Host "Installing $Setup"
$p = Start-Process -FilePath $Setup -ArgumentList '/S' -Wait -PassThru
Check 'installer exits cleanly' ($p.ExitCode -eq 0)
Check 'program file is installed' (Test-Path "$inst\$name.exe")
Check 'uninstaller is installed' (Test-Path "$inst\Uninstall.exe")
Check 'how-to guide is installed' (Test-Path "$inst\How to use $name.html")
Check 'app code is installed' (Test-Path "$inst\resources\app\main\main.js")
Check 'Start menu shortcut for the app' (Test-Path "$start\$name.lnk")
Check 'Start menu shortcut for the guide' (Test-Path "$start\How to use $name.lnk")
Check 'desktop shortcut for the app' (Test-Path "$desktop\$name.lnk")
Check 'desktop shortcut for the guide' (Test-Path "$desktop\How to use $name.lnk")
$reg = Get-ItemProperty -Path $key -ErrorAction SilentlyContinue
Check 'listed under installed apps' ($null -ne $reg -and $reg.DisplayName -eq $name)
Check 'publisher and version are recorded' ($null -ne $reg -and $reg.Publisher -eq 'JTG Ventures' -and $reg.DisplayVersion -match '^\d+\.\d+\.\d+$')
$choice = Join-Path $env:APPDATA "$name\datadir.txt"
Check 'data folder choice is written' (Test-Path $choice)
if (Test-Path $choice) { $text = (Get-Content -Path $choice -Encoding Unicode -Raw).Trim(); Write-Host "data folder: $text"; Check 'data folder is in Documents by default' ($text -eq $data) }
Check 'data folder is created' (Test-Path $data)

Write-Host 'Starting the installed app'
$app = Start-Process -FilePath "$inst\$name.exe" -PassThru
Start-Sleep -Seconds 25
$alive = -not $app.HasExited
Check 'the installed app starts and stays open' $alive
Check 'the app created its data file in the chosen folder' (Test-Path "$data\places.db")
$title = (Get-Process -Id $app.Id -ErrorAction SilentlyContinue).MainWindowTitle
Write-Host "window title: $title"
Check 'the window title is right' ($title -eq $name)
Get-Process | Where-Object { $_.Path -like "$inst*" } | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 4

Write-Host 'Uninstalling'
$u = Start-Process -FilePath "$inst\Uninstall.exe" -ArgumentList '/S', "_?=$inst" -Wait -PassThru
Check 'uninstaller exits cleanly' ($u.ExitCode -eq 0)
Check 'program file is removed' (-not (Test-Path "$inst\$name.exe"))
Check 'app code is removed' (-not (Test-Path "$inst\resources"))
Check 'Start menu shortcuts are removed' (-not (Test-Path "$start\$name.lnk"))
Check 'desktop shortcuts are removed' (-not (Test-Path "$desktop\$name.lnk") -and -not (Test-Path "$desktop\How to use $name.lnk"))
Check 'removed from installed apps' (-not (Test-Path $key))
Check 'maps and data are kept after uninstall' (Test-Path "$data\places.db")

Write-Host "failed: $($fails.Count)"
if ($fails.Count -gt 0) { exit 1 }
