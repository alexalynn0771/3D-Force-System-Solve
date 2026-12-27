/* persistence.js — 工作区/模板本地持久化、工程导入导出、撤销重做 */
(function (root) {
  'use strict';
  const App = (root.App = root.App || {});
  const KEY_WS = 'planeFrame.workspaces.v1';
  const KEY_TP = 'planeFrame.templates.v1';
  const KEY_SET = 'planeFrame.settings.v1';

  function read(key, fallback) {
    try {
      const s = root.localStorage && root.localStorage.getItem(key);
      return s ? JSON.parse(s) : fallback;
    } catch (e) { return fallback; }
  }
  function write(key, value) {
    try { if (root.localStorage) root.localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (e) { return false; }
  }

  function loadWorkspaces() { return read(KEY_WS, []); }
  function saveWorkspaces(list) { return write(KEY_WS, list); }
  function loadCustomTemplates() { return read(KEY_TP, {}); }
  function saveCustomTemplates(obj) { return write(KEY_TP, obj); }
  function loadSettings() { return read(KEY_SET, { activeId: null, unitSystemId: 't_m_kN' }); }
  function saveSettings(s) { return write(KEY_SET, s); }

  function exportProject(payload) {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '平面杆系工程_' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function parseProject(text) {
    const data = JSON.parse(text);
    if (!data || !Array.isArray(data.workspaces)) throw new Error('文件格式不正确：缺少 workspaces 数组。');
    data.workspaces.forEach((ws) => {
      if (!ws.joints || !ws.components || !ws.cylinders || !ws.loads) throw new Error('工作区数据结构不完整。');
      ws.view = ws.view || { scale: 90, cx: 420, cy: 320 };
      ws.gravity = ws.gravity || { gMeters: 9.80665, dir: { x: 0, y: -1 } };
      ws.components.forEach((c) => c.hinges.forEach((h) => { h.dof = h.dof || App.model.defaultDof(); }));
    });
    return data;
  }

  /* 撤销重做：以 JSON 快照保存工作区集合与激活 id */
  function History(limit) {
    this.limit = limit || 60;
    this.stack = [];
    this.index = -1;
  }
  History.prototype.reset = function (state) {
    this.stack = [JSON.stringify(state)];
    this.index = 0;
  };
  History.prototype.commit = function (state) {
    const s = JSON.stringify(state);
    if (this.index >= 0 && this.stack[this.index] === s) return false;
    this.stack = this.stack.slice(0, this.index + 1);
    this.stack.push(s);
    if (this.stack.length > this.limit) this.stack.shift();
    this.index = this.stack.length - 1;
    return true;
  };
  History.prototype.undo = function () {
    if (this.index <= 0) return null;
    this.index -= 1;
    return JSON.parse(this.stack[this.index]);
  };
  History.prototype.redo = function () {
    if (this.index >= this.stack.length - 1) return null;
    this.index += 1;
    return JSON.parse(this.stack[this.index]);
  };
  History.prototype.canUndo = function () { return this.index > 0; };
  History.prototype.canRedo = function () { return this.index < this.stack.length - 1; };

  App.persistence = {
    loadWorkspaces, saveWorkspaces, loadCustomTemplates, saveCustomTemplates,
    loadSettings, saveSettings, exportProject, parseProject, History
  };
})(typeof window !== 'undefined' ? window : globalThis);
