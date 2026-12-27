/* diagLog.js — 运行诊断日志（无 DOM 依赖）
 * 自动记录：未捕获异常 / Promise 拒绝 / console.error / 消息栏与关键操作。
 * 环形缓冲最多 400 条并持久化到 localStorage，供右上角「反馈」入口复制或导出。
 * 仅记录运行环境、模型规模计数与操作/异常文本，不采集铰点坐标、载荷数值或工程文件内容。
 */
(function (root) {
  'use strict';
  const App = (root.App = root.App || {});
  const KEY = 'spaceFrame.diag.v1';
  const MAX = 400;
  const TEXT_MAX = 800;
  const APP_NAME = '空间杆系求解与铰点优化';
  const APP_VERSION = '1.0.0';

  const state = { events: [], hooked: false, timer: null };

  function pad(n, w) { return String(n).padStart(w || 2, '0'); }
  function stamp(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' +
      pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) + '.' + pad(d.getMilliseconds(), 3);
  }
  function clean(text) {
    let s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    if (s.length > TEXT_MAX) s = s.slice(0, TEXT_MAX) + '…';
    return s;
  }
  function levelName(level) {
    const lv = String(level == null ? '' : level).trim().toLowerCase();
    if (lv === '错误' || lv === 'error') return '错误';
    if (lv === '警告' || lv === 'warn' || lv === 'warning') return '警告';
    if (lv === '操作' || lv === 'action') return '操作';
    return '信息';
  }
  function errorText(err) {
    if (err == null) return '未知错误';
    if (err instanceof Error) {
      return (err.name ? err.name + ': ' : '') + err.message;
    }
    if (typeof err === 'string') return err;
    try { return JSON.stringify(err); } catch (e) { return String(err); }
  }

  function load() {
    try {
      const raw = root.localStorage && root.localStorage.getItem(KEY);
      const arr = raw ? JSON.parse(raw) : [];
      if (Array.isArray(arr)) {
        state.events = arr.filter((e) => e && typeof e === 'object' && e.text).slice(-MAX);
      }
    } catch (e) { state.events = []; }
  }
  function writeNow() {
    try { if (root.localStorage) root.localStorage.setItem(KEY, JSON.stringify(state.events.slice(-MAX))); } catch (e) {}
  }
  function persist(now) {
    if (state.timer) { try { clearTimeout(state.timer); } catch (e) {} state.timer = null; }
    if (now) { writeNow(); return; }
    try { state.timer = setTimeout(writeNow, 400); } catch (e) { writeNow(); }
  }

  function log(level, source, text) {
    const ev = { t: stamp(new Date()), level: levelName(level), source: clean(source) || '应用', text: clean(text) };
    if (!ev.text) return null;
    state.events.push(ev);
    if (state.events.length > MAX) state.events.splice(0, state.events.length - MAX);
    persist(false);
    return ev;
  }
  const info = (source, text) => log('信息', source, text);
  const warn = (source, text) => log('警告', source, text);
  const error = (source, text) => log('错误', source, text);
  const action = (text, source) => log('操作', source, text);

  /* 主动记录异常对象（全局 error / unhandledrejection / catch 中手动调用） */
  function capture(err, source) {
    return error(source || '异常', errorText(err));
  }

  /* 包装 console.error（幂等：已包装过的函数带 __diagWrapped 标记，不重复包装） */
  function hookConsole() {
    try {
      const c = root.console;
      if (!c || typeof c.error !== 'function' || c.error.__diagWrapped) return;
      const orig = c.error.bind(c);
      const wrapped = function () {
        try {
          const parts = Array.prototype.slice.call(arguments).map((x) => errorText(x));
          log('错误', 'console', parts.join(' '));
        } catch (e) {}
        return orig.apply(null, arguments);
      };
      wrapped.__diagWrapped = true;
      c.error = wrapped;
    } catch (e) {}
  }

  /* 挂接全局异常与 console.error；可重复调用，全局监听只挂一次 */
  function init() {
    load();
    hookConsole();
    if (state.hooked) return;
    state.hooked = true;
    if (typeof root.addEventListener === 'function') {
      root.addEventListener('error', (e) => {
        const msg = (e && (e.message || (e.error && e.error.message))) || '脚本错误';
        let where = '';
        if (e && e.filename) {
          const file = String(e.filename).split('/').pop();
          where = ' @ ' + file + ':' + (e.lineno || 0) + ':' + (e.colno || 0);
        }
        error('运行时', msg + where);
      });
      root.addEventListener('unhandledrejection', (e) => {
        const r = e && e.reason;
        const msg = (r && (r.message || r.stack)) ? errorText(r) : String(r);
        error('Promise', msg);
      });
    }
  }

  function environment() {
    const nav = root.navigator || {};
    const scr = root.screen || {};
    const ua = nav.userAgent || '未知';
    const isTauri = !!(root.__TAURI__ || root.__TAURI_INTERNALS__ || /tauri/i.test(ua));
    const lines = [];
    lines.push('应用版本：' + APP_VERSION + '（三维 / 全中文工作台）');
    lines.push('运行形态：' + (isTauri ? 'Windows 桌面程序（Tauri / WebView2）' : '本地页面（浏览器）'));
    lines.push('平台：' + (nav.platform || '未知') + ' · 语言 ' + (nav.language || '未知'));
    if (scr.width) lines.push('屏幕：' + scr.width + '×' + scr.height + ' · 像素比 ' + (root.devicePixelRatio || 1));
    let tz = '';
    try { tz = (root.Intl && Intl.DateTimeFormat) ? (Intl.DateTimeFormat().resolvedOptions().timeZone || '') : ''; } catch (e) {}
    if (tz) lines.push('时区：' + tz);
    lines.push('User-Agent：' + ua);
    lines.push('本地存储：' + (root.localStorage ? '可用' : '不可用（日志仅本次会话有效）'));
    return lines;
  }

  function summarizeWorkspace() {
    const S = App.state;
    const lines = [];
    if (!S || !S.workspaces) return lines;
    const cur = S.current && S.current();
    lines.push('工作区数量：' + S.workspaces.length + (cur ? '（当前「' + cur.name + '」）' : ''));
    if (!cur) return lines;
    let unitLabel = cur.unitSystemId || '—';
    try {
      const sys = App.units && App.units.get ? App.units.get(cur.unitSystemId) : null;
      if (sys && sys.label) unitLabel = sys.label;
    } catch (e) {}
    const dec = (S.settings && S.settings.decimals != null) ? S.settings.decimals : '—';
    lines.push('单位制：' + unitLabel + ' · 保留小数位 ' + dec);
    lines.push('构件 ' + (cur.components || []).length + ' · 铰点 ' + (cur.joints || []).length +
      ' · 二力杆 ' + (cur.cylinders || []).length + ' · 外力 ' + (cur.loads || []).length +
      ' · 组件 ' + (cur.componentGroups || []).length);
    lines.push('全局加速度：' + (cur.gravity && cur.gravity.enabled !== false ? ('启用 ' + cur.gravity.gMeters + ' m/s²') : '停用'));
    const r = S.result;
    if (r) {
      lines.push('静力求解：' + r.status + '（方程 ' + r.equations + ' / 未知量 ' + r.unknowns + ' / 秩 ' + r.rank +
        ' / 机构自由度 ' + r.mechanismCount + ' / 多余约束 ' + r.redundancy + '）' +
        (r.warnings && r.warnings.length ? ' · 告警 ' + r.warnings.length + ' 条' : ''));
    } else {
      lines.push('静力求解：未求解');
    }
    const cp = App.constraintPanel && App.constraintPanel.ui && App.constraintPanel.ui.report;
    if (cp) {
      lines.push('约束检查：支承约束 ' + (cp.support ? (cp.support.verdict || cp.support.level) : '—') +
        '；完整约束 ' + (cp.full ? (cp.full.verdict || cp.full.level) : '—'));
    }
    const opt = App.optimizerPanel && App.optimizerPanel.ui;
    if (opt) {
      if (opt.running) lines.push('铰点优化：运行中');
      else if (opt.result) {
        const res = opt.result;
        const b = res.before && res.before.perf, a = res.after && res.after.perf;
        lines.push('铰点优化：已完成，目标 J ' + (b != null ? b.toFixed(4) : '—') + ' → ' + (a != null ? a.toFixed(4) : '—') +
          '（' + (res.evalCount != null ? res.evalCount : '—') + ' 次评估，' + (res.feasible ? '约束满足' : '需复核约束') + '）');
      } else lines.push('铰点优化：未运行');
    }
    const sel = S.selection || {};
    const selText = sel.componentId ? '构件' : sel.jointId ? '铰点' : sel.cylinderId ? '二力杆' : sel.loadId ? '外力' : sel.groupId ? '组件' : '无';
    lines.push('当前选中：' + selText);
    return lines;
  }

  /* 生成可读诊断文本（反馈 / Issue 用） */
  function snapshot(opts) {
    opts = opts || {};
    const out = [];
    out.push('=== ' + APP_NAME + ' · 反馈诊断信息 ===');
    out.push('生成时间：' + stamp(new Date()));
    environment().forEach((x) => out.push(x));
    out.push('');
    out.push('--- 当前工作区摘要 ---');
    const sum = summarizeWorkspace();
    if (sum.length) sum.forEach((x) => out.push(x)); else out.push('（无工作区）');
    out.push('');
    const msgs = (App.workbench && App.workbench.ui && App.workbench.ui.messages) || [];
    const recentMsgs = msgs.slice(-40);
    out.push('--- 消息栏（最近 ' + recentMsgs.length + ' / 共 ' + msgs.length + ' 条）---');
    if (!recentMsgs.length) out.push('（无）');
    recentMsgs.forEach((m) => out.push('[' + (m.time || '') + '] ' + (m.level || '') + ' [' + (m.assoc || '') + '] ' + (m.text || '')));
    out.push('');
    const maxEv = Number(opts.maxEvents) > 0 ? Number(opts.maxEvents) : 160;
    const evs = state.events.slice(-maxEv);
    out.push('--- 运行记录（最近 ' + evs.length + ' / 共 ' + state.events.length + ' 条）---');
    if (!evs.length) out.push('（无）');
    evs.forEach((e) => out.push('[' + e.t + '] ' + e.level + ' [' + e.source + '] ' + e.text));
    out.push('');
    out.push('--- 说明 ---');
    out.push('以上仅包含运行环境、模型规模计数与操作 / 异常记录，不包含铰点坐标、载荷数值或工程文件内容。');
    return out.join('\n');
  }

  function clear() { state.events = []; persist(true); }
  function flush() { persist(true); }
  function events() { return state.events.slice(); }
  function filename() {
    const d = new Date();
    return '空间杆系求解-诊断日志-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' +
      pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) + '.txt';
  }

  App.diag = {
    APP_NAME, APP_VERSION, KEY, MAX,
    init, log, info, warn, error, action, capture,
    environment, summarizeWorkspace, snapshot, clear, flush, events, filename
  };
})(typeof window !== 'undefined' ? window : globalThis);
