# 推送到 GitHub

本文档说明如何把本项目上传到 GitHub。项目**还不是** git 仓库（没有 `.git` 目录），
所以第一步是初始化。

> 前置条件：本机已安装 Git（`git --version` 能输出版本号）。
> 本机当前 Git 版本 2.56.1.windows.2，未安装 GitHub CLI（`gh`）。

---

## 一、一次性准备（在项目目录里执行）

```powershell
cd C:\Users\xy0\Documents\MiniMax\小游戏网页
```

### 1. 初始化仓库

```powershell
git init
```

默认分支名建议用 `main`：

```powershell
git branch -M main
```

### 2. 配置提交身份（只需配一次）

如果之前从没配过，提交会报 `Please tell me who you are`。先看看有没有配过：

```powershell
git config --global user.name
git config --global user.email
```

两条都为空就执行（换成你自己的名字和邮箱，**要和 GitHub 账号邮箱一致**，
否则提交记录不会关联到你的头像）：

```powershell
git config --global user.name "你的名字"
git config --global user.email "你的GitHub邮箱@example.com"
```

### 3. 确认要提交的文件

项目里已准备好 `.gitignore`，会自动排除 `build/`（打包中间产物）、`node_modules/`、编辑器配置等。

```powershell
git status
```

应该看到这些内容（`build/` 不会出现）：

```
index.html
server.mjs
package.json
README.md
.gitignore
国标麻将-单文件版.html
docs/         （规则番种表 + 本文档）
shared/       （契约）
src/          （core 引擎 + ui 前端）
styles/
tests/
tools/
```

### 4. 首次提交

```powershell
git add .
git commit -m "国标麻将网页小游戏：初始版本"
```

---

## 二、在 GitHub 上建仓库

### 方式 A：网页建仓（最通用）

1. 打开 https://github.com/new
2. **Repository name**：填 `guobiao-mahjong`（或你喜欢的名字）
3. **Public / Private**：游戏代码没有隐私问题，选 **Public**；
   想让别人看不到就选 **Private**
4. ⚠️ 关键一步：**不要勾选** "Add a README file"、"Add .gitignore"、"Choose a license"
   —— 因为本地已经有 README 和 .gitignore，远程再初始化会导致推送冲突
5. 点 **Create repository**
6. 创建后页面会显示两段命令，复制 "push an existing repository" 那段里的
   `git remote add origin ...` 地址，形如：
   ```
   https://github.com/<你的用户名>/guobiao-mahjong.git
   ```

### 方式 B：用 GitHub CLI（可选，需先安装）

没装 `gh` 的话可以先装：https://cli.github.com （或 `winget install GitHub.cli`），
然后：

```powershell
gh auth login
gh repo create guobiao-mahjong --public --source=. --remote=origin --push
```

一条命令建仓 + 关联远程 + 推送。

---

## 三、关联远程并推送

把下面尖括号里的用户名换成你自己的：

```powershell
git remote add origin https://github.com/<你的用户名>/guobiao-mahjong.git
git push -u origin main
```

（尖括号里的用户名要换成你自己的，仓库名以网页上实际显示的地址为准。）

推送成功后终端会显示类似：

```
To https://github.com/<你的用户名>/guobiao-mahjong.git
 * [new branch]      main -> main
```

---

## 四、以后的日常提交

```powershell
cd C:\Users\xy0\Documents\MiniMax\小游戏网页
git add .
git commit -m "说明这次改了什么"
git push
```

`git push` 不带参数就能推到默认上游分支（首次推送时 `-u` 已经记住了）。

---

## 五、常见问题

**推送时要求输入密码**
GitHub 从 2021 年起不接受账号密码。HTTPS 推送要填的是 **Personal Access Token**：
GitHub → 右上角头像 → Settings → Developer settings → Personal access tokens →
Tokens (classic) → Generate new token，勾选 `repo` 权限，复制那串 token，
在密码提示处粘贴即可（粘贴时屏幕不显示字符，属正常）。

**推送时提示 `Updates were rejected` / `non-fast-forward`**
远程上有本地没有的提交（比如你在网页上建仓时勾了 README）。先拉取再推：

```powershell
git pull origin main --rebase
git push
```

**想改成 SSH 推送（免去每次输 token）**

```powershell
ssh-keygen -t ed25519 -C "你的GitHub邮箱@example.com"
Get-Content $env:USERPROFILE\.ssh\id_ed25519.pub | Set-Clipboard
```

把剪贴板内容粘到 GitHub → Settings → SSH and GPG keys → New SSH key，然后：

```powershell
git remote set-url origin git@github.com:<你的用户名>/guobiao-mahjong.git
git push -u origin main
```

**推送了构建产物 / 临时文件**
`build/` 已在 `.gitignore` 里。若已经提交过，用
`git rm -r --cached build` 把它从索引里移除（本地文件保留），再提交推送。

**想撤回已经推上去的提交**
```powershell
git log --oneline -5        # 找到要撤销的 commit
git reset --soft HEAD~1     # 撤销但保留改动
git commit --amend -m "新的说明"
git push --force-with-lease
```

`--force-with-lease` 比 `--force` 安全：远程有新提交时它会拒绝而不是覆盖别人的工作。
已经公开过的仓库改写历史要谨慎，只在自己独占的仓库上做。

---

## 六、仓库里不需要的东西

- `build/`：esbuild 打包的中间产物，已被 `.gitignore` 排除。
  仓库里保留了 `国标麻将-单文件版.html`（可直接双击玩的成品），
  改完源码后用 `npm run build:single` 重新生成再提交即可。
- `node_modules/`：本项目零依赖，正常不会出现。
- 根目录下的 `小游戏网页-交付包.zip`：在项目外，不会进仓库。

## 七、公开后的小提示

仓库是公开的话，任何人都能看到源码、能 clone 下来运行。这是好事，
但如果你不想公开，方式 A 里选 **Private** 即可。

---

## 八、一键推送脚本（推荐日常使用）

仓库里已经放好 `tools/push.ps1`，把「跑测试 → 重新生成单文件版 → 提交 → 推送」串成一步：

```powershell
cd C:\Users\xy0\Documents\MiniMax\小游戏网页
.\tools\push.ps1
```

常用参数：

```powershell
.\tools\push.ps1 -Message "修正XX"   # 自带提交说明
.\tools\push.ps1 -SkipTests          # 跳过测试（不推荐）
.\tools\push.ps1 -SkipBuild          # 跳过单文件版重建
.\tools\push.ps1 -DryRun             # 只看会提交什么，不真的提交/推送
```

首次运行若提示无法执行脚本，先放开本机策略：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\push.ps1
```

