# ===== 国标麻将网页小游戏：一键提交并推送到 GitHub =====
# 用法：
#   ./tools/push.ps1                      # 提交全部改动并推送
#   ./tools/push.ps1 -Message "修复XX"      # 自带提交说明
#   ./tools/push.ps1 -SkipTests           # 跳过测试（不推荐）
#   ./tools/push.ps1 -DryRun              # 只看会发生什么，不真的提交/推送

param(
  [string]$Message = '新增局域网联机对局，修正番种规则并更新文档',
  [switch]$SkipTests,
  [switch]$SkipBuild,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

function Step($n, $msg) { Write-Host "[$n/5] $msg" -ForegroundColor Cyan }

# ---------- 1. 环境检查 ----------
Step 1 '检查 Git 与仓库状态'
git rev-parse --git-dir | Out-Null
if ($LASTEXITCODE -ne 0) { throw '当前目录不是 Git 仓库' }
$branch = (git rev-parse --abbrev-ref HEAD).Trim()
$remote = (git remote get-url origin 2>$null)
Write-Host "    分支: $branch"
Write-Host "    远程: $remote"
if (-not $remote) { throw '没有配置 origin 远程仓库' }

# ---------- 2. 跑测试 ----------
if (-not $SkipTests) {
  Step 2 '运行测试（node --test tests/）'
  node --test tests/ | Out-Null
  if ($LASTEXITCODE -ne 0) { throw '测试未通过，已中止提交' }
  Write-Host '    测试通过' -ForegroundColor Green
} else {
  Step 2 '跳过测试'
}

# ---------- 3. 重建单文件版 ----------
if (-not $SkipBuild) {
  Step 3 '重新生成单文件版'
  node tools/build-single-file.mjs
  if ($LASTEXITCODE -ne 0) { throw '单文件版生成失败' }
} else {
  Step 3 '跳过单文件版生成'
}

# ---------- 4. 暂存并提交 ----------
Step 4 '暂存改动并提交'
git add -A
$staged = git diff --cached --stat
if (-not $staged) {
  Write-Host '    没有需要提交的改动' -ForegroundColor Yellow
  exit 0
}
Write-Host $staged
if ($DryRun) {
  Write-Host '[DryRun] 到此为止，未提交、未推送' -ForegroundColor Yellow
  exit 0
}
git commit -m $Message
if ($LASTEXITCODE -ne 0) { throw '提交失败' }

# ---------- 5. 推送 ----------
Step 5 '推送到 origin'
git push origin $branch
if ($LASTEXITCODE -ne 0) {
  Write-Host "推送失败；若提示 non-fast-forward，先执行 git pull origin $branch --rebase 再推送" -ForegroundColor Yellow
  exit 1
}
Write-Host ""
Write-Host "完成：$Message" -ForegroundColor Green
git log --oneline -3
