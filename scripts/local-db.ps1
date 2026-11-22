# ticai 本地开发 / 冷备用的 PostgreSQL 18 实例（端口 55432）
#
# 为什么不直接用系统里那个 5432 服务：那是本机正式服务，密码不在仓库里；
# 这里用独立 data 目录（.tmp\pgdata18）+ trust 认证 + 只监听 127.0.0.1，
# 数据、配置全在仓库 .tmp 下（已 gitignore），删掉即彻底清理，互不影响。
#
# 启动：powershell -NoProfile -ExecutionPolicy Bypass -File scripts\local-db.ps1
# 停止：& "C:\Program Files\PostgreSQL\18\bin\pg_ctl.exe" -D D:\ticai\.tmp\pgdata18 stop -m fast
# 换库 / 搬家步骤见 db/README.md 的「生产库与换库」一节。
#
# 注意：用 WMI 拉起（父进程 WmiPrvSE.exe），不挂在当前终端 / 编辑器的进程树上，
# 关掉窗口或编辑器重启都不会把它带走。
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$bin = 'C:\Program Files\PostgreSQL\18\bin'
$data = Join-Path $root '.tmp\pgdata18'
$log = Join-Path $root '.tmp\pg.log'
$port = 55432

$listening = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
if ($listening) {
  "本地实例已在运行（PID $($listening.OwningProcess -join ',')，端口 $port）"
  exit 0
}

if (-not (Test-Path (Join-Path $data 'PG_VERSION'))) {
  "找不到数据目录 $data"
  "首次使用先初始化（只需一次）："
  "  & '$bin\initdb.exe' -D '$data' -U postgres --auth=trust --encoding=UTF8 --locale=C"
  "然后把 portable 配置追加到 $data\postgresql.conf："
  "  port = 55432 / listen_addresses = '127.0.0.1' / logging_collector = on"
  exit 1
}

$commandLine = '"' + (Join-Path $bin 'postgres.exe') + '" -D "' + $data + '"'
$result = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $commandLine }
if ($result.ReturnValue -ne 0) {
  "启动失败：Win32_Process.Create ReturnValue=$($result.ReturnValue)"
  exit 1
}

Start-Sleep -Seconds 3
$listening = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
if ($listening) {
  "已启动（PID $($result.ProcessId)），127.0.0.1:$port 就绪"
  "连接串：postgres://postgres@127.0.0.1:$port/ticai（DATABASE_SSL=0）"
} else {
  "进程已拉起（PID $($result.ProcessId)）但端口还没监听，看日志：$log"
  exit 1
}
