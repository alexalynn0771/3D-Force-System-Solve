/* app.js — 三维应用启动与顶层动作（工作区、单位、全局加速度、求解、导入导出）
 * 结构对齐二维方案；不含二维/三维模式切换——使用前即已选定期望方案。 */
(function (root) {
  'use strict';
  const App = (root.App = root.App || {});
  const M = App.model, P = App.persistence, S = App.state;
  const $ = (id) => typeof document !== 'undefined' && document.getElementById ? document.getElementById(id) : null;

  function defaultWorkspace() {
    const ws = M.makeWorkspace('工作区 1', 'kg_m_s_N'); // 默认国际标准单位
    const c = M.makeComponent(ws, 'n2', { x: 0, y: 0, z: 0 });
    c.name = '示例二力杆';
    c.hinges[0].dof = { x: false, y: false, z: false, rx: true, ry: true, rz: true };
    c.hinges[1].dof = { x: true, y: false, z: false, rx: true, ry: true, rz: true };
    const anchorA = M.jointById(ws, c.hinges[0].jointId);
    anchorA.fixedX = anchorA.fixedY = anchorA.fixedZ = true;
    M.makeLoad(ws, c.id, { jointId: c.hinges[1].jointId, fz: -10 });
    return ws;
  }

  /* 左栏加速度方向输入：按模式显示分量或夹角 */
  function syncDirVisibility() {
    const ws = S.current();
    const mode = (ws && ws.gravity && ws.gravity.dirMode) || 'components';
    const comp = $('dirComponents'), ang = $('dirAngles');
    if (comp) comp.hidden = mode !== 'components';
    if (ang) ang.hidden = mode !== 'angles';
  }

  /* ---------- 自定义构件（组合模板）操作 ---------- */

  /* 由给定构件集合生成模板定义（保存自定义构件 / 组件）：坐标以整体包围盒中心为原点；
   * 单构件模板 parts 长度为 1；多构件模板按子构件分别保存（名称、颜色、铰点、半径）。 */
  function captureComponentsTemplate(ws, list) {
    const comps = (list || []).filter((c) => c && c.hinges && c.hinges.length);
    if (!comps.length) return null;
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    const groups = comps.map((c) => c.hinges.map((h) => {
      const j = M.jointById(ws, h.jointId);
      const p = j ? [j.x, j.y, j.z || 0] : [0, 0, 0];
      minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
      minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
      minZ = Math.min(minZ, p[2]); maxZ = Math.max(maxZ, p[2]);
      return { p, radius: h.radius || 0.2 };
    }));
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, cz = (minZ + maxZ) / 2;
    const parts = groups.map((g, i) => ({
      name: comps[i].name,
      color: comps[i].color,
      hinges: g.map((o) => [+(o.p[0] - cx).toFixed(4), +(o.p[1] - cy).toFixed(4), +(o.p[2] - cz).toFixed(4)]),
      radii: g.map((o) => o.radius)
    }));
    const allH = parts.reduce((a, p) => a.concat(p.hinges), []);
    const allR = parts.reduce((a, p) => a.concat(p.radii), []);
    const desc = comps.length > 1
      ? ('自定义组件（' + comps.length + ' 个构件：' + comps.map((c) => c.name).join('、') + '）')
      : ('自定义构件（' + comps[0].name + '，' + comps[0].hinges.length + ' 个铰点）');
    return { parts, hinges: allH, radii: allR, desc };
  }

  /* 从当前工作区选中的构件（若未选中则用全部构件）生成一个模板定义。 */
  function captureTemplate(ws, all) {
    const sel = !all && S.selection.componentId ? [M.componentById(ws, S.selection.componentId)] : [];
    const list = sel.length && sel[0] ? sel : ws.components;
    return captureComponentsTemplate(ws, list);
  }

  /* 把指定构件（单个构件 / 组件成员 / 多选构件）保存为自定义模板，可供「构件 ＋」浮层直接添加 */
  function saveComponentsAsTemplate(ws, compIds, name) {
    if (!ws) return null;
    const comps = (compIds || []).map((id) => M.componentById(ws, id)).filter(Boolean);
    const cap = captureComponentsTemplate(ws, comps);
    if (!cap) { S.toast('所选内容没有可用铰点，无法保存为模板。', true); return null; }
    const base = String(name == null ? '' : name).trim() || ('自定义构件 ' + ((Object.keys(S.customTemplates || {}).length || 0) + 1));
    const used = new Set(Object.keys(S.customTemplates || {}).map((k) => S.customTemplates[k].name));
    let nm = base, n = 2;
    while (used.has(nm)) { nm = base + ' ' + n; n++; }
    const id = M.uid('tpl');
    S.customTemplates[id] = Object.assign({ id, name: nm, group: '自定义', custom: true }, cap);
    S.commit();
    if (App.ui) App.ui.refresh();
    S.toast('已保存为自定义模板「' + nm + '」，可在「构件 ＋」浮层中直接添加。');
    return S.customTemplates[id];
  }

  function saveTemplate(id, name) {
    const ws = S.current(); if (!ws) return;
    const cap = captureTemplate(ws);
    if (!cap) { S.toast('工作区还没有构件可供保存。', true); return; }
    const tpl = Object.assign({ id, name, group: '自定义', custom: true }, cap);
    S.customTemplates[id] = tpl;
    S.commit(); if (App.ui) App.ui.refresh(); S.toast('自定义构件「' + name + '」已保存。');
  }

  function handleTemplateAction(act, id) {
    const ws = S.current(); if (!ws) return;
    const custom = !!S.customTemplates[id];
    if (act === 'delete') {
      if (!custom) { S.toast('内置构件不可删除。', true); return; }
      const name = S.customTemplates[id].name;
      App.dialog.confirm('删除自定义构件', '删除「' + name + '」？', () => {
        delete S.customTemplates[id];
        S.commit(); if (App.ui) App.ui.refresh(); S.toast('已删除「' + name + '」。');
      }, { okText: '删除' });
    } else if (act === 'copy') {
      if (!custom) return;
      const baseT = S.customTemplates[id];
      const newId = M.uid('tpl');
      const src = M.clone(baseT);
      const used = new Set(Object.keys(S.customTemplates).map((k) => S.customTemplates[k].name));
      const rootName = String(baseT.name || '自定义构件') + ' 副本';
      let nm = rootName, n = 2;
      while (used.has(nm)) { nm = rootName + ' ' + n; n++; }
      src.id = newId; src.name = nm; src.custom = true; src.group = '自定义'; delete src.builtin;
      S.customTemplates[newId] = src;
      S.commit(); if (App.ui) App.ui.refresh(); S.toast('已复制模板为「' + nm + '」。');
    } else if (act === 'rename') {
      if (!custom) { S.toast('内置构件不可重命名。', true); return; }
      App.dialog.prompt('重命名构件', '输入新的名称：', S.customTemplates[id].name, (name) => {
        S.customTemplates[id].name = name;
        S.commit(); if (App.ui) App.ui.refresh(); S.toast('已重命名为「' + name + '」。');
      });
    } else if (act === 'edit') {
      if (!custom) { S.toast('内置构件不可编辑；请用「另存新构件」。', true); return; }
      saveTemplate(id, S.customTemplates[id].name); // 用当前工作区构件覆盖
    } else if (act === 'saveas') {
      App.dialog.prompt('另存新构件', '输入新构件名称：', (App.allTemplates()[id] ? App.allTemplates()[id].name : '新构件') + ' 副本', (name) => {
        const base = App.allTemplates()[id];
        const newId = M.uid('tpl');
        const src = base ? M.clone(base) : { parts: [], hinges: [] };
        src.id = newId; src.name = name; src.custom = true; src.group = '自定义'; delete src.builtin;
        // 若源是内置模板，转成自定义（保留几何）；若为自定义则整组复制
        S.customTemplates[newId] = src;
        S.commit(); if (App.ui) App.ui.refresh(); S.toast('已另存为「' + name + '」。');
      });
    }
  }

  /* ---------- 自定义构件模式（第 5 项） ----------
   * 点击库末尾「自定义」→ 新建并进入「构件建设」工作区；在其中用默认构件组合；
   * 再次点击「自定义」→ 把该工作区全部构件打包成一个自定义构件模板（排在自定义选项前），
   * 返回进入前的工作区。 */
  function uniqueName(base) {
    const used = new Set(S.workspaces.map((w) => w.name));
    if (!used.has(base)) return base;
    let n = 2;
    while (used.has(base + ' ' + n)) n++;
    return base + ' ' + n;
  }
  function nextCustomTemplateName() {
    const used = new Set(Object.keys(S.customTemplates || {}).map((k) => S.customTemplates[k].name));
    let n = 1;
    while (used.has('自定义构件 ' + n)) n++;
    return '自定义构件 ' + n;
  }
  function enterCustomMode() {
    const prev = S.current();
    const prevId = S.activeId;
    const ws = M.makeWorkspace(uniqueName('构件建设'), prev ? prev.unitSystemId : 'kg_m_s_N');
    ws.camera = App.vec3.defaultCamera([], 0, 0, 1000, 700, ws);
    S.workspaces.push(ws);
    S.activeId = ws.id;
    S.customMode = true;
    S.customBuildWsId = ws.id;
    S.customModePrevWsId = prevId;
    S.result = null; S.clearSelection();
    S.commit();
    if (App.ui) App.ui.refresh();
    if (App.canvas) App.canvas.fit();
    S.toast('已进入自定义构件模式：在「' + ws.name + '」工作区用默认构件组合，完成后在「构件 ＋」浮层中保存或放弃。');
  }
  function customBuildWs() {
    return S.customBuildWsId ? (S.workspaces.find((w) => w.id === S.customBuildWsId) || null) : null;
  }
  function finishCustomMode() {
    const ws = customBuildWs();
    if (!ws) { S.customMode = false; S.customBuildWsId = null; S.customModePrevWsId = null; return; }
    const cap = captureTemplate(ws, true);
    if (!cap) {
      // 无内容：自动放弃，不生成自定义构件，删除临时「构件建设」工作区
      exitCustomMode();
      S.toast('未放置任何构件，已自动放弃自定义（不生成自定义构件）。');
      return;
    }
    const id = M.uid('tpl');
    const name = nextCustomTemplateName();
    S.customTemplates[id] = Object.assign({ id, name, group: '自定义', custom: true }, cap);
    S.customMode = false;
    const prevId = S.customModePrevWsId;
    if (prevId && S.workspaces.some((w) => w.id === prevId)) S.activeId = prevId;
    S.customBuildWsId = null; S.customModePrevWsId = null;
    S.result = null; S.clearSelection();
    S.commit();
    if (App.ui) App.ui.refresh();
    if (App.canvas) App.canvas.fit();
    S.toast('自定义构件「' + name + '」已保存（' + ws.components.length + ' 个构件组合），可在「构件 ＋」浮层中选用。');
  }
  /* 退出自定义模式（放弃本次构建）：删除「构件建设」工作区并返回进入前的工作区 */
  function exitCustomMode() {
    const buildId = S.customBuildWsId;
    const prevId = S.customModePrevWsId;
    S.customMode = false;
    S.customBuildWsId = null; S.customModePrevWsId = null;
    if (buildId) {
      const k = S.workspaces.findIndex((w) => w.id === buildId);
      if (k >= 0) S.workspaces.splice(k, 1);
    }
    S.activeId = (prevId && S.workspaces.some((w) => w.id === prevId))
      ? prevId
      : (S.workspaces[0] ? S.workspaces[0].id : null);
    if (!S.activeId) { const nw = defaultWorkspace(); S.workspaces.push(nw); S.activeId = nw.id; }
    S.result = null; S.clearSelection();
    S.commit();
    if (App.ui) App.ui.refresh();
    if (App.canvas) App.canvas.fit();
    S.toast('已退出自定义构件模式。');
  }
  /* 确认退出后的动作：工作区有构件 → 打包生成自定义构件并退出；无构件 → 直接退出并删除工作区 */
  function confirmExitCustomMode() {
    const ws = customBuildWs();
    if (ws && ws.components.length) finishCustomMode();
    else exitCustomMode();
  }
  function requestExitCustomMode() {
    const ws = customBuildWs();
    const n = ws ? ws.components.length : 0;
    const msg = n > 0
      ? '「构件建设」工作区中已组合 ' + n + ' 个构件。\n是否退出自定义模式？退出时会将其生成一个自定义构件并返回之前的工作区。'
      : '是否退出自定义模式？\n退出将删除「构件建设」工作区并返回之前的工作区。';
    App.dialog.confirm('退出自定义模式', msg, () => confirmExitCustomMode(), { okText: '退出' });
  }
  function toggleCustomMode() {
    if (S.customMode) requestExitCustomMode(); else enterCustomMode();
  }
  /* 放弃自定义：有构件时先确认，空工作区直接删除且不保存任何模板 */
  function abandonCustomMode() {
    const ws = customBuildWs();
    const n = ws ? (ws.components || []).length : 0;
    if (!n) { exitCustomMode(); S.toast('未放置任何构件，已自动放弃自定义（不生成自定义构件）。'); return; }
    App.dialog.confirm('放弃自定义构件', '将删除「构件建设」工作区中的 ' + n + ' 个构件，不生成自定义构件。\n是否放弃？', () => exitCustomMode(), { okText: '放弃' });
  }
  /* 清理遗留在工作区列表中的空「构件建设」工作区（无内容的自定义工作区不保留） */
  function cleanupStaleCustomWorkspaces() {
    if (S.customMode) return;
    const before = S.workspaces.length;
    S.workspaces = S.workspaces.filter((w) => !(String(w.name || '').indexOf('构件建设') === 0 && (!w.components || !w.components.length)));
    if (S.workspaces.length !== before && !S.workspaces.some((w) => w.id === S.activeId)) {
      S.activeId = S.workspaces[0] ? S.workspaces[0].id : null;
    }
  }

  function bindTemplateContext() {
    const list = $('templateList'); if (!list) return;
    list.addEventListener('contextmenu', (e) => {
      const card = e.target && e.target.closest ? e.target.closest('[data-tpl]') : null;
      if (!card || card.dataset.tpl === '__custom__') return;
      if (e.preventDefault) e.preventDefault();
      const menu = $('tplMenu'); if (!menu) return;
      menu.dataset.tpl = card.dataset.tpl;
      const title = $('tplMenuTitle');
      if (title) title.textContent = App.allTemplates()[card.dataset.tpl] ? App.allTemplates()[card.dataset.tpl].name : '构件';
      const custom = card.dataset.custom === '1';
      // 内置构件：编辑/重命名/删除禁用，仅保留另存新构件；自定义构件全部可用
      menu.querySelectorAll('[data-tctx]').forEach((b) => {
        const a = b.dataset.tctx;
        b.disabled = !custom && a !== 'saveas';
      });
      menu.hidden = false;
      if (e.clientX != null) { menu.style.left = e.clientX + 'px'; menu.style.top = e.clientY + 'px'; }
    });
  }

  /* ---------- 工作区管理（顶栏：名称就地编辑 + 下拉列表切换 / 每项垃圾桶删除） ---------- */
  function renameWorkspace(name) {
    const ws = S.current(); if (!ws) return false;
    const nm = String(name == null ? '' : name).trim();
    if (!nm || nm === ws.name) return false;
    ws.name = nm; S.commit(); if (App.ui) App.ui.refresh();
    S.toast('工作区已重命名为「' + nm + '」。');
    return true;
  }
  function switchWorkspace(id) {
    if (!id || id === S.activeId || !S.workspaces.some((w) => w.id === id)) return false;
    // 自定义模式中切到别的工作区：有内容则先保存为自定义构件，空工作区直接删除（不建立不保存）
    if (S.customMode) {
      const bw = S.workspaces.find((w) => w.id === S.customBuildWsId);
      if (bw && bw.components && bw.components.length) finishCustomMode();
      else exitCustomMode();
      if (!S.workspaces.some((w) => w.id === id)) return false;
    }
    S.activeId = id; S.result = null; S.clearSelection();
    S.tab = 'component';
    {
      const wsn = S.current();
      if (wsn && wsn.components && wsn.components[0]) S.selection.componentId = wsn.components[0].id;
    }
    S.commit(); if (App.ui) App.ui.refresh(); if (App.canvas) App.canvas.fit();
    return true;
  }
  /* 工作区重名自动编号：base、base 2、base 3… */
  function uniqueWorkspaceName(base) {
    const root = String(base == null ? '' : base).trim() || '工作区';
    const used = new Set(S.workspaces.map((w) => w.name));
    if (!used.has(root)) return root;
    let n = 2;
    while (used.has(root + ' ' + n)) n++;
    return root + ' ' + n;
  }
  /* 按名称直接创建并切换到新工作区（浮层输入 / 弹窗确认共用） */
  function createWorkspaceNamed(rawName) {
    const cur = S.current();
    const raw = String(rawName == null ? '' : rawName).trim();
    const nm = uniqueWorkspaceName(raw || ('工作区 ' + (S.workspaces.length + 1)));
    const ws = M.makeWorkspace(nm, cur ? cur.unitSystemId : 't_m_kN');
    ws.camera = App.vec3.defaultCamera([], 0, 0, 1000, 700, ws);
    S.workspaces.push(ws); S.activeId = ws.id; S.result = null; S.clearSelection();
    S.commit(); if (App.ui) App.ui.refresh(); if (App.canvas) App.canvas.fit();
    if (App.diag) App.diag.action('新建工作区「' + nm + '」', '工作区');
    S.toast('已建立工作区「' + nm + '」。');
    return ws;
  }
  /* 添加工作区：传入名称字符串时直接创建（模型树「工作区 ＋」浮层调用）；无参时沿用命名弹窗 */
  function addWorkspace(nameOrVoid) {
    if (typeof nameOrVoid === 'string') { createWorkspaceNamed(nameOrVoid); return true; }
    App.dialog.prompt('新建工作区', '输入新工作区的名称：', uniqueWorkspaceName('工作区 ' + (S.workspaces.length + 1)), (name) => {
      createWorkspaceNamed(name);
    }, { okText: '创建' });
    return true;
  }
  /* 复制工作区：深拷贝该工作区及其全部内容（构件/铰点/二力杆/外力/组合体/全局原点/单位/重力/相机），
   * 重新生成全部对象 id 并修正内部引用，副本命名为「原名 副本」（重名自动编号），插入源工作区之后并激活。 */
  function duplicateWorkspace(id) {
    const src = S.workspaces.find((w) => w.id === id);
    if (!src) return null;
    const ws = M.clone(src);
    ws.id = M.uid('ws');
    const baseName = String(src.name || '工作区').replace(/\s*副本(?:\s+\d+)?$/, '').trim() || '工作区';
    ws.name = uniqueName(baseName + ' 副本');
    const jMap = {}, cMap = {};
    const remap = (map, oldId) => (oldId && map[oldId]) || oldId;
    (ws.joints || []).forEach((j) => { const nid = M.uid('j'); jMap[j.id] = nid; j.id = nid; });
    (ws.components || []).forEach((c) => {
      const nid = M.uid('c'); cMap[c.id] = nid; c.id = nid;
      (c.hinges || []).forEach((h) => {
        if (h.id) h.id = M.uid('h');
        h.jointId = remap(jMap, h.jointId);
      });
      (c.extraMasses || []).forEach((m) => { m.jointId = remap(jMap, m.jointId); });
    });
    (ws.cylinders || []).forEach((cy) => {
      cy.id = M.uid('cy');
      cy.jointA = remap(jMap, cy.jointA);
      cy.jointB = remap(jMap, cy.jointB);
    });
    (ws.loads || []).forEach((ld) => {
      ld.id = M.uid('ld');
      ld.componentId = remap(cMap, ld.componentId);
      ld.jointId = remap(jMap, ld.jointId);
      if (Array.isArray(ld.edge)) ld.edge = ld.edge.map((x) => remap(jMap, x));
    });
    (ws.componentGroups || []).forEach((g) => {
      if (g.id) g.id = M.uid('g');
      if (Array.isArray(g.componentIds)) g.componentIds = g.componentIds.map((x) => remap(cMap, x));
    });
    if (ws.globalOrigin && ws.globalOrigin.jointId) ws.globalOrigin.jointId = remap(jMap, ws.globalOrigin.jointId);
    const at = S.workspaces.indexOf(src);
    S.workspaces.splice(at + 1, 0, ws);
    S.activeId = ws.id;
    S.result = null; S.clearSelection();
    S.commit();
    if (App.ui) App.ui.refresh();
    if (App.canvas) App.canvas.fit();
    S.toast('已复制工作区「' + src.name + '」为「' + ws.name + '」，可直接修改。');
    return ws;
  }
  function deleteWorkspace(id) {
    const ws = S.workspaces.find((w) => w.id === id); if (!ws) return false;
    App.dialog.confirm('删除工作区', '确定删除工作区「' + ws.name + '」？\n此操作不可撤销。', () => {
      const name = ws.name;
      S.workspaces = S.workspaces.filter((w) => w.id !== id);
      if (!S.workspaces.length) S.workspaces.push(M.makeWorkspace('工作区 1'));
      if (!S.workspaces.some((w) => w.id === S.activeId)) S.activeId = S.workspaces[0].id;
      S.result = null; S.clearSelection();
      S.commit(); if (App.ui) App.ui.refresh(); if (App.canvas) App.canvas.fit();
      S.toast('工作区「' + name + '」已删除。');
    }, { okText: '删除' });
    return true;
  }

  /* ---------- 白天 / 夜间模式（主题存 settings.theme，持久化） ---------- */
  function applyTheme(theme) {
    const dark = theme === 'dark';
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    }
    const btn = $('btnTheme');
    if (btn) {
      btn.setAttribute('aria-pressed', dark ? 'true' : 'false');
      btn.setAttribute('title', dark ? '切换到白天模式' : '切换到夜间模式');
    }
    if (App.canvas && App.canvas.render) App.canvas.render();
  }
  function toggleTheme() {
    const next = S.settings.theme === 'dark' ? 'light' : 'dark';
    S.settings.theme = next;
    const finalize = () => {
      applyTheme(next);
      S.persist();
      S.toast(next === 'dark' ? '已切换到夜间模式。' : '已切换到白天模式。');
    };
    // 从右上角圆形扩散覆盖全界面的过渡动画（View Transitions，0.35s）；不支持时直接切换
    const doc = typeof document !== 'undefined' ? document : null;
    const reduce = !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (doc && typeof doc.startViewTransition === 'function' && !reduce) {
      let started = false;
      try {
        const vt = doc.startViewTransition(finalize);
        started = true;
        if (vt && vt.ready && vt.ready.then) {
          vt.ready.then(() => {
            const de = doc.documentElement;
            if (!de || !de.animate) return;
            const w = root.innerWidth || (de && de.clientWidth) || 0;
            const h = root.innerHeight || (de && de.clientHeight) || 0;
            const r = Math.ceil(Math.sqrt(w * w + h * h));
            de.animate(
              { clipPath: ['circle(0px at ' + w + 'px 0px)', 'circle(' + r + 'px at ' + w + 'px 0px)'] },
              { duration: 350, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'both', pseudoElement: '::view-transition-new(root)' }
            );
          }).catch(() => {});
        }
        if (vt && vt.finished && vt.finished.catch) vt.finished.catch(() => {});
      } catch (e) { started = false; }
      if (started) return next;
      finalize();
      return next;
    }
    finalize();
    return next;
  }

  /* 静力求解：结果展示在右栏「求解结果」标签 */
  function solve() {
    const ws = S.current(); if (!ws) return;
    const r = App.solver.analyze(ws);
    S.result = r;
    if (App.workbench) App.workbench.setRightTab('result');
    else S.setTab('result');
    if (App.canvas) App.canvas.render();
    const names = { determinate: '静定求解完成', indeterminate: '非静定刚度法求解完成',
      mechanism: '判别为机构：无静力平衡解', singular: '矩阵奇异/秩亏：已给出最小范数解',
      near_singular: '接近奇异：已给出数值解，请复核', underdetermined: '约束不足：已给出最小范数解（不唯一）',
      indeterminate_missing: '非静定：请先补填弹性参数', empty: '工作区为空' };
    const bad = /mechanism|singular|missing|near_singular|underdetermined/.test(r.status);
    S.toast((names[r.status] || r.status) + '（' + r.warnings.length + ' 条提示）', bad);
    if (App.workbench && App.workbench.log) {
      (r.warnings || []).forEach((w) => App.workbench.log('警告', w, '求解'));
    }
  }

  function boot() {
    if (App.diag && App.diag.init) App.diag.init();
    if (App.stateLoad) App.stateLoad();
    S.settings = S.settings || {};
    cleanupStaleCustomWorkspaces();
    if (!S.workspaces.length) S.workspaces.push(defaultWorkspace());
    S.activeId = S.workspaces.some((w) => w.id === S.activeId) ? S.activeId : (S.workspaces[0] && S.workspaces[0].id);
    S.reset();
    if (App.dialog.init) App.dialog.init();
    if (App.canvas.init) App.canvas.init();
    if (App.ui.init) App.ui.init();
    if (App.workbench && App.workbench.init) App.workbench.init();
    if (App.constraintPanel && App.constraintPanel.init) App.constraintPanel.init();
    if (App.optimizerPanel && App.optimizerPanel.init) App.optimizerPanel.init();
    {
      const w0 = S.current();
      if (w0 && !S.selection.componentId && w0.components && w0.components[0]) S.selection.componentId = w0.components[0].id;
    }
    bind();
    if (App.feedback && App.feedback.init) App.feedback.init();
    applyLeftWidth(S.settings.leftWidth);
    applyPropWidth(S.settings.propWidth);
    applyRightWidth(S.settings.rightWidth);
    if (App.ui.refresh) App.ui.refresh();
    if (App.canvas.fit) App.canvas.fit();
    applyTheme(S.settings.theme);
  }

  const RIGHT_MIN = 290, RIGHT_MAX = 860, RIGHT_DEFAULT = 360;
  function applyRightWidth(w) {
    const width = Math.max(RIGHT_MIN, Math.min(RIGHT_MAX, Number(w) || RIGHT_DEFAULT));
    S.settings.rightWidth = width;
    const de = typeof document !== 'undefined' && document.documentElement;
    if (de && de.style && de.style.setProperty) de.style.setProperty('--right-w', width + 'px');
    return width;
  }
  const PROP_MIN = 200, PROP_MAX = 480, PROP_DEFAULT = 264;
  function applyPropWidth(w) {
    const width = Math.max(PROP_MIN, Math.min(PROP_MAX, Number(w) || PROP_DEFAULT));
    S.settings.propWidth = width;
    const de = typeof document !== 'undefined' && document.documentElement;
    if (de && de.style && de.style.setProperty) de.style.setProperty('--prop-w', width + 'px');
    return width;
  }
  const LEFT_MIN = 180, LEFT_MAX = 420, LEFT_DEFAULT = 240;
  function applyLeftWidth(w) {
    const width = Math.max(LEFT_MIN, Math.min(LEFT_MAX, Number(w) || LEFT_DEFAULT));
    S.settings.leftWidth = width;
    const de = typeof document !== 'undefined' && document.documentElement;
    if (de && de.style && de.style.setProperty) de.style.setProperty('--left-w', width + 'px');
    return width;
  }

  function templateById(id) { const all = App.allTemplates(); return (id && all && all[id]) || M.TEMPLATES[id] || null; }
  function addTemplateAt(ws, tplOrId, worldCenter, targetPx) {
    const tpl = (tplOrId && typeof tplOrId === 'object') ? tplOrId : templateById(tplOrId);
    if (!tpl) return null;
    const pl = M.templatePlacement(ws, tpl, worldCenter || (ws.camera && ws.camera.target) || { x: 0, y: 0, z: 0 }, targetPx || 180);
    const made = M.makeComponent(ws, tpl.id || pl.templateId, pl.offset, pl.scale);
    const c = Array.isArray(made) ? made.main : made; // 组合模板返回多构件数组
    S.tab = 'component';
    S.selection = { componentId: c.id, jointId: null, cylinderId: null, loadId: null };
    S.result = null; S.commit();
    S.toast((Array.isArray(made) && made.length > 1) ? ('已添加组合「' + tpl.name + '」（' + made.length + ' 个构件）。') : ('已添加「' + c.name + '」。'));
    return c;
  }
  /* 按铰点数添加构件（2–64）：在画布中心放置，加完关闭浮层 */
  function addHingeByCount(n) {
    const k = Math.floor(Number(n));
    if (!isFinite(k) || k < 2 || k > 64) { S.toast('铰点数需为 2–64 的整数。', true); return null; }
    const tpl = M.hingeTemplate ? M.hingeTemplate(k) : null;
    if (!tpl) { S.toast('铰点数需为 2–64 的整数。', true); return null; }
    const ws = S.current(); if (!ws) return null;
    const el = $('canvas'), w = (el && el.clientWidth) || 800, h = (el && el.clientHeight) || 600;
    const center = App.canvas.screenToWorld(ws, w / 2, h / 2, w, h) || (ws.camera && ws.camera.target) || { x: 0, y: 0, z: 0 };
    const made = addTemplateAt(ws, tpl, center, 180);
    const pk = $('tplPicker'); if (pk) pk.hidden = true;
    return made;
  }
  function canvasClientToWorld(ws, e) {
    const el = $('canvas');
    const r = (el && el.getBoundingClientRect) ? el.getBoundingClientRect() : { left: 0, top: 0 };
    return App.canvas.screenToWorld(ws, (e.clientX || 0) - r.left, (e.clientY || 0) - r.top, r.width || 1000, r.height || 700);
  }

  function deleteHinge(ws, jid) {
    const j = M.jointById(ws, jid); if (!j) return;
    const compCount = new Set(M.membersOfJoint(ws, jid).map((m) => m.componentId)).size;
    const cylCount = (ws.cylinders || []).filter((cy) => cy.jointA === jid || cy.jointB === jid).length;
    const parts = [];
    if (compCount) parts.push('从 ' + compCount + ' 个构件中移除该铰点');
    if (cylCount) parts.push('连带移除连接它的 ' + cylCount + ' 根二力杆');
    parts.push('可用撤销恢复');
    App.dialog.confirm('删除铰点', '确定删除该铰点？\n· ' + parts.join('\n· '), () => {
      const info = M.removeHinge(ws, jid);
      if (!info.ok) { S.toast(info.reason, true); return; }
      S.clearSelection(); S.result = null; S.commit(); S.toast('铰点已删除。');
    }, { okText: '删除' });
  }

  /* 画布工具切换：tool 已激活则退出回 'select'（默认选择/拖动），否则激活该工具 */
  function toggleTool(tool) {
    const next = (S.tool === tool && tool !== 'select') ? 'select' : tool;
    S.setTool(next);
    if (App.canvas && App.canvas.updateBar) App.canvas.updateBar();
    return next;
  }

  /* 图形截图：截取当前图形界面为 JPEG。mode='copy' 直接写入剪贴板；mode='save' 直接保存为 JPEG 文件。
   * 拆成「截图复制」「截图保存」两个按键，不再弹选择框。 */
  function takeScreenshot(mode) {
    const action = mode === 'save' ? 'save' : 'copy';
    const ws = S.current();
    if (!ws) { S.toast('尚无工作区，无法截图。', true); return; }
    if (!App.canvas || typeof App.canvas.captureImage !== 'function') { S.toast('当前环境不支持截图。', true); return; }
    App.canvas.captureImage({ quality: 0.92 }).then((shot) => {
      if (action === 'copy') {
        App.canvas.copyImage(shot).then(() => S.toast('截图已复制到剪贴板（JPEG）。'))
          .catch((err) => S.toast('复制失败：' + ((err && err.message) || err) + '。可点击「截图保存」保存为 JPEG。', true));
      } else {
        const ok = App.canvas.saveImage(shot);
        if (ok) S.toast('截图已保存为 JPEG（' + shot.filename + '）。');
        else S.toast('保存失败：当前环境不支持下载。', true);
      }
    }).catch((err) => S.toast('截图失败：' + ((err && err.message) || err), true));
  }

  function bind() {
    // 右键菜单
    const ctxMenu = $('ctxMenu');
    if (ctxMenu) {
      ctxMenu.addEventListener('click', (e) => {
        const act = e.target && e.target.dataset ? e.target.dataset.ctx : null;
        if (!act) return;
        const jid = ctxMenu.dataset.joint;
        ctxMenu.hidden = true;
        const ws = S.current();
        if (!ws || !jid || !M.jointById(ws, jid)) return;
        if (act === 'origin') {
          M.setGlobalOrigin(ws, jid); S.originUnlocked = {};
          S.result = null; S.commit(); if (App.ui) App.ui.refresh();
          S.toast('已将该铰点设为全局原点（坐标归零并锁定，其余铰点同步换算）。');
        } else if (act === 'split') {
          const info = M.splitJoint(ws, jid);
          if (!info.ok) { S.toast(info.reason, true); return; }
          S.result = null;
          S.commit();
          if (App.canvas) App.canvas.render();
          S.toast('已解除铰接：拆分为 ' + info.count + ' 个独立铰点，可分别拖动。');
        } else if (act === 'delete') deleteHinge(ws, jid);
      });
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('mousedown', (e) => {
        const m = $('ctxMenu');
        if (!m || m.hidden) return;
        const t = e.target;
        if (t && t.closest && t.closest('#ctxMenu')) return;
        m.hidden = true;
      });
    }

    // 右侧栏拖动
    const splitter = $('rightSplitter');
    if (splitter) {
      let dragInfo = null;
      splitter.addEventListener('mousedown', (e) => {
        dragInfo = { startX: e.clientX, startW: S.settings.rightWidth || RIGHT_DEFAULT };
        if (e.preventDefault) e.preventDefault();
        if (splitter.classList) splitter.classList.add('dragging');
      });
      document.addEventListener('mousemove', (e) => { if (dragInfo) applyRightWidth(dragInfo.startW - (e.clientX - dragInfo.startX)); });
      document.addEventListener('mouseup', () => {
        if (!dragInfo) return;
        dragInfo = null;
        if (splitter.classList) splitter.classList.remove('dragging');
        S.persist(); if (App.canvas) App.canvas.render(); if (App.ui) App.ui.refreshPanels();
      });
    }
    // 模型树栏拖动（最左竖分界线）
    const outSplit = $('outlineSplitter');
    if (outSplit) {
      let dragL = null;
      outSplit.addEventListener('mousedown', (e) => {
        dragL = { startX: e.clientX, startW: S.settings.leftWidth || LEFT_DEFAULT };
        if (e.preventDefault) e.preventDefault();
        if (outSplit.classList) outSplit.classList.add('dragging');
      });
      document.addEventListener('mousemove', (e) => { if (dragL) applyLeftWidth(dragL.startW + (e.clientX - dragL.startX)); });
      document.addEventListener('mouseup', () => {
        if (!dragL) return;
        dragL = null;
        if (outSplit.classList) outSplit.classList.remove('dragging');
        S.persist(); if (App.canvas) App.canvas.render();
      });
    }
    // 属性栏拖动（位于模型树栏与图形窗口之间）
    const propSplit = $('propSplitter');
    if (propSplit) {
      let dragP = null;
      propSplit.addEventListener('mousedown', (e) => {
        dragP = { startX: e.clientX, startW: S.settings.propWidth || PROP_DEFAULT };
        if (e.preventDefault) e.preventDefault();
        if (propSplit.classList) propSplit.classList.add('dragging');
      });
      document.addEventListener('mousemove', (e) => { if (dragP) applyPropWidth(dragP.startW + (e.clientX - dragP.startX)); });
      document.addEventListener('mouseup', () => {
        if (!dragP) return;
        dragP = null;
        if (propSplit.classList) propSplit.classList.remove('dragging');
        S.persist(); if (App.canvas) App.canvas.render();
      });
    }

    // 分项单位（长度/质量/力 各自独立）+ 小数位
    const onUnitChange = () => {
      const ws = S.current(); if (!ws) return;
      const spec = {
        length: ($('unitLength') || {}).value || 'm',
        mass: ($('unitMass') || {}).value || 'kg',
        force: ($('unitForce') || {}).value || 'N'
      };
      ws.unitSystemId = App.units.key(spec);
      S.result = null; S.commit();
      if (App.ui) App.ui.refresh();
      S.toast('已切换单位：' + App.units.get(ws.unitSystemId).label + '；已有数值按新单位解释，请核对输入。');
    };
    ['unitLength', 'unitMass', 'unitForce'].forEach((id) => {
      const el = $(id); if (el && el.addEventListener) el.addEventListener('change', onUnitChange);
    });
    const themeBtn = $('btnTheme');
    if (themeBtn) themeBtn.addEventListener('click', () => toggleTheme());
    const decSel = $('decimalSelect');
    if (decSel && decSel.addEventListener) decSel.addEventListener('change', () => {
      const d = Math.max(0, Math.min(5, parseInt(decSel.value, 10) || 0));
      S.settings.decimals = d;
      S.persist();
      if (App.ui) App.ui.refresh();
      if (App.canvas) App.canvas.render();
      S.toast('数值显示保留 ' + d + ' 位小数。');
    });
    $('gravityInput').addEventListener('change', (e) => {
      const ws = S.current(); if (!ws) return;
      ws.gravity.gMeters = Number(e.target.value);
      S.result = null; S.commit();
    });
    const accelCb = $('accelEnable');
    if (accelCb) accelCb.addEventListener('change', (e) => {
      const ws = S.current(); if (!ws) return;
      ws.gravity.enabled = !!e.target.checked;
      S.result = null; S.commit();
      S.toast(ws.gravity.enabled ? '已启用全局加速度载荷。' : '已停用全局加速度载荷。');
    });
    // 方向模式切换（问题7）：按 X/Y/Z 分量，或按与三轴夹角
    if (typeof document !== 'undefined' && document.querySelectorAll) {
      document.querySelectorAll('[name="dirMode"]').forEach((r) => r.addEventListener('change', (e) => {
        const ws = S.current(); if (!ws || !e.target.checked) return;
        ws.gravity.dirMode = e.target.value;
        syncDirVisibility();
        if (App.ui && App.ui.refresh) { S.result = null; S.commit(); }
      }));
    }
    const bindDirInput = (id, fn) => { const el = $(id); if (el) el.addEventListener('change', () => { const ws = S.current(); if (!ws) return; fn(ws); S.result = null; S.commit(); }); };
    bindDirInput('gdirX', (ws) => { ws.gravity.dir.x = Number($('gdirX').value); });
    bindDirInput('gdirY', (ws) => { ws.gravity.dir.y = Number($('gdirY').value); });
    bindDirInput('gdirZ', (ws) => { ws.gravity.dir.z = Number($('gdirZ').value); });
    const bindAng = (id, ax) => bindDirInput(id, (ws) => {
      ws.gravity.angles = ws.gravity.angles || {};
      ws.gravity.angles[ax] = Number($(id).value);
      // 夹角（度）→ 方向余弦；求解器会归一化
      const rad = (d) => d * Math.PI / 180;
      ws.gravity.dir = {
        x: Math.cos(rad(ws.gravity.angles.x == null ? 90 : ws.gravity.angles.x)),
        y: Math.cos(rad(ws.gravity.angles.y == null ? 90 : ws.gravity.angles.y)),
        z: Math.cos(rad(ws.gravity.angles.z == null ? 180 : ws.gravity.angles.z))
      };
    });
    bindAng('gangX', 'x'); bindAng('gangY', 'y'); bindAng('gangZ', 'z');
    syncDirVisibility();
    $('btnUndo').addEventListener('click', () => {
      const snap = S.history.undo(); if (!snap) return;
      S.restore(snap); if (App.ui) App.ui.refresh(); if (App.canvas) App.canvas.fit();
    });
    $('btnRedo').addEventListener('click', () => {
      const snap = S.history.redo(); if (!snap) return;
      S.restore(snap); if (App.ui) App.ui.refresh(); if (App.canvas) App.canvas.fit();
    });
    if ($('btnSolve')) $('btnSolve').addEventListener('click', solve);
    $('btnExport').addEventListener('click', () => {
      P.exportProject({ version: 2, dimension: 3, exportedAt: new Date().toISOString(), workspaces: S.workspaces, customTemplates: S.customTemplates, settings: S.settings });
      S.toast('工程文件已导出（含全部三维工作区）。');
    });
    $('btnImport').addEventListener('click', () => $('fileInput').click());
    $('fileInput').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const data = P.parseProject(reader.result);
          data.workspaces.forEach((w) => {
            w.dimension = 3;
            (w.joints || []).forEach((j) => { j.z = j.z || 0; });
            (w.components || []).forEach((c) => (c.hinges || []).forEach((h) => {
              h.dof = h.dof || M.defaultDof();
              if (h.dof.rx === undefined) h.dof.rx = true;
              if (h.dof.ry === undefined) h.dof.ry = true;
              if (h.dof.z === undefined) h.dof.z = true;
            }));
          });
          S.workspaces = data.workspaces;
          S.customTemplates = Object.assign(S.customTemplates, data.customTemplates || {});
          S.activeId = S.workspaces[0].id; S.result = null; S.clearSelection();
          S.commit(); if (App.ui) App.ui.refresh(); if (App.canvas) App.canvas.fit();
          S.toast('工程导入成功（已按三维结构迁移），共 ' + S.workspaces.length + ' 个工作区。');
        } catch (err) { S.toast('导入失败：' + err.message, true); }
      };
      reader.readAsText(f); e.target.value = '';
    });

    // 添加构件浮层：铰点数按钮 / 手动输入 / 自定义构件 / 自定义模式（浮层非模态，紧贴「构件 ＋」）
    const popClose = () => { const pk = $('tplPicker'); if (pk) pk.hidden = true; };
    const hingeInput = $('tplHingeInput');
    const commitHingeInput = () => {
      const raw = hingeInput ? String(hingeInput.value == null ? '' : hingeInput.value).trim() : '';
      if (!raw) { S.toast('请输入铰点数，或直接点击上方数字。', true); if (hingeInput && hingeInput.focus) hingeInput.focus(); return; }
      if (addHingeByCount(raw) && hingeInput) hingeInput.value = '';
    };
    const hingeAdd = $('tplHingeAdd');
    if (hingeAdd) hingeAdd.addEventListener('click', commitHingeInput);
    if (hingeInput) hingeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { if (e.preventDefault) e.preventDefault(); commitHingeInput(); } });

    const tlist = $('templateList');
    if (tlist) {
      tlist.addEventListener('click', (e) => {
        const actBtn = e.target && e.target.closest ? e.target.closest('[data-tpl-act]') : null;
        if (actBtn) {
          if (e.preventDefault) e.preventDefault();
          if (e.stopPropagation) e.stopPropagation();
          handleTemplateAction(actBtn.dataset.tplAct, actBtn.dataset.id);
          return;
        }
        const card = e.target && e.target.closest ? e.target.closest('[data-tpl]') : null;
        if (!card) return;
        if (e.target && e.target.tagName === 'INPUT') return; // 点击自定义构件名称框：编辑名称，不添加
        const tid = card.dataset.tpl;
        const ws = S.current(); if (!ws) return;
        if (S.customMode && S.customTemplates[tid]) { S.toast('自定义模式下请用默认构件组合。', true); return; }
        const el = $('canvas'), w = (el && el.clientWidth) || 800, h = (el && el.clientHeight) || 600;
        const center = App.canvas.screenToWorld(ws, w / 2, h / 2, w, h) || (ws.camera && ws.camera.target) || { x: 0, y: 0, z: 0 };
        addTemplateAt(ws, tid, center, 180);
        popClose();
      });
      tlist.addEventListener('dragstart', (e) => {
        const card = e.target && e.target.closest ? e.target.closest('[data-tpl]') : null;
        if (!card) { if (e.preventDefault) e.preventDefault(); return; }
        S.draggingTemplate = card.dataset.tpl;
        if (e.dataTransfer) try { e.dataTransfer.setData('text/plain', card.dataset.tpl); e.dataTransfer.effectAllowed = 'copy'; } catch (err) {}
      });
      tlist.addEventListener('dragend', () => { S.draggingTemplate = null; S.dragGhost = null; if (App.canvas) App.canvas.render(); });
    }
    // 自定义模式：完成并保存 / 放弃（空工作区自动删除且不生成模板）
    const customBtn = $('tplCustomBtn');
    if (customBtn) customBtn.addEventListener('click', () => { popClose(); if (S.customMode) finishCustomMode(); else enterCustomMode(); });
    const abortBtn = $('tplCustomAbort');
    if (abortBtn) abortBtn.addEventListener('click', () => { popClose(); abandonCustomMode(); });

    // 模板右键菜单（问题5）：编辑 / 重命名 / 另存新构件 / 删除
    const tplMenu = $('tplMenu');
    if (tplMenu) {
      tplMenu.addEventListener('click', (e) => {
        const act = e.target && e.target.dataset ? e.target.dataset.tctx : null;
        if (!act) return;
        const id = tplMenu.dataset.tpl;
        tplMenu.hidden = true;
        handleTemplateAction(act, id);
      });
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('mousedown', (e) => {
        const m = $('tplMenu');
        if (!m || m.hidden) return;
        if (e.target && e.target.closest && e.target.closest('#tplMenu')) return;
        m.hidden = true;
      });
    }

    bindTemplateContext();
    // 画布工具切换由 workbench 统一事件委托处理；此处仅绑定独立按钮
    const bindBtn = (id, fn) => { const el = $(id); if (el && el.addEventListener) el.addEventListener('click', fn); };
    bindBtn('btnZoomIn', () => App.canvas.zoom(1.15));
    bindBtn('btnZoomOut', () => App.canvas.zoom(1 / 1.15));
    // 视图与截图按钮由 workbench 统一委托处理（data-act）

    document.addEventListener('keydown', (e) => {
      if (App.dialog.isOpen && App.dialog.isOpen()) return;
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      const tag = ((e.target && e.target.tagName) || '').toLowerCase();
      if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
      const ws = S.current(); if (!ws) return;
      const jid = S.selection.jointId;
      const j = jid ? M.jointById(ws, jid) : null;
      if (j && M.membersOfJoint(ws, jid).length === 0) {
        e.preventDefault();
        App.dialog.confirm('删除固定锚点', '删除选中的固定锚点？\n连接到它的二力杆会一并移除。',
          () => { if (App.ui) App.ui.removeAnchor(ws, jid); }, { okText: '删除' });
        return;
      }
      if (S.selection.cylinderId) { e.preventDefault(); if (App.ui) App.ui.removeCylinder(ws, S.selection.cylinderId); return; }
      if (S.selection.componentId) { e.preventDefault(); if (App.ui) App.ui.removeComponent(ws, S.selection.componentId); }
    });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }
  App.app = { boot, solve, defaultWorkspace, toggleCustomMode, enterCustomMode, finishCustomMode,
    exitCustomMode, confirmExitCustomMode, requestExitCustomMode, abandonCustomMode, cleanupStaleCustomWorkspaces, toggleTool,
    addHingeByCount, addTemplateAt, captureComponentsTemplate, saveComponentsAsTemplate, handleTemplateAction,
    renameWorkspace, switchWorkspace, deleteWorkspace, duplicateWorkspace, addWorkspace, createWorkspaceNamed, uniqueWorkspaceName, applyTheme, toggleTheme, applyRightWidth, applyPropWidth, applyLeftWidth, takeScreenshot };
})(typeof window !== 'undefined' ? window : globalThis);
