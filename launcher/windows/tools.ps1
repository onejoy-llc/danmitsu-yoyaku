# 予約サーバーの停止・自動起動の設定（start.bat などから呼ばれます）
param([ValidateSet('stop', 'on', 'off')][string]$Mode)
$app = Split-Path -Parent $PSScriptRoot
$node = Join-Path $PSScriptRoot 'node.exe'
$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'DanmitsuYoyaku.lnk'

function Stop-Server {
  Get-Process node -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $node } | Stop-Process -Force -ErrorAction SilentlyContinue
}

switch ($Mode) {
  'stop' { Stop-Server }
  'on' {
    $ws = New-Object -ComObject WScript.Shell
    $s = $ws.CreateShortcut($lnk)
    $s.TargetPath = Join-Path $env:WINDIR 'System32\wscript.exe'
    $s.Arguments = '//nologo "' + (Join-Path $PSScriptRoot 'run-hidden.vbs') + '"'
    $s.WorkingDirectory = $app
    $s.WindowStyle = 7
    $s.Save()
  }
  'off' {
    Remove-Item $lnk -ErrorAction SilentlyContinue
    Stop-Server
  }
}
