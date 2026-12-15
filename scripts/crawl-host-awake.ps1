# 爬虫宿主机电源设置：插电互不睡眠。
#
# 本机是 Modern Standby 笔记本（S0 低电量待机），空闲 60 分钟就会自动睡；
# 一睡爬虫就暂停、数据库/HTTP 连接就断，醒了还要重连一轮。
# 2026-12-14 就因为 04:08→14:28 与 14:34→21:29 两段待机，数据停了 7 小时、
# match_detail 卡成 7 小时的 running。
#
# 只改「接通电源」这一套设置，电池模式保持原样（拔电出门照常省电）。
# 用法：
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\crawl-host-awake.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\crawl-host-awake.ps1 -Revert
param([switch]$Revert)

$ErrorActionPreference = 'Continue'

# 待机超时（秒）。0 = 从不；-Revert 恢复本机原先的 60 分钟
$standbySeconds = if ($Revert) { 3600 } else { 0 }
# 休眠超时（秒）。本机原先接电就是 0（不休眠），两种模式都保持 0
$hibernateSeconds = 0
# 「无人值守睡眠超时」：被唤醒但没人操作时，过多久再睡回去（秒）。默认 120 秒，
# 是 14:28 醒、14:30 又睡回去的原因之一；0 = 从不
$unattendedSeconds = if ($Revert) { 120 } else { 0 }

powercfg /change standby-timeout-ac $standbySeconds
powercfg /change hibernate-timeout-ac $hibernateSeconds
# GUID: SUB_SLEEP / UNATTENDSLEEP；本机电源设置里通常不显示这项，但存在
powercfg /setacvalueindex SCHEME_CURRENT SUB_SLEEP 7bc4a2f9-d8fc-4469-b07b-33eb785aaca0 $unattendedSeconds | Out-Null
# 合盖动作（笔记本才有；本机固件没暴露这项，失败不影响其它设置）：0 = 不采取任何操作
powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0 2>$null | Out-Null
powercfg /setactive SCHEME_CURRENT

$mode = if ($Revert) { '已恢复' } else { '已设置' }
Write-Host "[crawl-host-awake] $mode：接通电源待机 $([math]::Round($standbySeconds / 60)) 分钟 · 无人值守再睡 $([math]::Round($unattendedSeconds / 60)) 分钟"
powercfg /query SCHEME_CURRENT SUB_SLEEP STANDBYIDLE | Select-String '当前交流电源设置索引|当前直流电源设置索引'
