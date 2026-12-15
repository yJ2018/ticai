# ticai 爬虫本机看门狗：每 10 分钟由 Windows 计划任务触发。
#
# 做两件事：
#   1. supervisor 不在就重新拉起（2026-12-14 21:36 整组进程消失、数据停更 7 小时）；
#   2. 查库里的数据新鲜度（node scripts\crawl-watch.mjs --db），异常写告警日志 + 弹窗。
#
# 注册（一次性）：
#   schtasks /Create /F /TN ticai-crawl-watchdog /SC MINUTE /MO 10 ^
#     /TR "powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File D:\ticai\scripts\crawl-watchdog.ps1"
# 日志：.tmp\crawl-watchdog.log
$ErrorActionPreference = 'Continue'

$root = Split-Path -Parent $PSScriptRoot
$logFile = Join-Path $root '.tmp\crawl-watchdog.log'
$stateFile = Join-Path $root '.tmp\crawl-watchdog-state.txt'

function Write-Log([string]$message) {
  $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $message"
  try {
    Add-Content -Path $logFile -Value $line -Encoding UTF8
  } catch {
    # 日志写失败不影响主流程
  }
}

function Get-CrawlerProcess([string]$pattern) {
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like $pattern } | Select-Object -First 1
}

function Find-Node {
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  foreach ($candidate in @(
    'C:\nvm4w\nodejs\node.exe',
    (Join-Path $env:ProgramFiles 'nodejs\node.exe')
  )) {
    if ($candidate -and (Test-Path $candidate)) { return $candidate }
  }
  return $null
}

function Show-Alert([string]$message) {
  try {
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    $icon = New-Object System.Windows.Forms.NotifyIcon
    $icon.Icon = [System.Drawing.SystemIcons]::Warning
    $icon.Visible = $true
    $icon.ShowBalloonTip(20000, 'ticai 爬虫告警', $message, [System.Windows.Forms.ToolTipIcon]::Warning)
    Start-Sleep -Seconds 3
    $icon.Dispose()
  } catch {
    # 没有交互桌面（比如无人登录）时弹窗失败，不影响告警日志
  }
}

try {
  $supervisor = Get-CrawlerProcess '*crawl-supervisor.mjs*'
  if (-not $supervisor) {
    Write-Log 'supervisor 不在运行，重新拉起爬虫'
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'crawl-start.ps1') *>> $logFile
  } else {
    $daemon = Get-CrawlerProcess '*crawler\src\daemon.mjs*'
    if (-not $daemon) {
      # supervisor 还在时它会在 <=60s 内自己把 daemon 拉起来，先等 20 秒再判断
      Start-Sleep -Seconds 20
      $daemon = Get-CrawlerProcess '*crawler\src\daemon.mjs*'
      if (-not $daemon) {
        Write-Log 'daemon 未在运行且 supervisor 没拉起来，重启 supervisor'
        Stop-Process -Id $supervisor.ProcessId -Force -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 2
        & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'crawl-start.ps1') *>> $logFile
      }
    }
  }

  $node = Find-Node
  if (-not $node) {
    throw '找不到 node.exe，无法检查数据新鲜度'
  }

  $output = & $node (Join-Path $root 'scripts\crawl-watch.mjs') --db 2>&1
  $code = $LASTEXITCODE
  $summary = ($output | Out-String).Trim()

  if ($code -eq 0) {
    Write-Log '数据新鲜度正常'
    if (Test-Path $stateFile) { Remove-Item $stateFile -ErrorAction SilentlyContinue }
  } else {
    Write-Log "告警：$summary"
    $last = if (Test-Path $stateFile) { (Get-Content $stateFile -Raw -ErrorAction SilentlyContinue).Trim() } else { '' }
    $lastTime = (Get-Item $stateFile -ErrorAction SilentlyContinue).LastWriteTime
    $recent = $lastTime -and ((Get-Date) - $lastTime).TotalHours -lt 3
    if (-not ($recent -and $last -eq $summary)) {
      Set-Content -Path $stateFile -Value $summary -Encoding UTF8
      Show-Alert $summary
    }
  }
} catch {
  Write-Log "看门狗自身出错：$($_.Exception.Message)"
}
