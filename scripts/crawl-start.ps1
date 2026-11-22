# ticai 爬虫后台启动（带守护，写当前 .env 指向的库）
#
# 为什么不用 `npm run crawl:supervised` 直接跑：那样进程挂在当前终端 / 编辑器的进程树上，
# 关窗口、编辑器重启、会话结束都会被一起带走（2026-11-14 就因此停更 22 小时）。
# 这里用 WMI 拉起（父进程 WmiPrvSE.exe），进程独立存活，daemon 挂了由 supervisor 5s→60s 退避重启。
#
# 启动：powershell -NoProfile -ExecutionPolicy Bypass -File scripts\crawl-start.ps1
# 幂等：已经在跑就直接返回，不会起第二份。
# 日志：.tmp\crawler.log / .tmp\crawler.err.log（追加写）
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$supervisorLog = Join-Path $root '.tmp\crawler.log'
$supervisorErr = Join-Path $root '.tmp\crawler.err.log'

$running = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -like '*crawl-supervisor.mjs*' })
if ($running.Count -gt 0) {
  "爬虫守护已在运行（PID $($running[0].ProcessId)）"
  exit 0
}

# 数据库没起来就先起库（默认端口 55432 是本机实例；连云端库时这一检查可忽略）
$pg = Get-NetTCPConnection -LocalPort 55432 -State Listen -ErrorAction SilentlyContinue
if (-not $pg) {
  "提示：本机 55432 实例没在监听。若 .env 指向云端库可忽略；要连本机库先跑 scripts\local-db.ps1"
}

$commandLine = 'cmd.exe /c node scripts\crawl-supervisor.mjs >> "' + $supervisorLog + '" 2>> "' + $supervisorErr + '"'
$result = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $commandLine; CurrentDirectory = $root }
if ($result.ReturnValue -ne 0) {
  "启动失败：Win32_Process.Create ReturnValue=$($result.ReturnValue)"
  exit 1
}

Start-Sleep -Seconds 5
$running = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -like '*crawl-supervisor.mjs*' })
if ($running.Count -gt 0) {
  "已启动（PID $($running[0].ProcessId)），日志：$supervisorLog"
} else {
  "进程拉起后没存活，去看 $supervisorErr"
  exit 1
}
