/* workbench.js — 全中文四栏工作台
 * 左栏：模型树 | 载荷与约束（二力杆 / 外力 / 固定端 / 全局加速度）
 * 属性栏：独立成列，位于模型树栏右侧、图形窗口左侧（随模型树选中对象联动）
 * 右栏：求解结果 | 约束检查 | 铰点优化
 * 模型树内直接管理工作区、构件（含铰点子项）、组件；添加构件为紧贴「＋」按钮的小浮层。
 */
(function (root) {
  'use strict';
  const App = (root.App = root.App || {});
  const S = App.state;
  const $ = (id) => typeof document !== 'undefined' && document.getElementById ? document.getElementById(id) : null;
  const qsa = (sel, el) => {
    const scope = el || (typeof document !== 'undefined' ? document : null);
    return scope && scope.querySelectorAll ? Array.prototype.slice.call(scope.querySelectorAll(sel)) : [];
  };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const ui = {
    expanded: new Set(['root', 'workspaces', 'components']),
    multiComponents: new Set(),
    filter: '', messages: [], messagesVisible: true,
    leftTab: 'tree', rightTab: 'result', toastWrapped: false
  };

  const ICON_COPY = '<svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.4" y="5.4" width="9.2" height="9.2" rx="1.4"/><path d="M2.8 10.6c-.75 0-1.3-.6-1.3-1.3V2.8c0-.75.6-1.3 1.3-1.3h6.5c.75 0 1.3.6 1.3 1.3v1.2"/></svg>';
  const ICON_DEL = '<svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 4.6h9.6"/><path d="M6.2 4.6V3.4c0-.5.4-.9.9-.9h1.8c.5 0 .9.4.9.9v1.2"/><path d="M4.4 4.6l.5 7.1c0 .6.5 1 1.1 1h4c.6 0 1.1-.4 1.1-1l.5-7.1"/></svg>';
  const ICON_ADD = '<svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M8 3.2v9.6M3.2 8h9.6"/></svg>';
  const ICON_UNLOCK = '<svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.4" y="7" width="9.2" height="6.6" rx="1.6"/><path d="M5.4 7V5.1a2.6 2.6 0 0 1 4.9-1.2"/></svg>';
  const ICON_LOCK = '<svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.4" y="7" width="9.2" height="6.6" rx="1.6" fill="currentColor"/><path d="M5.4 7V5.1a2.6 2.6 0 0 1 5.2 0V7"/></svg>';

  function fmtTime(d) {
    const p = (n) => String(n).padStart(2, '0');
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }
  function fmtStamp(d) {
    return d.getFullYear() + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + String(d.getDate()) + ' ' + fmtTime(d);
  }
  function circled(n) { const s = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳'; return s[n - 1] || ('(' + n + ')'); }
  function fmtCoord(v) { const d = S.settings && S.settings.decimals != null ? S.settings.decimals : 1; return Number(v || 0).toFixed(Math.min(3, d)); }
  function statusLabel(st) {
    return ({ determinate: '静定', indeterminate: '非静定', mechanism: '机构', singular: '奇异',
      near_singular: '近奇异', underdetermined: '约束不足', indeterminate_missing: '缺弹性参数', empty: '空' })[st] || st;
  }

  /* ---------- 消息 ---------- */
  function log(level, text, assoc) {
    const lvl = level === '错误' || level === 'Error' || level === 'Warning' || level === '警告' ? level : '提示';
    const norm = (lvl === 'Error' || lvl === '错误') ? '错误' : (lvl === 'Warning' || lvl === '警告') ? '警告' : '提示';
    ui.messages.push({ level: norm, text: String(text || ''), assoc: assoc || '模型', time: fmtTime(new Date()), count: 1 });
    if (ui.messages.length > 300) ui.messages.shift();
    if (App.diag) App.diag.log(norm, assoc || '模型', text);
    renderMessages();
  }
  function renderMessages() {
    const body = $('messagesBody');
    const c = { '错误': 0, '警告': 0, '提示': 0 };
    ui.messages.forEach((m) => { c[m.level]++; });
    const setTxt = (id, v) => { const e = $(id); if (e) e.textContent = String(v); };
    setTxt('errCount', c['错误']); setTxt('warnCount', c['警告']); setTxt('infoCount', c['提示']);
    const summary = (c['错误'] + c['警告']) ? (c['错误'] + ' 错误，' + c['警告'] + ' 警告') : (ui.messages.length + ' 条提示');
    setTxt('stMsgSummary', ui.messages.length ? summary : '无消息');
    if (!body) return;
    const show = {
      '错误': !$('showErrors') || $('showErrors').checked,
      '警告': !$('showWarnings') || $('showWarnings').checked,
      '提示': !$('showInfo') || $('showInfo').checked
    };
    const list = ui.messages.filter((m) => show[m.level]);
    body.innerHTML = list.map((m) => '<div class="msg-row msg-' + (m.level === '错误' ? 'error' : m.level === '警告' ? 'warning' : 'info') + '">' +
      '<span class="msg-text">' + esc(m.text) + (m.count > 1 ? ' <em>×' + m.count + '</em>' : '') + '</span>' +
      '<span class="msg-assoc">' + esc(m.assoc) + '</span>' +
      '<span class="msg-time">' + esc(m.time) + '</span></div>').join('');
    body.scrollTop = body.scrollHeight;
  }
  function toggleMessages(force) {
    ui.messagesVisible = force == null ? !ui.messagesVisible : !!force;
    const p = $('messagesPane'); if (p) p.hidden = !ui.messagesVisible;
    if (App.canvas && App.canvas.render) App.canvas.render();
  }

  /* ---------- 模型树 ---------- */
  function node(key, kind, label, opts) {
    return Object.assign({ key, kind, label, tab: null, id: null, count: null, children: [], depth: 0, state: 'ok', actions: [], draggable: false }, opts || {});
  }
  function buildTree() {
    const ws = S.current();
    const M = App.model;
    const root = node('root', 'root', '模型', { children: [] });
    root.children.push(node('workspaces', 'group', '工作区', {
      count: S.workspaces.length, actions: ['ws-add'],
      children: S.workspaces.map((w) => node('ws:' + w.id, 'workspace', w.name, {
        id: w.id, state: w.id === S.activeId ? 'active' : 'ok', actions: ['copy', 'delete']
      }))
    }));
    const comps = node('components', 'group', '构件', {
      count: ws ? ws.components.length : 0, actions: ['comp-add'], children: []
    });
    if (ws) {
      const groups = M.ensureGroups ? M.ensureGroups(ws) : [];
      const emitted = new Set();
      const compNode = (c) => node('comp:' + c.id, 'component', c.name, {
        id: c.id, state: S.selection.componentId === c.id ? 'active' : 'ok',
        locked: !!c.coordLocked,
        caret: true, draggable: true, actions: ['lock', 'copy', 'delete'],
        children: (c.hinges || []).map((h) => {
          const j = M.jointById(ws, h.jointId);
          if (!j) return null;
          const no = M.jointNumbering(ws).numbers[j.id] || 1;
          return node('hinge:' + c.id + ':' + j.id, 'hinge', '铰点 ' + circled(no) + ' (' + fmtCoord(j.x) + ', ' + fmtCoord(j.y) + ', ' + fmtCoord(j.z || 0) + ')', {
            id: j.id, componentId: c.id, jointId: j.id,
            state: S.selection.jointId === j.id ? 'active' : 'ok'
          });
        }).filter(Boolean)
      });
      ws.components.forEach((c) => {
        const g = groups.find((x) => x.componentIds.includes(c.id));
        if (!g) { comps.children.push(compNode(c)); return; }
        if (emitted.has(g.id)) return;
        emitted.add(g.id);
        comps.children.push(node('group:' + g.id, 'group-item', g.name, {
          id: g.id, count: g.componentIds.length, caret: true, actions: ['copy', 'delete'], state: S.selection.groupId === g.id ? 'active' : 'ok',
          children: g.componentIds.map((id) => M.componentById(ws, id)).filter(Boolean).map(compNode)
        }));
      });
    }
    const r = S.result;
    const chk = App.constraintPanel && App.constraintPanel.ui.report;
    const result = node('result', 'result', '求解结果' + (r ? ' · ' + statusLabel(r.status) : ' · 未求解') + (chk ? ' · 已检查' : ''), {
      tab: 'result', state: (r && r.warnings && r.warnings.length) || (chk && (chk.support.level !== 'determinate' || chk.full.level !== 'determinate')) ? 'warn' : (r || chk ? 'ok' : 'muted')
    });
    root.children.push(comps, result);
    return root;
  }
  function matchesFilter(n, text) {
    if (!text) return true;
    return n.label.toLowerCase().includes(text.toLowerCase());
  }
  function renderOutline() {
    const box = $('outlineTree'); if (!box) return;
    const tree = buildTree();
    ui.nodes = new Map();
    const lines = [];
    const visit = (n, depth) => {
      n.depth = depth;
      ui.nodes.set(n.key, n);
      const hasKids = n.children.length > 0;
      const open = ui.expanded.has(n.key) || !!ui.filter;
      const start = lines.length;
      if (hasKids && open) n.children.forEach((c) => visit(c, depth + 1));
      const childCount = lines.length - start;
      if (!matchesFilter(n, ui.filter) && !childCount) { lines.length = start; return; }
      const caret = hasKids
        ? '<span class="tree-caret" data-toggle="' + esc(n.key) + '">' + (open ? '▾' : '▸') + '</span>'
        : '<span class="tree-caret blank"></span>';
      const badge = n.count != null && (n.kind === 'group' || n.kind === 'group-item') ? '<span class="tree-count">' + n.count + '</span>' : '';
      const acts = (n.actions || []).map((a) => {
        if (a === 'ws-add' || a === 'comp-add') {
          const t = a === 'ws-add' ? '增加工作区' : '添加构件';
          return '<button class="tree-act add" type="button" data-tact="' + a + '" title="' + t + '">' + ICON_ADD + '</button>';
        }
        if (a === 'lock') {
          return '<button class="tree-act lock' + (n.locked ? ' locked' : '') + '" type="button" data-tact="lock" data-kind="' + esc(n.kind) + '" data-id="' + esc(n.id) + '" title="' + (n.locked ? '坐标已锁定（点击解锁）' : '坐标已解锁（点击锁定）') + '" aria-pressed="' + (n.locked ? 'true' : 'false') + '">' + (n.locked ? ICON_LOCK : ICON_UNLOCK) + '</button>';
        }
        if (a === 'copy') return '<button class="tree-act" type="button" data-tact="copy" data-kind="' + esc(n.kind) + '" data-id="' + esc(n.id) + '" title="复制">' + ICON_COPY + '</button>';
        if (a === 'delete') return '<button class="tree-act danger" type="button" data-tact="delete" data-kind="' + esc(n.kind) + '" data-id="' + esc(n.id) + '" title="删除">' + ICON_DEL + '</button>';
        return '';
      }).join('');
      const multi = n.kind === 'component' && ui.multiComponents.has(n.id) ? ' multi' : '';
      const drag = n.draggable ? ' draggable="true"' : '';
      lines.splice(start, 0, '<div class="tree-row state-' + esc(n.state || 'ok') + ' kind-' + esc(n.kind) + multi + '" data-key="' + esc(n.key) + '"' + drag +
        ' style="padding-left:' + (4 + depth * 12) + 'px;--ind:' + (depth * 12) + 'px">' +
        caret + treeIcon(n.kind, n.state) + '<span class="tree-label" data-label="' + esc(n.key) + '">' + esc(n.label) + '</span>' + badge +
        '<span class="tree-gap"></span>' + (acts ? '<span class="tree-actions">' + acts + '</span>' : '') + '</div>');
    };
    visit(tree, 0);
    box.innerHTML = lines.join('');
  }
  function treeIcon(kind) {
    const glyph = ({ root: '◈', group: '▤', workspace: '▣', 'group-item': '◇', component: '⟋', hinge: '●', result: '✓' })[kind] || '·';
    return '<span class="tree-icon" aria-hidden="true">' + glyph + '</span>';
  }
  /* 选中对象决定属性栏展示哪张卡片（component / cylinder / load）；属性栏常驻，不切换右栏标签 */
  function syncPropTab() {
    const sel = S.selection || {};
    S.tab = sel.cylinderId ? 'cylinder' : sel.loadId ? 'load' : 'component';
  }
  function selectNode(n) {
    if (!n) return;
    ui.multiComponents.clear();
    if (n.kind === 'workspace' && n.id) { if (App.app && App.app.switchWorkspace) App.app.switchWorkspace(n.id); return; }
    if (n.kind === 'group-item') {
      S.selection = { componentId: null, jointId: null, cylinderId: null, loadId: null, groupId: n.id };
      syncPropTab();
    } else if (n.kind === 'component') {
      S.selection = { componentId: n.id, jointId: null, cylinderId: null, loadId: null, groupId: null };
      syncPropTab();
    } else if (n.kind === 'hinge') {
      S.selection = { componentId: n.componentId, jointId: n.jointId, cylinderId: null, loadId: null, groupId: null };
      syncPropTab();
    } else if (n.kind === 'result') {
      setRightTab('result');
    }
    if (App.ui && App.ui.refresh) App.ui.refresh();
    if (App.canvas && App.canvas.render) App.canvas.render();
  }

  /* ---------- 添加构件浮层（紧贴「构件 ＋」按钮，非模态、不遮罩） ---------- */
  function placePicker() {
    const p = $('tplPicker'); if (!p || !p.style) return;
    const anchor = typeof document !== 'undefined' && document.querySelector ? document.querySelector('[data-tact="comp-add"]') : null;
    const r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : null;
    const pw = (p.offsetWidth || 236), ph = (p.offsetHeight || 264);
    const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
    const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
    let left = r ? r.right + 6 : 250;
    let top = r ? r.bottom + 3 : 60;
    if (left + pw > vw - 8) left = r ? r.left - pw - 6 : vw - pw - 8;
    if (left < 8) left = 8;
    if (top + ph > vh - 8) top = Math.max(8, vh - ph - 8);
    if (top < 8) top = 8;
    p.style.left = Math.round(left) + 'px';
    p.style.top = Math.round(top) + 'px';
  }
  function openPicker() {
    const p = $('tplPicker'); if (!p) return;
    if (App.ui && App.ui.renderTemplates) App.ui.renderTemplates();
    p.hidden = false;
    placePicker();
    const inp = $('tplHingeInput');
    if (inp && inp.focus) { try { inp.focus(); } catch (e) {} }
  }
  function closePicker() { const p = $('tplPicker'); if (p) p.hidden = true; }

  /* ---------- 添加工作区浮层（紧贴「工作区 ＋」按钮，与添加构件一致的非模态浮层） ---------- */
  function placeWsPicker() {
    const p = $('wsPicker'); if (!p || !p.style) return;
    const anchor = typeof document !== 'undefined' && document.querySelector ? document.querySelector('[data-tact="ws-add"]') : null;
    const r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : null;
    const pw = (p.offsetWidth || 236), ph = (p.offsetHeight || 110);
    const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
    const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
    let left = r ? r.right + 6 : 250;
    let top = r ? r.bottom + 3 : 40;
    if (left + pw > vw - 8) left = r ? r.left - pw - 6 : vw - pw - 8;
    if (left < 8) left = 8;
    if (top + ph > vh - 8) top = Math.max(8, vh - ph - 8);
    if (top < 8) top = 8;
    p.style.left = Math.round(left) + 'px';
    p.style.top = Math.round(top) + 'px';
  }
  function openWsPicker() {
    const p = $('wsPicker'); if (!p) return;
    const inp = $('wsNameInput');
    if (inp) inp.value = '';
    p.hidden = false;
    placeWsPicker();
    if (inp && inp.focus) { try { inp.focus(); } catch (e) {} }
  }
  function closeWsPicker() { const p = $('wsPicker'); if (p) p.hidden = true; }
  function submitWsPicker() {
    const inp = $('wsNameInput');
    const raw = inp ? String(inp.value == null ? '' : inp.value).trim() : '';
    const ok = App.app && App.app.addWorkspace ? App.app.addWorkspace(raw) : false;
    if (ok !== false) {
      closeWsPicker();
      if (inp) inp.value = '';
    }
  }

  /* ---------- 模型树操作（复制 / 删除 / 分组 / 改名 / 排序） ---------- */
  function commitRefresh(msg, isErr) {
    S.result = null;
    S.commit();
    if (App.ui) App.ui.refresh();
    if (App.canvas) App.canvas.render();
    if (msg) S.toast(msg, !!isErr);
  }
  function treeAction(act, kind, id) {
    const ws = S.current();
    const M = App.model;
    if (act === 'ws-add') { openWsPicker(); return; }
    if (act === 'comp-add') { openPicker(); return; }
    if (!ws) return;
    if (act === 'lock') {
      if (kind === 'component') {
        const c = M.componentById(ws, id); if (!c) return;
        c.coordLocked = !c.coordLocked;
        S.commit(); if (App.ui) App.ui.refresh();
        S.toast(c.coordLocked ? ('构件「' + c.name + '」坐标已锁定。') : ('构件「' + c.name + '」坐标已解锁。'));
      }
      return;
    }
    if (act === 'copy') {
      if (kind === 'workspace') { if (App.app) App.app.duplicateWorkspace(id); return; }
      if (kind === 'component') {
        const c = M.duplicateComponent(ws, id);
        if (c) commitRefresh('已复制构件为「' + c.name + '」。');
        return;
      }
      if (kind === 'group-item') {
        const g = M.duplicateGroup(ws, id);
        if (g) commitRefresh('已复制组件为「' + g.name + '」。');
        return;
      }
      return;
    }
    if (act === 'delete') {
      if (kind === 'workspace') { if (App.app) App.app.deleteWorkspace(id); return; }
      if (kind === 'component') {
        const c = M.componentById(ws, id); if (!c) return;
        App.dialog.confirm('删除构件', '确定删除构件「' + c.name + '」？\n与其相连的二力杆可能一并删除。', () => {
          M.removeComponent(ws, id); S.clearSelection(); commitRefresh('构件「' + c.name + '」已删除。');
        }, { okText: '删除' });
        return;
      }
      if (kind === 'group-item') {
        const g = M.ensureGroups(ws).find((x) => x.id === id); if (!g) return;
        App.dialog.confirm('删除组件', '确定删除组件「' + g.name + '」及其中的 ' + g.componentIds.length + ' 个构件？', () => {
          g.componentIds.slice().forEach((cid) => M.removeComponent(ws, cid));
          M.ungroupComponents(ws, id); S.clearSelection(); commitRefresh('组件「' + g.name + '」已删除。');
        }, { okText: '删除' });
        return;
      }
    }
    if (act === 'saveTpl') {
      let compIds = [];
      let baseName = '自定义构件';
      if (kind === 'group-item') {
        const g = M.ensureGroups(ws).find((x) => x.id === id); if (!g) return;
        compIds = g.componentIds.slice();
        baseName = (g.name || '组件') + ' 模板';
      } else if (kind === 'component') {
        const multi = Array.from(ui.multiComponents).filter((cid) => M.componentById(ws, cid));
        compIds = multi.length >= 2 ? multi : [id];
        const c0 = M.componentById(ws, compIds[0]);
        baseName = compIds.length > 1 ? '组合模板' : ((c0 ? c0.name : '构件') + ' 模板');
      }
      if (!compIds.length) return;
      const used = new Set(Object.keys(S.customTemplates || {}).map((k) => S.customTemplates[k].name));
      let defName = baseName, n = 2;
      while (used.has(defName)) { defName = baseName + ' ' + n; n++; }
      App.dialog.prompt('保存为模板', '将所选 ' + compIds.length + ' 个构件的铰点布置保存为自定义模板，之后可在「构件 ＋」浮层中直接添加。\n输入模板名称：', defName, (name) => {
        if (App.app && App.app.saveComponentsAsTemplate) App.app.saveComponentsAsTemplate(ws, compIds, name);
      });
      return;
    }
    if (act === 'rename') {
      if (kind === 'workspace') {
        const w = S.workspaces.find((x) => x.id === id); if (!w) return;
        App.dialog.prompt('重命名工作区', '输入新的工作区名称：', w.name, (name) => {
          if (w.id === S.activeId) App.app.renameWorkspace(name);
          else { w.name = String(name).trim() || w.name; commitRefresh('工作区已重命名。'); }
        });
        return;
      }
      if (kind === 'component') {
        const c = M.componentById(ws, id); if (!c) return;
        App.dialog.prompt('重命名构件', '输入新的构件名称：', c.name, (name) => {
          const nm = String(name == null ? '' : name).trim(); if (!nm) return;
          c.name = nm; commitRefresh('构件已重命名为「' + nm + '」。');
        });
        return;
      }
      if (kind === 'group-item') {
        const g = M.ensureGroups(ws).find((x) => x.id === id); if (!g) return;
        App.dialog.prompt('重命名组件', '输入新的组件名称：', g.name, (name) => {
          const nm = String(name == null ? '' : name).trim(); if (!nm) return;
          g.name = nm; commitRefresh('组件已重命名为「' + nm + '」。');
        });
        return;
      }
    }
  }
  /* 将给定构件集合合并为组件（至少 2 个）；返回组件对象 */
  function groupByIds(ws, ids) {
    const M = App.model;
    const uniq = Array.from(new Set((ids || []).filter((id) => M.componentById(ws, id))));
    if (uniq.length < 2) { S.toast('请至少勾选两个构件再组合为组件。', true); return null; }
    for (let i = 1; i < uniq.length; i++) M.groupComponents(ws, uniq[i], uniq[0]);
    ui.multiComponents.clear();
    const g = M.groupOfComponent(ws, uniq[0]) || null;
    commitRefresh('已组合为组件（' + uniq.length + ' 个构件）。');
    return g;
  }
  function groupSelected(ws) {
    const ids = Array.from(ui.multiComponents);
    if (ids.length < 2) { S.toast('请按住 Ctrl 选择至少两个构件，再组合为组件。', true); return null; }
    return groupByIds(ws, ids);
  }
  /* ---------- 组合为组件小浮层（右键构件 → 组合为组件；勾选成员后确认） ---------- */
  function placeGroupPicker() {
    const p = $('groupPicker'); if (!p || !p.style) return;
    const lp = $('leftPane');
    const r = lp && lp.getBoundingClientRect ? lp.getBoundingClientRect() : null;
    const pw = p.offsetWidth || 220, ph = p.offsetHeight || 240;
    const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
    const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
    let left = r && r.width ? r.right + 6 : 250;
    let top = r && r.height ? r.top + 88 : 120;
    if (left + pw > vw - 8) left = Math.max(8, vw - pw - 8);
    if (top + ph > vh - 8) top = Math.max(8, vh - ph - 8);
    if (top < 8) top = 8;
    p.style.left = Math.round(left) + 'px';
    p.style.top = Math.round(top) + 'px';
  }
  function openGroupPicker(seedId) {
    const p = $('groupPicker'); if (!p) return;
    const ws = S.current(); if (!ws) return;
    const checked = new Set();
    ui.multiComponents.forEach((id) => checked.add(id));
    if (seedId) checked.add(seedId);
    const list = $('groupPickerList');
    if (list) {
      list.innerHTML = ws.components.length ? ws.components.map((c) =>
        '<label class="group-pick-item"><input type="checkbox" data-group-pick value="' + esc(c.id) + '"' + (checked.has(c.id) ? ' checked' : '') + '>' +
        '<span class="group-dot" style="background:' + esc(c.color || '#64748b') + '"></span><span class="group-name">' + esc(c.name) + '</span></label>').join('')
        : '<span class="mini">尚无构件</span>';
    }
    const hint = $('groupPickerHint');
    if (hint) hint.textContent = '已选 ' + checked.size + ' 个，至少 2 个';
    p.hidden = false;
    placeGroupPicker();
  }
  function closeGroupPicker() { const p = $('groupPicker'); if (p) p.hidden = true; }
  function syncGroupPickerHint() {
    const hint = $('groupPickerHint');
    if (hint) hint.textContent = '已选 ' + qsa('#groupPickerList input[data-group-pick]').filter((el) => el.checked).length + ' 个，至少 2 个';
  }
  function confirmGroupPicker() {
    const ws = S.current(); if (!ws) return null;
    const ids = qsa('#groupPickerList input[data-group-pick]').filter((el) => el.checked).map((el) => el.value);
    if (ids.length < 2) { S.toast('请勾选至少两个构件再组合为组件。', true); return null; }
    closeGroupPicker();
    return groupByIds(ws, ids);
  }
  function ungroupFor(ws, kind, id) {
    const M = App.model;
    if (kind === 'group-item') { if (M.ungroupComponents(ws, id)) { S.selection.groupId = null; commitRefresh('已解除组件。'); } return; }
    if (kind === 'component') {
      const g = M.groupOfComponent(ws, id);
      if (g && M.ungroupComponents(ws, g.id)) { S.selection.groupId = null; commitRefresh('已解除组件。'); }
    }
  }
  function showTreeMenu(x, y, kind, id) {
    const menu = $('treeMenu'); if (!menu) return;
    menu.dataset.kind = kind; menu.dataset.id = id || '';
    const title = $('treeMenuTitle');
    const ws = S.current();
    if (title) title.textContent = ({ component: '构件', workspace: '工作区', 'group-item': '组件' })[kind] || '模型';
    const inGroup = kind === 'component' && ws && App.model.groupOfComponent(ws, id);
    menu.querySelectorAll('[data-tmact]').forEach((b) => {
      const a = b.dataset.tmact;
      b.hidden = false;
      if (kind === 'workspace' && (a === 'group' || a === 'ungroup' || a === 'saveTpl')) b.hidden = true;
      if (kind === 'component' && a === 'ungroup') b.hidden = !inGroup;
      if (kind === 'group-item' && a === 'group') b.hidden = true;
    });
    menu.hidden = false;
    if (menu.style) { menu.style.left = Math.min(x || 0, 520) + 'px'; menu.style.top = Math.min(y || 0, 760) + 'px'; }
  }

  /* ---------- 并列标签页 ---------- */
  function setLeftTab(tab) {
    ui.leftTab = tab === 'loads' ? 'loads' : 'tree';
    if (ui.leftTab === 'tree' && S.tool !== 'select') S.setTool('select');
    qsa('[data-lview]').forEach((el) => { if (el.dataset) el.hidden = el.dataset.lview !== ui.leftTab; });
    syncControls();
    if (App.canvas && App.canvas.updateBar) App.canvas.updateBar();
    if (App.canvas && App.canvas.render) App.canvas.render();
  }
  function setRightTab(tab) {
    ui.rightTab = (tab === 'check' || tab === 'optimize') ? tab : 'result';
    const opt = $('optBody'), tabc = $('rightContent');
    if (opt) opt.hidden = ui.rightTab !== 'optimize';
    if (tabc) tabc.hidden = ui.rightTab === 'optimize';
    syncControls();
    if (App.ui && App.ui.refreshPanels) App.ui.refreshPanels();
    if (ui.rightTab === 'optimize' && App.optimizerPanel) App.optimizerPanel.render();
    if (App.canvas && App.canvas.render) App.canvas.render();
  }

  /* ---------- 命令执行 ---------- */
  function execCmd(cmd) {
    if (!cmd) return;
    const app = App.app || {};
    const ws = S.current();
    if (cmd.indexOf('tool:') === 0) {
      const t = cmd.slice(5);
      if (app.toggleTool) app.toggleTool(t); else S.setTool(t);
      syncControls();
      return;
    }
    if (cmd.indexOf('view:') === 0) { if (App.canvas && App.canvas.viewAlongAxis) App.canvas.viewAlongAxis(cmd.slice(5), 1); return; }
    switch (cmd) {
      case 'solve': if (app.solve) app.solve(); else if ($('btnSolve')) $('btnSolve').click(); break;
      case 'check': setRightTab('check'); if (App.constraintPanel) App.constraintPanel.run(); break;
      case 'optimize': setRightTab('optimize'); break;
      case 'open-library': openPicker(); break;
      case 'clear-result': S.result = null; if (App.ui) App.ui.refresh(); if (App.canvas) App.canvas.render(); log('提示', '已清除求解结果', '求解'); break;
      case 'import': if ($('btnImport')) $('btnImport').click(); break;
      case 'export': if ($('btnExport')) $('btnExport').click(); break;
      case 'undo': if ($('btnUndo')) $('btnUndo').click(); break;
      case 'redo': if ($('btnRedo')) $('btnRedo').click(); break;
      case 'fit': if (App.canvas) App.canvas.fit(); break;
      case 'home': if (App.canvas) App.canvas.home(); break;
      case 'zoomin': if (App.canvas) App.canvas.zoom(1.15); break;
      case 'zoomout': if (App.canvas) App.canvas.zoom(1 / 1.15); break;
      case 'shot': if (app.takeScreenshot) app.takeScreenshot('copy'); break;
      case 'toggle-labels': S.showLabels = S.showLabels === false; S.persist(); syncControls(); if (App.canvas) App.canvas.render(); break;
      case 'toggle-dof': S.showDof = S.showDof === 'always' ? 'select' : 'always'; syncControls(); if (App.canvas) App.canvas.render(); break;
      case 'toggle-messages': toggleMessages(); break;
      case 'clear-messages': ui.messages = []; renderMessages(); break;
      case 'ws-dup': if (app.duplicateWorkspace && ws) app.duplicateWorkspace(ws.id); break;
      case 'ws-add': openWsPicker(); break;
      default: break;
    }
  }

  function syncControls() {
    qsa('[data-ltab]').forEach((b) => b.classList.toggle('active', b.dataset.ltab === ui.leftTab));
    qsa('[data-rtab]').forEach((b) => b.classList.toggle('active', b.dataset.rtab === ui.rightTab));
    qsa('[data-tool]').forEach((b) => b.classList.toggle('active', S.tool === b.dataset.tool));
    const mode = $('geoMode');
    if (mode) mode.textContent = ({ select: '选择', cylinder: '绘制二力杆', load: '添加外力', anchor: '固定端' })[S.tool] || '选择';
    const tip = $('toolTip');
    if (tip) tip.textContent = ({
      select: '选择构件或铰点；在画布上拖动可调整位置',
      cylinder: '依次点击两个铰点放置二力杆，按 Esc 退出',
      load: '在构件上单击添加外力，按 Esc 退出',
      anchor: '在空白处单击放置固定端，按 Esc 退出'
    })[S.tool] || '';
  }

  /* ---------- 载荷与约束列表 ---------- */
  function renderLoadsList() {
    const box = $('loadsList'); if (!box) return;
    const ws = S.current();
    if (!ws) { box.innerHTML = ''; return; }
    const M = App.model;
    const sel = S.selection || {};
    const chip = (kind, id, text, active) =>
      '<button type="button" class="load-chip' + (active ? ' active' : '') + '" data-pick-kind="' + kind + '" data-id="' + esc(id) + '">' + esc(text) + '</button>';
    let h = '';
    h += '<div class="loads-sec"><div class="loads-head"><span>二力杆</span><b>' + ws.cylinders.length + '</b></div><div class="load-chips">' +
      (ws.cylinders.length ? ws.cylinders.map((cy) => chip('cylinder', cy.id, cy.name + (cy.role === 'load' ? ' · 载荷' : ''), sel.cylinderId === cy.id)).join('') : '<span class="mini">尚无二力杆</span>') + '</div></div>';
    h += '<div class="loads-sec"><div class="loads-head"><span>外力</span><b>' + ws.loads.length + '</b></div><div class="load-chips">' +
      (ws.loads.length ? ws.loads.map((ld, i) => chip('load', ld.id, ld.name || ('外力 ' + (i + 1)), sel.loadId === ld.id)).join('') : '<span class="mini">尚无外力</span>') + '</div></div>';
    const anchors = ws.joints.filter((j) => M.membersOfJoint(ws, j.id).length === 0);
    const numbering = M.jointNumbering(ws);
    h += '<div class="loads-sec"><div class="loads-head"><span>固定端</span><b>' + anchors.length + '</b></div><div class="load-chips">' +
      (anchors.length ? anchors.map((j) => chip('joint', j.id, '铰点 ' + circled(numbering.numbers[j.id] || 1), sel.jointId === j.id)).join('') : '<span class="mini">尚无固定端</span>') + '</div></div>';
    box.innerHTML = h;
  }
  function pickFromLoads(kind, id) {
    const ws = S.current(); if (!ws) return;
    if (kind === 'cylinder') S.selection = { componentId: null, jointId: null, cylinderId: id, loadId: null, groupId: null };
    else if (kind === 'load') S.selection = { componentId: null, jointId: null, cylinderId: null, loadId: id, groupId: null };
    else if (kind === 'joint') S.selection = { componentId: null, jointId: id, cylinderId: null, loadId: null, groupId: null };
    syncPropTab();
    if (App.ui) App.ui.refresh();
    if (App.canvas) App.canvas.render();
  }

  /* ---------- 图形叠加与状态栏 ---------- */
  function niceRuler(pxVal, unit) {
    if (!isFinite(pxVal) || pxVal <= 0) return null;
    const raw = 110 / pxVal;
    const k = Math.floor(Math.log10(raw));
    const base = Math.pow(10, k);
    const cands = [1, 2, 5, 10].map((m) => m * base);
    let val = cands[0], best = Infinity;
    cands.forEach((v) => { const px = v * pxVal; const d = Math.abs(px - 120); if (d < best) { best = d; val = v; } });
    const px = val * pxVal;
    const fmt = (v) => (v >= 10000 || v < 0.001 ? v.toExponential(1) : String(Number(v.toPrecision(3))));
    return { px, unit, html: '<span>0</span><span>' + fmt(val / 2) + '</span><span>' + fmt(val) + ' (' + esc(unit) + ')</span>' };
  }
  function renderOverlays() {
    const stamp = $('geoStamp');
    if (stamp && !stamp.textContent) stamp.textContent = fmtStamp(new Date());
    const dt = $('propTarget');
    if (dt) dt.textContent = detailsTargetName();
    const selInfo = $('stSelection');
    if (selInfo) selInfo.textContent = selectionInfo();
  }
  function detailsTargetName() {
    const ws = S.current(), sel = S.selection || {};
    if (!ws) return '工作区';
    if (sel.jointId) { const j = App.model.jointById(ws, sel.jointId); return j ? '铰点 ' + circled(App.model.jointNumbering(ws).numbers[j.id] || 1) : '铰点'; }
    if (sel.componentId) { const c = App.model.componentById(ws, sel.componentId); return c ? c.name : '构件'; }
    if (sel.cylinderId) { const c = App.model.cylinderById(ws, sel.cylinderId); return c ? c.name : '二力杆'; }
    if (sel.loadId) { const l = ws.loads.find((x) => x.id === sel.loadId); return l ? (l.name || '外力') : '外力'; }
    return '工作区';
  }
  function selectionInfo() {
    const ws = S.current(), sel = S.selection || {};
    if (!ws) return '未选中';
    if (sel.jointId) { const j = App.model.jointById(ws, sel.jointId); return j ? ('铰点 (' + fmtCoord(j.x) + ', ' + fmtCoord(j.y) + ', ' + fmtCoord(j.z || 0) + ')') : '未选中'; }
    if (sel.componentId) { const c = App.model.componentById(ws, sel.componentId); return c ? ('构件：' + c.name + ' · ' + c.hinges.length + ' 铰点') : '未选中'; }
    if (sel.cylinderId) { const c = App.model.cylinderById(ws, sel.cylinderId); return c ? ('二力杆：' + c.name) : '未选中'; }
    if (sel.loadId) { const l = ws.loads.find((x) => x.id === sel.loadId); return l ? ('外力：' + (l.name || '外力')) : '未选中'; }
    return '未选中';
  }

  /* ---------- 事件绑定 ---------- */
  function bind() {
    const on = (el, ev, fn) => { if (el && el.addEventListener) el.addEventListener(ev, fn); };
    on($('mechApp'), 'click', (e) => {
      const t = e.target && e.target.closest ? e.target.closest('[data-act],[data-tool],[data-ltab],[data-rtab],[data-pick-kind]') : null;
      if (!t) return;
      e.preventDefault();
      if (t.dataset.pickKind) { pickFromLoads(t.dataset.pickKind, t.dataset.id); return; }
      if (t.dataset.ltab) setLeftTab(t.dataset.ltab);
      else if (t.dataset.rtab) setRightTab(t.dataset.rtab);
      else if (t.dataset.tool) execCmd('tool:' + t.dataset.tool);
      else execCmd(t.dataset.act);
    });

    const tree = $('outlineTree');
    on(tree, 'click', (e) => {
      const tb = e.target && e.target.closest ? e.target.closest('[data-toggle]') : null;
      if (tb) {
        const k = tb.dataset.toggle;
        if (ui.expanded.has(k)) ui.expanded.delete(k); else ui.expanded.add(k);
        renderOutline(); return;
      }
      const act = e.target && e.target.closest ? e.target.closest('[data-tact]') : null;
      if (act) {
        e.preventDefault(); if (e.stopPropagation) e.stopPropagation();
        treeAction(act.dataset.tact, act.dataset.kind, act.dataset.id);
        return;
      }
      const row = e.target && e.target.closest ? e.target.closest('.tree-row') : null;
      if (!row) return;
      const n = ui.nodes.get(row.dataset.key);
      if (n && n.kind === 'component' && (e.ctrlKey || e.metaKey)) {
        if (ui.multiComponents.has(n.id)) ui.multiComponents.delete(n.id); else ui.multiComponents.add(n.id);
        renderOutline(); return;
      }
      selectNode(n);
    });
    on(tree, 'dblclick', (e) => {
      const lb = e.target && e.target.closest ? e.target.closest('[data-label]') : null;
      if (!lb) return;
      const n = ui.nodes.get(lb.dataset.label);
      if (n && (n.kind === 'component' || n.kind === 'workspace' || n.kind === 'group-item')) treeAction('rename', n.kind, n.id);
    });
    on(tree, 'contextmenu', (e) => {
      const row = e.target && e.target.closest ? e.target.closest('.tree-row') : null;
      if (!row) return;
      const n = ui.nodes.get(row.dataset.key);
      if (!n || !['component', 'workspace', 'group-item'].includes(n.kind)) return;
      if (e.preventDefault) e.preventDefault();
      showTreeMenu(e.clientX, e.clientY, n.kind, n.id);
    });
    // 构件拖拽排序：源行半透明 + 目标行插入线（row 上方/下方 2px 高亮）+ 悬停行底色
    let dragCid = null, dragRowEl = null, dropRowEl = null;
    const clearDropMarks = () => { if (dropRowEl && dropRowEl.classList) dropRowEl.classList.remove('drop-before', 'drop-after'); dropRowEl = null; };
    const clearDragState = () => {
      clearDropMarks();
      if (dragRowEl && dragRowEl.classList) dragRowEl.classList.remove('dragging');
      dragRowEl = null; dragCid = null;
    };
    on(tree, 'dragstart', (e) => {
      const row = e.target && e.target.closest ? e.target.closest('.tree-row.kind-component') : null;
      if (!row) return;
      dragCid = (ui.nodes.get(row.dataset.key) || {}).id || null;
      dragRowEl = row;
      if (row.classList) row.classList.add('dragging');
      if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', dragCid || ''); } catch (er) {} }
    });
    on(tree, 'dragover', (e) => {
      const row = e.target && e.target.closest ? e.target.closest('.tree-row.kind-component') : null;
      if (!row || !dragCid) { clearDropMarks(); return; }
      if (e.preventDefault) e.preventDefault();
      if (e.dataTransfer) { try { e.dataTransfer.dropEffect = 'move'; } catch (er) {} }
      if (row === dropRowEl) {
        // 同一目标行内移动：按当前指针位置更新插入线（上/下）
        const r0 = row.getBoundingClientRect ? row.getBoundingClientRect() : null;
        const after0 = r0 ? (e.clientY > r0.top + r0.height / 2) : true;
        if (row.classList) { row.classList.toggle('drop-after', after0); row.classList.toggle('drop-before', !after0); }
        return;
      }
      clearDropMarks();
      dropRowEl = row;
      const r = row.getBoundingClientRect ? row.getBoundingClientRect() : null;
      const after = r ? (e.clientY > r.top + r.height / 2) : true;
      if (row.classList) row.classList.add(after ? 'drop-after' : 'drop-before');
    });
    on(tree, 'drop', (e) => {
      const row = e.target && e.target.closest ? e.target.closest('.tree-row.kind-component') : null;
      if (!row || !dragCid) { clearDragState(); return; }
      if (e.preventDefault) e.preventDefault();
      const target = ui.nodes.get(row.dataset.key);
      const ws = S.current(); if (!ws || !target) { clearDragState(); return; }
      const r = row.getBoundingClientRect ? row.getBoundingClientRect() : null;
      const after = r ? (e.clientY > r.top + r.height / 2) : true;
      const id0 = dragCid;
      clearDragState();
      if (App.model.reorderComponent(ws, id0, target.id, after)) commitRefresh('构件顺序已调整。');
    });
    on(tree, 'dragend', clearDragState);
    on(tree, 'dragleave', (e) => {
      const r = tree.getBoundingClientRect ? tree.getBoundingClientRect() : null;
      if (!r) return;
      if (e.clientX <= r.left || e.clientX >= r.right || e.clientY <= r.top || e.clientY >= r.bottom) clearDropMarks();
    });
    on($('outlineFilter'), 'input', (e) => { ui.filter = (e.target.value || '').trim(); renderOutline(); });
    ['showErrors', 'showWarnings', 'showInfo'].forEach((id) => on($(id), 'change', renderMessages));

    // 模型树右键菜单
    const tm = $('treeMenu');
    if (tm) tm.addEventListener('click', (e) => {
      const b = e.target && e.target.closest ? e.target.closest('[data-tmact]') : null;
      if (!b) return;
      tm.hidden = true;
      const kind = tm.dataset.kind, id = tm.dataset.id, act = b.dataset.tmact;
      const ws = S.current();
      if (act === 'group' && ws) { if (ui.multiComponents.size >= 2) groupSelected(ws); else openGroupPicker(id); }
      else if (act === 'ungroup' && ws) ungroupFor(ws, kind, id);
      else treeAction(act, kind, id);
    });
    if (typeof document !== 'undefined') on(document, 'mousedown', (e) => {
      if (tm && !tm.hidden && !(e.target && e.target.closest && e.target.closest('#treeMenu'))) tm.hidden = true;
    });

    // 添加构件浮层：点外部或按 Esc 关闭（浮层本身非模态）
    const pk = $('tplPicker');
    if (pk) {
      on($('pickerClose'), 'click', closePicker);
      if (typeof document !== 'undefined') {
        on(document, 'mousedown', (e) => {
          if (!pk || pk.hidden) return;
          const t = e.target;
          if (t && t.closest && (t.closest('#tplPicker') || t.closest('[data-tact="comp-add"]'))) return;
          closePicker();
        });
        on(document, 'keydown', (e) => { if (e.key === 'Escape' && pk && !pk.hidden) closePicker(); });
      }
    }

    // 添加工作区浮层：回车 / 点「添加」提交，点外部或 Esc 关闭
    const wkp = $('wsPicker');
    if (wkp) {
      on($('wsPickerClose'), 'click', closeWsPicker);
      on($('wsNameAdd'), 'click', submitWsPicker);
      const win = $('wsNameInput');
      on(win, 'keydown', (e) => {
        if (!e) return;
        if (e.key === 'Enter') { if (e.preventDefault) e.preventDefault(); submitWsPicker(); }
        else if (e.key === 'Escape') { if (e.preventDefault) e.preventDefault(); closeWsPicker(); }
      });
      if (typeof document !== 'undefined') {
        on(document, 'mousedown', (e) => {
          if (!wkp || wkp.hidden) return;
          const t = e.target;
          if (t && t.closest && (t.closest('#wsPicker') || t.closest('[data-tact="ws-add"]'))) return;
          closeWsPicker();
        });
        on(document, 'keydown', (e) => { if (e.key === 'Escape' && wkp && !wkp.hidden) closeWsPicker(); });
      }
    }

    // 组合为组件浮层：勾选成员后确认；点外部 / Esc 关闭
    const gp = $('groupPicker');
    if (gp) {
      on($('groupPickerClose'), 'click', closeGroupPicker);
      on($('groupPickerOk'), 'click', confirmGroupPicker);
      on($('groupPickerList'), 'change', (e) => {
        const t = e.target;
        if (t && t.dataset && t.dataset.groupPick !== undefined) syncGroupPickerHint();
      });
      if (typeof document !== 'undefined') {
        on(document, 'mousedown', (e) => {
          if (!gp.hidden && e.target && e.target.closest && !e.target.closest('#groupPicker') && !e.target.closest('#treeMenu')) closeGroupPicker();
        });
        on(document, 'keydown', (e) => { if (e.key === 'Escape' && !gp.hidden) closeGroupPicker(); });
      }
    }

    if (!ui.toastWrapped && S.toast) {
      const orig = S.toast;
      S.toast = function (msg, isError) {
        log(isError ? '错误' : '提示', msg, detailsTargetName());
        return orig.apply(this, arguments);
      };
      ui.toastWrapped = true;
    }
    setLeftTab('tree');
    setRightTab('result');
    closePicker();
    closeWsPicker();
    const ws = S.current();
    log('提示', '已载入工作区「' + (ws ? ws.name : '空') + '」。模型树管理模型，载荷与约束管理二力杆 / 外力 / 固定端。', '模型');
  }

  function refresh() {
    renderOutline();
    renderLoadsList();
    syncControls();
    renderOverlays();
  }

  App.workbench = {
    init: bind, refresh, log, execCmd, buildTree, niceRuler, ui,
    renderMessages, statusLabel, selectionInfo, detailsTargetName,
    setLeftTab, setRightTab, openPicker, closePicker, openWsPicker, closeWsPicker, submitWsPicker, placeWsPicker, treeAction, groupSelected, ungroupFor,
    groupByIds, openGroupPicker, closeGroupPicker, confirmGroupPicker,
    toggleLibrary: () => openPicker()
  };
})(typeof window !== 'undefined' ? window : globalThis);
