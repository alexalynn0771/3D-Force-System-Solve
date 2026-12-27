/* feedback.js — 右上角「反馈」入口
 * 汇总 App.diag 诊断信息（运行环境 / 模型规模计数 / 消息栏 / 异常与操作记录），
 * 支持一键复制、下载 .txt、填写 GitHub 仓库地址后直接打开发布 Issue 页面、清空记录。
 */
(function (root) {
  'use strict';
  const App = (root.App = root.App || {});
  const S = App.state;
  const $ = (id) => typeof document !== 'undefined' && document.getElementById ? document.getElementById(id) : null;
  const ui = { open: false, text: '' };
  /* GitHub 仓库地址默认值：上传到 GitHub 后可在此填写（如 https://github.com/用户名/仓库名），
   * 或在运行时的反馈对话框里填写（保存到设置，优先级高于此处）。 */
  const DEFAULT_REPO = '';

  function repoUrl() {
    const saved = S && S.settings ? S.settings.feedbackRepo : undefined;
    const raw = String((saved == null ? DEFAULT_REPO : saved) || '').trim();
    if (!/^https?:\/\//i.test(raw)) return '';
    return raw.replace(/\.git$/i, '').replace(/\/+$/, '');
  }
  function buildText() { return App.diag ? App.diag.snapshot() : '（诊断模块未加载）'; }
  function toast(msg, isErr) { if (S && S.toast) S.toast(msg, !!isErr); }

  function render() {
    const text = buildText();
    ui.text = text;
    const ta = $('feedbackText');
    if (ta) ta.value = text;
    const repoInput = $('feedbackRepo');
    if (repoInput) repoInput.value = (S && S.settings && S.settings.feedbackRepo) || '';
    const repo = repoUrl();
    const issueBtn = $('feedbackIssue');
    if (issueBtn) issueBtn.hidden = !repo;
    const hint = $('feedbackHint');
    if (hint) {
      hint.textContent = repo
        ? ('提交目标：' + repo + '/issues/new（点击「提交到 GitHub」会先复制诊断信息并请求打开页面）')
        : '诊断信息自动记录最近 400 条操作与异常；填写 GitHub 仓库地址后可直接一键打开发布 Issue 页面。';
    }
    const meta = $('feedbackMeta');
    if (meta) {
      const evCount = App.diag ? App.diag.events().length : 0;
      meta.textContent = '共 ' + text.length + ' 字符 · 运行记录 ' + evCount + ' 条 · 不含坐标与载荷数值';
    }
  }

  function open() {
    const m = $('feedbackModal'); if (!m) return;
    render();
    m.hidden = false; ui.open = true;
    if (App.diag) App.diag.action('打开反馈入口', '反馈');
    const ta = $('feedbackText');
    if (ta && ta.focus) { try { ta.focus(); ta.scrollTop = 0; } catch (e) {} }
  }
  function close() {
    const m = $('feedbackModal'); if (m) m.hidden = true;
    ui.open = false;
  }

  function fallbackCopy(text) {
    const ta = $('feedbackText');
    if (!ta || typeof document === 'undefined' || !document.execCommand) return false;
    try {
      ta.focus(); ta.select();
      const ok = document.execCommand('copy');
      try {
        const sel = document.getSelection && document.getSelection();
        if (sel && sel.removeAllRanges) sel.removeAllRanges();
      } catch (e) {}
      return !!ok;
    } catch (e) { return false; }
  }
  function copyText(text, onDone, onFail) {
    const nav = root.navigator;
    if (nav && nav.clipboard && nav.clipboard.writeText) {
      Promise.resolve(nav.clipboard.writeText(text)).then(() => onDone && onDone()).catch(() => {
        if (fallbackCopy(text)) { if (onDone) onDone(); } else if (onFail) onFail();
      });
    } else if (fallbackCopy(text)) { if (onDone) onDone(); } else if (onFail) onFail();
  }
  function copy() {
    const text = ui.text || buildText();
    copyText(text,
      () => toast('诊断信息已复制到剪贴板' + (repoUrl() ? '，可直接粘贴到 GitHub Issue。' : '。')),
      () => toast('复制失败：请手动全选文本框内容复制。', true));
  }

  function download() {
    const text = ui.text || buildText();
    const name = App.diag ? App.diag.filename() : 'diagnostic.txt';
    if (typeof document === 'undefined' || !document.createElement) { toast('当前环境不支持下载。', true); return false; }
    let href = '', revoke = false, blob = null;
    try {
      if (root.Blob && root.URL && typeof root.URL.createObjectURL === 'function') {
        blob = new root.Blob([text], { type: 'text/plain;charset=utf-8' });
        href = root.URL.createObjectURL(blob);
        if (href) revoke = true;
      }
    } catch (e) { href = ''; }
    if (!href) href = 'data:text/plain;charset=utf-8,' + encodeURIComponent(text);
    const a = document.createElement('a');
    a.href = href; a.download = name;
    if (document.body && document.body.appendChild) document.body.appendChild(a);
    let ok = true;
    try { a.click(); } catch (e) { ok = false; }
    if (a.remove) { try { a.remove(); } catch (e) {} } else if (a.parentNode && a.parentNode.removeChild) a.parentNode.removeChild(a);
    if (revoke && root.URL && root.URL.revokeObjectURL) {
      try { setTimeout(() => { try { root.URL.revokeObjectURL(href); } catch (e) {} }, 1500); } catch (e) {}
    }
    if (ok) toast('诊断日志已导出为「' + name + '」。');
    else toast('下载失败：请使用「复制」后粘贴保存。', true);
    return ok;
  }

  function openIssue() {
    const repo = repoUrl();
    if (!repo) { toast('请先填写 GitHub 仓库地址（如 https://github.com/用户名/仓库名）。', true); return false; }
    const text = ui.text || buildText();
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const title = '[反馈] 问题反馈 ' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    let body = text;
    if (body.length > 5000) body = body.slice(0, 5000) + '\n…（已截断，完整诊断信息请在反馈面板点击「复制」后追加）';
    const url = repo + '/issues/new?title=' + encodeURIComponent(title) + '&body=' + encodeURIComponent(body);
    // 先复制完整诊断信息，再请求打开 Issue 页面（桌面端可能被 WebView 拦截，此时手动访问链接即可）
    copyText(text, null, null);
    try { if (typeof root.open === 'function') root.open(url, '_blank', 'noopener'); } catch (e) {}
    toast('诊断信息已复制，并已请求打开 GitHub Issue 页面；若未弹出浏览器，请手动访问 ' + repo + '/issues/new 粘贴。');
    if (App.diag) App.diag.action('请求打开 GitHub Issue：' + repo, '反馈');
    return true;
  }

  function clearLog() {
    if (App.diag) App.diag.clear();
    render();
    toast('运行记录已清空。');
  }

  function on(el, evt, fn) { if (el && el.addEventListener) el.addEventListener(evt, fn); }

  function init() {
    const btn = $('btnFeedback');
    if (btn && !btn.__fbBound) { btn.__fbBound = true; on(btn, 'click', open); }
    const m = $('feedbackModal');
    if (!m || m.__fbBound) return;
    m.__fbBound = true;
    on($('feedbackClose'), 'click', close);
    on($('feedbackCopy'), 'click', copy);
    on($('feedbackDownload'), 'click', download);
    on($('feedbackIssue'), 'click', openIssue);
    on($('feedbackClear'), 'click', clearLog);
    const repoInput = $('feedbackRepo');
    on(repoInput, 'change', () => {
      if (!S) return;
      S.settings = S.settings || {};
      S.settings.feedbackRepo = String(repoInput.value || '').trim().replace(/\/+$/, '');
      if (S.persist) S.persist();
      render();
      if (App.diag) App.diag.action('设置反馈仓库：' + (S.settings.feedbackRepo || '（空）'), '反馈');
    });
    on(m, 'mousedown', (e) => { if (e.target === m) close(); });
    if (typeof document !== 'undefined') on(document, 'keydown', (e) => { if (e.key === 'Escape' && ui.open) close(); });
  }

  App.feedback = { init, open, close, copy, download, openIssue, clearLog, render, repoUrl, ui };
})(typeof window !== 'undefined' ? window : globalThis);
