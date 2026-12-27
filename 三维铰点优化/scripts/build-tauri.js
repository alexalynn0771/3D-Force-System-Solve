/* 三维方案 Tauri 一键打包脚本
 * 用法：node scripts/build-tauri.js
 * 说明：项目路径含中文时 Tauri/NSIS 工具链易出问题，脚本先把前端与 src-tauri 同步到
 *       %TEMP%\sfs3d-build（纯 ASCII 路径）再调用 Tauri CLI 构建，最后把产物收集到 三维方案/release/：
 *       空间静力求解器.exe、空间静力求解器_1.0.0_x64-setup.exe、WebView2Loader.dll。
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const appRoot = path.join(__dirname, '..');
const repoRoot = path.join(appRoot, '..');
// Tauri CLI 查找顺序：工程根 node_modules → %TEMP%\tauri-tools\node_modules（临时工具目录）
const cliCandidates = [
  path.join(repoRoot, 'node_modules', '@tauri-apps', 'cli', 'tauri.js'),
  path.join(os.tmpdir(), 'tauri-tools', 'node_modules', '@tauri-apps', 'cli', 'tauri.js')
];
const tauriCli = cliCandidates.find((p) => fs.existsSync(p)) || cliCandidates[0];
const stage = path.join(os.tmpdir(), 'sfs3d-build');
const home = process.env.USERPROFILE || os.homedir();
const dllName = 'WebView2Loader.dll';

function rmrf(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (e) {} }
function copyDir(src, dst, skip) {
  fs.mkdirSync(dst, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    if (skip && skip(name)) continue;
    const s = path.join(src, name), d = path.join(dst, name);
    if (fs.statSync(s).isDirectory()) copyDir(s, d, skip);
    else fs.copyFileSync(s, d);
  }
}
function copyFileSafe(src, dst) {
  if (!fs.existsSync(src)) return false;
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  return true;
}

// 1) 准备暂存目录（保留 src-tauri/target 以复用 Cargo 增量编译缓存）
fs.mkdirSync(stage, { recursive: true });
for (const n of fs.readdirSync(stage)) { if (n !== 'src-tauri') rmrf(path.join(stage, n)); }
for (const f of ['index.html', 'styles.css']) copyFileSafe(path.join(appRoot, f), path.join(stage, f));
copyDir(path.join(appRoot, 'js'), path.join(stage, 'js'));
copyDir(path.join(appRoot, 'scripts'), path.join(stage, 'scripts'));
const stageSrcTauri = path.join(stage, 'src-tauri');
fs.mkdirSync(stageSrcTauri, { recursive: true });
for (const n of fs.readdirSync(stageSrcTauri)) { if (n !== 'target' && n !== 'gen') rmrf(path.join(stageSrcTauri, n)); }
copyDir(path.join(appRoot, 'src-tauri'), stageSrcTauri, (n) => n === 'target' || n === 'gen');
// 确保 WebView2Loader.dll 在 src-tauri 根（打包资源与 exe 同目录）
if (!fs.existsSync(path.join(stage, 'src-tauri', dllName))) {
  console.error('缺少 src-tauri/' + dllName);
  process.exit(1);
}

// 2) 环境：Rust(GNU 工具链) + w64devkit 加入 PATH
const env = Object.assign({}, process.env);
const extra = [
  path.join(home, '.cargo', 'bin'),
  path.join(os.tmpdir(), 'mingw-tools', 'pfx', 'bin'),   // windres / gcc / dlltool / ld（GNU 工具链）
  path.join(os.tmpdir(), 'tauri-tools', 'w64devkit', 'bin'),
  path.join(home, '.rustup', 'toolchains', 'stable-x86_64-pc-windows-gnu', 'lib', 'rustlib', 'x86_64-pc-windows-gnu', 'bin', 'self-contained')
];
env.PATH = extra.join(path.delimiter) + path.delimiter + (env.PATH || '');
env.PATH = env.Path = env.PATH;
// MSYS2/GNU 工具链从独立 prefix 解压时，指定 cc1 所在的 lib/gcc 目录
const gccPrefix = path.join(os.tmpdir(), 'tauri-tools', 'w64devkit', 'mingw64', 'lib', 'gcc') + path.sep;
if (fs.existsSync(gccPrefix)) env.GCC_EXEC_PREFIX = gccPrefix;

// 3) 调用 Tauri CLI 构建
console.log('[build] staging =', stage);
console.log('[build] tauri    =', tauriCli);
if (!fs.existsSync(tauriCli)) {
  console.error('未找到 Tauri CLI：' + tauriCli + '；请在工程根目录或 %TEMP%\\tauri-tools 下安装 @tauri-apps/cli@2。');
  process.exit(1);
}
const r = spawnSync(process.execPath, [tauriCli, 'build', '--bundles', 'nsis'], {
  cwd: stage, stdio: 'inherit', env
});
if (r.status !== 0) {
  console.error('Tauri 构建失败，退出码', r.status);
  process.exit(r.status || 1);
}

// 4) 收集产物到 三维方案/release/
const relStage = path.join(stage, 'src-tauri', 'target', 'release');
const outDir = path.join(appRoot, 'release');
fs.mkdirSync(outDir, { recursive: true });
const pick = (dir, re) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => re.test(n)) : []);
const exes = pick(relStage, /^空间静力求解器\.exe$/i);
const setups = pick(path.join(relStage, 'bundle', 'nsis'), /-setup\.exe$/i);
if (!exes.length) { console.error('未找到构建出的主程序 exe'); process.exit(1); }
try {
  copyFileSafe(path.join(relStage, exes[0]), path.join(outDir, exes[0]));
  if (setups.length) copyFileSafe(path.join(relStage, 'bundle', 'nsis', setups[0]), path.join(outDir, setups[0]));
  copyFileSafe(path.join(appRoot, 'src-tauri', dllName), path.join(outDir, dllName));
} catch (e) {
  if (e && e.code === 'EBUSY') {
    console.error('\n[build] 构建已完成，但 release\\ 中的旧文件正被占用（空间静力求解器.exe 可能仍在运行）。');
    console.error('[build] 请关闭正在运行的程序后重新执行本脚本（或手动把 ' + relStage + ' 下的新产物复制到 release）。');
    process.exit(2);
  }
  throw e;
}
console.log('\n[build] 完成，产物已收集到：' + outDir);
for (const n of fs.readdirSync(outDir)) {
  const st = fs.statSync(path.join(outDir, n));
  console.log('  - ' + n + '  (' + (st.size / 1024).toFixed(0) + ' KB)');
}
