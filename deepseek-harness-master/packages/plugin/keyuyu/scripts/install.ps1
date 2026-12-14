# 刻鱼鱼安装脚本
#
# 把本插件以 link: 方式装进桌面版 Harness 的 desktop profile。
# 用法（在任意目录）：
#   powershell -ExecutionPolicy Bypass -File .\install.ps1
#   powershell -ExecutionPolicy Bypass -File .\install.ps1 -Uninstall
#
# 装完需要重启桌面版（或刷新页面），然后打开 设置 → 刻鱼鱼。

param(
  [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'
$packageDir = Split-Path -Parent $PSScriptRoot
$packageName = '@keyuyu/dsh-keyuyu'

function Find-DshCli {
  $roots = @(
    (Join-Path $env:LOCALAPPDATA 'Programs\DeepSeek Harness'),
    (Join-Path $env:ProgramFiles 'DeepSeek Harness'),
    (Join-Path ${env:ProgramFiles(x86)} 'DeepSeek Harness')
  ) | Where-Object { $_ -and (Test-Path $_) }
  foreach ($root in $roots) {
    $cli = Join-Path $root 'resources\runtime\cli\bin\dsh.cmd'
    if (Test-Path $cli) { return $cli }
  }
  $onPath = Get-Command dsh -ErrorAction SilentlyContinue
  if ($onPath) { return $onPath.Source }
  throw '找不到 dsh：请确认已安装桌面版 DeepSeek Harness。'
}

$cli = Find-DshCli
Write-Host "使用 dsh：$cli"
Write-Host "插件目录：$packageDir"

if ($Uninstall) {
  & cmd /c "`"$cli`" plugin --profile desktop remove `"$packageName`""
  Write-Host '已卸载。重启桌面版生效。'
  exit $LASTEXITCODE
}

if (-not (Test-Path (Join-Path $packageDir 'lib\client.js'))) {
  throw "插件目录不完整：$packageDir 下缺少 lib\client.js"
}

& cmd /c "`"$cli`" plugin --profile desktop add `"link:$packageDir`""
if ($LASTEXITCODE -ne 0) { throw "安装失败，退出码 $LASTEXITCODE" }

$profile = Join-Path $env:DSH_HOME 'profiles\desktop\package.json'
if (Test-Path $profile) {
  $manifest = Get-Content $profile -Raw -Encoding UTF8 | ConvertFrom-Json
  $bundles = @($manifest.dsh.profile.bundles)
  if ($bundles -notcontains $packageName) {
    Write-Warning "profile 的 dsh.profile.bundles 还没有 $packageName：桌面版下次启动会自动补上。"
  } else {
    Write-Host "已登记到 profile bundles：$($bundles -join ', ')"
  }
}

Write-Host ''
Write-Host '装好了。下一步：'
Write-Host '  1. 完全退出并重新打开 DeepSeek Harness（代码改动需要重启生效）'
Write-Host '  2. 打开 设置 → 刻鱼鱼，填接口地址、密钥与 B 站 Cookie'
Write-Host '  3. 勾选分区 / 添加 UP 主，点「开渔一轮」'
