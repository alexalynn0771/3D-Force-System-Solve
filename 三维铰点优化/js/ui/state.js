/* state.js — 三维应用全局状态、持久化(v3)、迁移与通用操作
 * 接口与二维方案对齐：state.current()/commit()/toast()/setTool()/selection/tab/tool。
 */
(function (root) {
  'use strict';
  const App = (root.App = root.App || {});
  const KEY_WS = 'spaceFrame.workspaces.v2';
  const KEY_TP = 'spaceFrame.templates.v2';
  const KEY_SET = 'spaceFrame.settings.v2';

  const state = {
    workspaces: [], activeId: null, customTemplates: {}, settings: {},
    tool: 'select', tab: 'component',
    selection: { componentId: null, jointId: null, cylinderId: null, loadId: null, groupId: null },
    result: null,
    history: new App.persistence.History(80),
    pendingCylA: null, snapTarget: null, loadSnap: null,
    originUnlocked: {}, showLabels: true, showDof: 'select',
    draggingTemplate: null, dragGhost: null, chipDrag: null, chipDragOver: null,
    // 自定义构件模式（第 5 项）：进入时新建「构件建设」工作区，再次点击自定义完成
    customMode: false, customBuildWsId: null, customModePrevWsId: null
  };
  App.state = state;

  function read(key, fb) { try { const s = root.localStorage && root.localStorage.getItem(key); return s ? JSON.parse(s) : fb; } catch (e) { return fb; } }
  function write(key, v) { try { if (root.localStorage) root.localStorage.setItem(key, JSON.stringify(v)); return true; } catch (e) { return false; } }

  /* 把任意工作区规整为三维结构（旧二维工程 / 缺字段），无损迁移 */
  function migrateWs(ws) {
    ws.dimension = 3;
    ws.unitSystemId = ws.unitSystemId || 'kg_m_s_N';
    ws.gravity = ws.gravity || { gMeters: 9.80665, dir: { x: 0, y: 0, z: -1 } };
    if (ws.gravity.enabled === undefined) ws.gravity.enabled = ws.gravity.gMeters > 0;
    ws.gravity.dirMode = ws.gravity.dirMode || 'components';
    ws.gravity.angles = ws.gravity.angles || { x: 90, y: 90, z: 180 };
    const d = ws.gravity.dir || {};
    ws.gravity.dir = {
      x: d.x || 0, y: d.y || 0,
      z: d.z === undefined ? (d.y !== undefined && d.y !== 0 ? 0 : -1) : d.z
    };
    ws.joints = ws.joints || [];
    ws.joints.forEach((j) => { j.z = j.z || 0; j.fixedX = !!j.fixedX; j.fixedY = !!j.fixedY; j.fixedZ = !!j.fixedZ; });
    ws.components = ws.components || [];
    ws.componentGroups = Array.isArray(ws.componentGroups) ? ws.componentGroups : [];
    ws.components.forEach((c) => {
      c.hinges = c.hinges || [];
      c.hinges.forEach((h) => {
        h.dof = h.dof || App.model.defaultDof();
        if (h.dof.z === undefined) h.dof.z = true;
        if (h.dof.rx === undefined) h.dof.rx = h.dof.rz !== false;
        if (h.dof.ry === undefined) h.dof.ry = true;
        if (h.dof.rz === undefined) h.dof.rz = true;
      });
      if (c.com) c.com.z = c.com.z || 0;
      (c.extraMasses || []).forEach((m) => { m.z = m.z || 0; });
    });
    ws.cylinders = ws.cylinders || [];
    ws.loads = ws.loads || [];
    ws.loads.forEach((ld) => {
      ld.fz = ld.fz || 0;
      if (ld.point) ld.point.z = ld.point.z || 0;
      if (ld.edge == null && ld.primitiveIndex != null) {
        const c = App.model.componentById(ws, ld.componentId);
        const edges = c ? App.model.skeletonEdges(c) : [];
        const e = edges[ld.primitiveIndex | 0];
        if (e) ld.edge = [e[0], e[1]];
      }
    });
    if (!ws.camera || !ws.camera.target) {
      ws.camera = App.vec3.defaultCamera(ws.joints || [], 0, 0, 1000, 700, ws);
    } else if (ws.camera.zoomScheme !== ((App.vec3 && App.vec3.ZOOM_SCHEME) || 2)) {
      // 旧缩放方案（绝对 px/单位，mm 制未按物理长度归一）→ 乘长度换算系数归一到 100%=90px/m，并钳制到 1%~667%
      const L = App.vec3.zoomLimits(ws);
      ws.camera.scale = Math.max(L.min, Math.min(L.max, (Number(ws.camera.scale) || 90) * L.base / 90));
      ws.camera.zoomScheme = App.vec3.ZOOM_SCHEME || 2;
    }
    return ws;
  }

  state.current = function () { return state.workspaces.find((w) => w.id === state.activeId) || null; };
  state.persist = function () {
    write(KEY_WS, state.workspaces);
    write(KEY_TP, state.customTemplates);
    write(KEY_SET, {
      activeId: state.activeId,
      leftWidth: state.settings.leftWidth,
      propWidth: state.settings.propWidth,
      rightWidth: state.settings.rightWidth,
      showLabels: state.showLabels,
      decimals: (state.settings.decimals == null ? 1 : state.settings.decimals),
      theme: state.settings.theme === 'dark' ? 'dark' : 'light'
    });
  };
  state.snapshot = function () { return { workspaces: state.workspaces, activeId: state.activeId }; };
  state.restore = function (snap) {
    state.workspaces = (snap.workspaces || []).map(migrateWs);
    state.activeId = snap.activeId;
    state.result = null; state.clearSelection();
    state.originUnlocked = {};
    state.persist();
  };
  state.commit = function () {
    const changed = state.history.commit(state.snapshot());
    if (changed) { state.persist(); if (App.ui && App.ui.refresh) App.ui.refresh(); }
    return changed;
  };
  state.reset = function () { state.history.reset(state.snapshot()); state.persist(); };
  state.clearSelection = function () {
    state.selection = { componentId: null, jointId: null, cylinderId: null, loadId: null, groupId: null };
    state.snapTarget = null; state.pendingCylA = null; state.loadSnap = null;
  };
  let toastTimer = null;
  state.toast = function (msg, isError) {
    const el = typeof document !== 'undefined' && document.getElementById ? document.getElementById('toast') : null;
    if (!el) return;
    el.textContent = msg;
    el.style.background = isError ? '#c42b1c' : '#2b2b2b';
    if (el.classList) el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { if (el.classList) el.classList.remove('show'); }, 3200);
  };
  state.setTool = function (tool) {
    state.tool = tool;
    state.pendingCylA = null; state.snapTarget = null; state.loadSnap = null;
    if (typeof document !== 'undefined' && document.querySelectorAll) {
      document.querySelectorAll('.tool').forEach((b) => { if (b.classList) b.classList.toggle('active', b.dataset.tool === tool); });
    }
  };
  /* 属性栏标签：component / cylinder / load（属性栏独立成列后常驻显示，不再与右栏分析标签互斥） */
  state.setTab = function (tab) {
    state.tab = tab;
    if (App.ui && App.ui.refreshPanels) App.ui.refreshPanels();
  };

  App.allTemplates = function () { return Object.assign({}, App.model.TEMPLATES, state.customTemplates); };

  /* 启动加载：兼容旧的三维键 spaceFrame.workspaces.v1 */
  function load() {
    let list = read(KEY_WS, null);
    if (!list) {
      const old = read('spaceFrame.workspaces.v1', []);
      list = old.length ? old : read('planeFrame.workspaces.v1', []);
    }
    state.workspaces = (list || []).map(migrateWs);
    state.customTemplates = read(KEY_TP, read('spaceFrame.templates.v1', {}));
    const set = read(KEY_SET, read('spaceFrame.settings.v1', {}));
    state.settings = set || {};
    state.showLabels = set.showLabels !== false;
    // 小数保留位数：0–5，默认 1
    const dv = Number(state.settings.decimals);
    state.settings.decimals = (state.settings.decimals == null || !isFinite(dv)) ? 1 : Math.max(0, Math.min(5, Math.round(dv)));
    // 主题：light（白天）/ dark（夜间），默认白天
    state.settings.theme = state.settings.theme === 'dark' ? 'dark' : 'light';
    state.activeId = state.workspaces.some((w) => w.id === set.activeId) ? set.activeId : (state.workspaces[0] ? state.workspaces[0].id : null);
    state.history.reset(state.snapshot());
    state.persist();
  }

  App.stateLoad = load;
})(typeof window !== 'undefined' ? window : globalThis);
