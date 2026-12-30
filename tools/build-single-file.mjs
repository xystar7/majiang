// 打包成单文件 HTML：把 ES Module 打成 IIFE、把 CSS 内联，产出可直接双击打开的版本。
// 仅构建期需要 esbuild（通过 npx 调用），运行游戏本身零依赖。
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_NAME = '国标麻将-单文件版.html';
const OUT = path.join(ROOT, OUT_NAME);
const CSS_FILES = ['styles/base.css', 'styles/game.css', 'styles/calculator.css', 'styles/replay.css', 'styles/lan.css'];
const ESBUILD = 'esbuild@0.25.10';

function run(cmdLine) {
  // 统一走 cmd.exe /c，避免 shell:true 拼接参数带来的注入与弃用告警
  const comspec = process.env.ComSpec || 'cmd.exe';
  const res = spawnSync(comspec, ['/d', '/s', '/c', cmdLine], {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', windowsHide: true
  });
  if (res.status !== 0) {
    console.error(res.stdout || '');
    console.error(res.stderr || '');
    throw new Error('执行失败：' + cmdLine);
  }
  return res.stdout || '';
}

// 1) 打包入口模块
run([
  'npx --yes ' + ESBUILD,
  'src/ui/main.js',
  '--bundle',
  '--format=iife',
  '--target=es2020',
  '--minify',
  '--legal-comments=none',
  '--outfile=build/app.bundle.js'
].join(' '));

// 2) 合并 CSS
const css = CSS_FILES
  .map((file) => '/* ' + file + ' */\n' + fs.readFileSync(path.join(ROOT, file), 'utf8'))
  .join('\n');

// 3) 组装单文件 HTML
const html = `<!doctype html>
<html lang='zh-CN'>
<head>
<meta charset='utf-8'>
<meta name='viewport' content='width=device-width, initial-scale=1'>
<title>国标麻将（单文件版）</title>
<style>
${css}
</style>
</head>
<body>
  <div id='stage' class='stage'></div>
  <script>
${fs.readFileSync(path.join(ROOT, 'build/app.bundle.js'), 'utf8')}
  </script>
</body>
</html>
`;

fs.writeFileSync(OUT, html, 'utf8');
console.log('已生成：' + OUT + '（' + Math.round(Buffer.byteLength(html) / 1024) + ' KB）');
