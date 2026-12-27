/* 将三维方案前端静态资源复制到 dist/，供 Tauri 打包嵌入 */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const out = path.join(root, 'dist');
function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    const s = path.join(src, name);
    const d = path.join(dst, name);
    if (fs.statSync(s).isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const f of ['index.html', 'styles.css']) fs.copyFileSync(path.join(root, f), path.join(out, f));
copyDir(path.join(root, 'js'), path.join(out, 'js'));
console.log('三维方案前端资源已同步到 dist/');
