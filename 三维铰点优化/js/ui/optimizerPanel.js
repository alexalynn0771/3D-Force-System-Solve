/* optimizerPanel.js — 铰点优化工作台（全中文，常驻右栏）
 * 标准流程：选设计铰点 → 设约束 → 运行 → 对比并应用，全程在同一位置完成。
 */
(function (root) {
  'use strict';
  const App = (root.App = root.App || {});
  const S = App.state;
  const $ = (id) => typeof document !== 'undefined' && document.getElementById ? document.getElementById(id) : null;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const AXES = ['x', 'y', 'z'];
  const AXIS_LBL = { x: 'X', y: 'Y', z: 'Z' };

  const ui = {
    wsId: null, signature: '', visible: true, running: false,
    state: null, result: null
  };

  function circled(n) { const s = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳'; return s[n - 1] || ('(' + n + ')'); }
  function dec() { const d = S.settings && S.settings.decimals; return d == null ? 1 : Math.max(0, Math.min(5, Number(d) || 0)); }
  function fmt(v) { return isFinite(Number(v)) ? Number(v).toFixed(dec()) : '—'; }
  function fmtForce(ws, v) { return App.units.formatForce(App.units.get(ws.unitSystemId), v, dec()); }
  function fmtLen(ws, v) { return App.units.formatLength(App.units.get(ws.unitSystemId), v, dec()); }

  function freshState(ws) {
    const scale = App.optimizer.modelScale(ws);
    const cylJoints = App.optimizer.cylinderJointIds(ws);
    const originId = (ws.globalOrigin && ws.globalOrigin.jointId) || null;
    const st = {
      rangePct: 15, cylPct: 20, edgePct: 20, edgeEnabled: true,
      lockRYRZ: false, maxEvals: 2400, starts: 5, stepRatio: 0.12,
      axes: {}, jointBounds: {}, cylinderBounds: {}
    };
    (ws.joints || []).forEach((j) => {
      const isCyl = cylJoints.has(j.id) && j.id !== originId && !j.fixedX && !j.fixedY && !j.fixedZ;
      st.axes[j.id] = { x: isCyl, y: isCyl, z: isCyl };
      st.jointBounds[j.id] = {};
      AXES.forEach((ax) => {
        const pad = Math.max(1e-6, scale * st.rangePct / 100);
        st.jointBounds[j.id][ax] = [j[ax] - pad, j[ax] + pad];
      });
    });
    (ws.cylinders || []).forEach((cy) => {
      const L = App.model.distanceJoints(ws, cy.jointA, cy.jointB);
      const pad = Math.max(1e-6, L * st.cylPct / 100);
      st.cylinderBounds[cy.id] = { minLen: Math.max(1e-6, L - pad), maxLen: L + pad };
    });
    return st;
  }

  function signatureOf(ws) {
    if (!ws) return '';
    return [ws.id, ws.joints.length, ws.components.length, ws.cylinders.length, ws.unitSystemId].join('|');
  }

  function selectedAxesCount(ws) {
    if (!ui.state) return 0;
    const originId = (ws.globalOrigin && ws.globalOrigin.jointId) || null;
    let n = 0;
    (ws.joints || []).forEach((j) => {
      if (j.id === originId) return;
      AXES.forEach((ax) => {
        const fixed = !!j['fixed' + AXIS_LBL[ax]];
        if (!fixed && ui.state.axes[j.id] && ui.state.axes[j.id][ax]) n++;
      });
    });
    return n;
  }

  function buildOptions(ws) {
    const st = ui.state;
    const vars = [];
    const originId = (ws.globalOrigin && ws.globalOrigin.jointId) || null;
    (ws.joints || []).forEach((j) => {
      if (j.id === originId) return;
      const a = st.axes[j.id] || {};
      AXES.forEach((ax) => {
        if (!a[ax] || j['fixed' + AXIS_LBL[ax]]) return;
        const b = (st.jointBounds[j.id] && st.jointBounds[j.id][ax]) || [j[ax], j[ax]];
        vars.push({ jointId: j.id, axis: ax, lb: Math.min(b[0], b[1]), ub: Math.max(b[0], b[1]) });
      });
    });
    return App.optimizer.buildConfig(ws, {
      vars,
      jointBounds: st.jointBounds,
      cylinderBounds: st.cylinderBounds,
      edgeRatio: st.edgeEnabled ? st.edgePct / 100 : 10,
      lockRYRZ: st.lockRYRZ,
      maxEvals: st.maxEvals,
      starts: st.starts,
      stepRatio: st.stepRatio,
      seed: 20261225
    });
  }

  function ensureState(force) {
    const ws = S.current();
    if (!ws) { ui.wsId = null; ui.state = null; ui.signature = ''; return null; }
    const sig = signatureOf(ws);
    if (force || sig !== ui.signature) {
      ui.state = freshState(ws);
      ui.result = null;
      ui.wsId = ws.id;
      ui.signature = sig;
    }
    return ws;
  }

  function renderVars(ws) {
    const st = ui.state;
    const numbering = App.model.jointNumbering(ws);
    const cylJoints = App.optimizer.cylinderJointIds(ws);
    const ordered = (ws.joints || []).slice().sort((a, b) => (cylJoints.has(b.id) ? 1 : 0) - (cylJoints.has(a.id) ? 1 : 0));
    let h = '<table class="opt-table"><thead><tr><th>铰点</th><th>X</th><th>Y</th><th>Z</th><th>范围 ±</th></tr></thead><tbody>';
    ordered.forEach((j) => {
      const num = circled(numbering.numbers[j.id] || 1);
      const isCyl = cylJoints.has(j.id);
      const b = st.jointBounds[j.id] || {};
      const pad = b.x ? (b.x[1] - b.x[0]) / 2 : 0;
      const cells = AXES.map((ax) => {
        const fixed = !!j['fixed' + AXIS_LBL[ax]];
        const checked = !!(st.axes[j.id] && st.axes[j.id][ax]);
        return '<td><input type="checkbox" data-opt="axis" data-jid="' + esc(j.id) + '" data-ax="' + ax + '"' +
          (checked ? ' checked' : '') + (fixed ? ' disabled title="该轴已锁定"' : '') + '></td>';
      }).join('');
      h += '<tr class="' + (isCyl ? 'opt-cylrow' : '') + '">' +
        '<td title="' + (isCyl ? '二力杆端点铰点' : '普通铰点') + '">' + num + (isCyl ? ' <span class="opt-tag">杆</span>' : '') +
        '<div class="opt-coord">' + fmt(j.x) + ', ' + fmt(j.y) + ', ' + fmt(j.z || 0) + '</div></td>' +
        cells + '<td><input class="opt-num tiny" type="number" step="any" min="0" data-opt="jrange" data-jid="' + esc(j.id) + '" value="' + fmt(pad) + '"></td></tr>';
    });
    h += '</tbody></table>';
    return h;
  }
  function renderCylinders(ws) {
    const st = ui.state;
    let h = '<table class="opt-table"><thead><tr><th>二力杆</th><th>当前</th><th>最小</th><th>最大</th></tr></thead><tbody>';
    (ws.cylinders || []).forEach((cy) => {
      const L = App.model.distanceJoints(ws, cy.jointA, cy.jointB);
      const b = st.cylinderBounds[cy.id] || { minLen: L, maxLen: L };
      h += '<tr><td>' + esc(cy.name) + (cy.role === 'load' ? ' <span class="opt-tag">载</span>' : '') + '</td>' +
        '<td>' + fmtLen(ws, L) + '</td>' +
        '<td><input class="opt-num tiny" type="number" step="any" min="0" data-opt="cylmin" data-cid="' + esc(cy.id) + '" value="' + fmt(b.minLen) + '"></td>' +
        '<td><input class="opt-num tiny" type="number" step="any" min="0" data-opt="cylmax" data-cid="' + esc(cy.id) + '" value="' + fmt(b.maxLen) + '"></td></tr>';
    });
    h += '</tbody></table>';
    return h || '<div class="opt-hint">尚无二力杆，请先用命令带「二力杆」绘制。</div>';
  }
  function sparkline(hist) {
    if (!hist || hist.length < 2) return '';
    const vals = hist.slice(-80);
    const min = Math.min(...vals), max = Math.max(...vals);
    const span = Math.max(1e-9, max - min);
    const W = 300, H = 46;
    const pts = vals.map((v, i) => (i / (vals.length - 1) * W).toFixed(1) + ',' + (H - 4 - (v - min) / span * (H - 10)).toFixed(1)).join(' ');
    return '<svg class="opt-spark" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none">' +
      '<polyline points="' + pts + '" fill="none" stroke="var(--accent)" stroke-width="1.8" stroke-linejoin="round"/>' +
      '<circle cx="' + W + '" cy="' + (H - 4 - (vals[vals.length - 1] - min) / span * (H - 10)).toFixed(1) + '" r="2.5" fill="var(--accent)"/></svg>';
  }
  function maxForce(evalRes) {
    let m = 0;
    Object.keys(evalRes.forces || {}).forEach((k) => { const f = evalRes.forces[k]; if (isFinite(f.N)) m = Math.max(m, Math.abs(f.N)); });
    return m;
  }
  function renderResult(ws) {
    const res = ui.result;
    if (!res) return '';
    const bF = maxForce(res.before), aF = maxForce(res.after);
    const drop = bF > 1e-9 ? (bF - aF) / bF * 100 : 0;
    let h = '<div class="opt-sec"><div class="opt-sec-head">④ 优化结果 <span class="opt-badge ' + (res.feasible ? 'ok' : 'warn') + '">' +
      (res.feasible ? '约束满足' : '存在约束冲突') + '</span></div>' +
      '<div class="opt-kpi"><div><span>优化前最大二力杆力</span><b>' + fmtForce(ws, bF) + '</b></div>' +
      '<div><span>优化后最大二力杆力</span><b>' + fmtForce(ws, aF) + '</b></div>' +
      '<div><span>降幅</span><b class="' + (drop >= 0 ? 'good' : 'bad') + '">' + (drop >= 0 ? '↓' : '↑') + Math.abs(drop).toFixed(1) + '%</b></div></div>' +
      '<div class="opt-mini">目标 J（归一化软最大 + 罚项）：' + res.before.perf.toFixed(4) + ' → ' + res.after.perf.toFixed(4) +
      ' · 评估 ' + res.evalCount + ' 次 · ' + esc(res.statusText) + '</div>' +
      sparkline(res.history);
    h += '<div class="opt-sub">逐杆轴力（拉为正）</div><table class="opt-table"><thead><tr><th>二力杆</th><th>前</th><th>后</th><th>上限</th></tr></thead><tbody>';
    (ws.cylinders || []).forEach((cy) => {
      const f1 = res.before.forces[cy.id], f2 = res.after.forces[cy.id];
      if (!f1 && !f2) return;
      const lim = (f2 && f2.limited) ? fmtForce(ws, f2.denom) : '未设';
      h += '<tr><td>' + esc(cy.name) + '</td><td>' + (f1 ? fmtForce(ws, f1.N) : '—') + '</td><td>' + (f2 ? fmtForce(ws, f2.N) : '—') + '</td><td>' + lim + '</td></tr>';
    });
    h += '</tbody></table>';
    if (res.deltas.length) {
      h += '<div class="opt-sub">铰点位移</div><table class="opt-table"><thead><tr><th>铰点</th><th>ΔX</th><th>ΔY</th><th>ΔZ</th></tr></thead><tbody>';
      const byJoint = {};
      res.deltas.forEach((d) => { (byJoint[d.jointId] = byJoint[d.jointId] || {})[d.axis] = d.delta; });
      const nums = App.model.jointNumbering(ws).numbers;
      Object.keys(byJoint).forEach((jid) => {
        const d = byJoint[jid];
        h += '<tr><td>铰点 ' + circled(nums[jid] || 1) + '</td>' +
          ['x', 'y', 'z'].map((ax) => '<td>' + (d[ax] != null ? (d[ax] >= 0 ? '+' : '') + fmt(d[ax]) : '—') + '</td>').join('') + '</tr>';
      });
      h += '</tbody></table>';
    }
    if (res.after.penItems && res.after.penItems.length) {
      h += '<div class="opt-hint warn">约束提示：' + esc(res.after.penItems.slice(0, 3).map((x) => x.text).join('；')) + '</div>';
    }
    h += '<div class="opt-actions"><button class="opt-run" type="button" data-opt="apply">应用到工作区（可撤销）</button>' +
      '<button class="opt-ghost" type="button" data-opt="discard">放弃</button></div></div>';
    return h;
  }
  function render(force) {
    const box = $('optBody'); if (!box) return;
    const ws = ensureState(force);
    if (!ws) { box.innerHTML = '<div class="opt-hint">尚无工作区。</div>'; return; }
    const st = ui.state;
    const n = selectedAxesCount(ws);
    let h = '<div class="opt-steps"><span><b>1</b> 选铰点</span><i>→</i><span><b>2</b> 设约束</span><i>→</i><span><b>3</b> 运行应用</span></div>';
    h += '<div class="opt-sec"><div class="opt-sec-head">① 设计铰点 <span class="opt-count">已选 ' + n + ' 个自由度</span></div>' +
      '<div class="opt-hint">默认选取待求二力杆两端铰点；X/Y/Z 勾选表示该轴可移动。</div>' +
      '<div class="opt-row"><label>统一范围 <input class="opt-num small" type="number" min="0.1" step="1" data-opt="rangePct" value="' + st.rangePct + '"> % 模型尺寸</label>' +
      '<button class="opt-link" type="button" data-opt="reset-vars">恢复默认</button></div>' +
      renderVars(ws) + '</div>';
    h += '<div class="opt-sec"><div class="opt-sec-head">② 约束条件</div>' +
      '<div class="opt-row"><label>杆长范围 <input class="opt-num small" type="number" min="0.1" step="1" data-opt="cylPct" value="' + st.cylPct + '"> %</label>' +
      '<button class="opt-link" type="button" data-opt="reset-cyl">按当前杆长重置</button></div>' +
      renderCylinders(ws) +
      '<label class="opt-check"><input type="checkbox" data-opt="edgeEnabled"' + (st.edgeEnabled ? ' checked' : '') + '> 保持构件边长（±<input class="opt-num tiny" type="number" min="0.1" step="1" data-opt="edgePct" value="' + st.edgePct + '"> %）</label>' +
      '<label class="opt-check"><input type="checkbox" data-opt="lockRYRZ"' + (st.lockRYRZ ? ' checked' : '') + '> 锁定所有构件 RY / RZ 转动（仅优化副本）</label>' +
      '<div class="opt-hint">自动拒绝机构、欠约束、近奇异与二力杆超限解。</div></div>';
    h += '<div class="opt-sec"><div class="opt-sec-head">③ 运行优化</div>' +
      '<div class="opt-row"><label>评估上限 <input class="opt-num small" type="number" min="60" max="20000" step="100" data-opt="maxEvals" value="' + st.maxEvals + '"></label>' +
      '<label>起点数 <input class="opt-num small" type="number" min="1" max="8" step="1" data-opt="starts" value="' + st.starts + '"></label></div>' +
      '<div class="opt-actions"><button class="opt-run" type="button" data-opt="run"' + (ui.running || n === 0 ? ' disabled' : '') + '>' +
      (ui.running ? '优化中…' : '开始优化') + '</button>' +
      '<button class="opt-ghost" type="button" data-opt="discard"' + (ui.result ? '' : ' disabled') + '>清除结果</button></div>' +
      '<div id="optProgress" class="opt-progress" hidden><div class="bar"><i></i></div><span></span></div></div>';
    h += renderResult(ws);
    box.innerHTML = h;
  }

  function run() {
    const ws = S.current(); if (!ws) return;
    ensureState();
    const opts = buildOptions(ws);
    if (!opts.vars.length) { S.toast('请先勾选至少一个设计铰点自由度。', true); return; }
    ui.running = true; render();
    const prog = $('optProgress');
    if (prog) prog.hidden = false;
    // 让按钮先进入禁用态，再在下一个宏任务运行计算，保持界面响应
    setTimeout(() => {
      try {
        const res = App.optimizer.optimize(ws, opts, (p) => {
          const el = $('optProgress');
          if (el) {
            const pct = Math.min(100, Math.round(p.evals / Math.max(1, p.maxEvals) * 100));
            el.querySelector('i').style.width = pct + '%';
            el.querySelector('span').textContent = '评估 ' + p.evals + ' / ' + p.maxEvals + ' · 当前 J = ' + p.bestJ.toFixed(4);
          }
        });
        ui.result = res;
        App.workbench.log('提示', '铰点优化完成：最大二力杆力 ' + fmtForce(ws, maxForce(res.before)) + ' → ' + fmtForce(ws, maxForce(res.after)) +
          '（' + res.evalCount + ' 次评估，' + (res.feasible ? '约束满足' : '需复核约束') + '）', '铰点优化');
      } catch (e) {
        ui.result = null;
        App.workbench.log('错误', '铰点优化失败：' + (e && e.message ? e.message : e), '铰点优化');
      } finally {
        ui.running = false;
        render();
      }
    }, 10);
  }

  function apply() {
    const ws = S.current(); const res = ui.result;
    if (!ws || !res) return;
    const snapshot = S.snapshot();
    S.history.commit(snapshot);
    const target = S.workspaces.find((w) => w.id === ws.id);
    if (!target) return;
    // 仅写回参与优化的坐标，不覆盖用户其它编辑
    (res.vars || []).forEach((v, i) => {
      const j = App.model.jointById(target, v.jointId);
      if (j) j[v.axis] = res.xBest[i];
    });
    if (res.cfg.lockRYRZ) {
      (target.components || []).forEach((c) => (c.hinges || []).forEach((h) => {
        h.dof = h.dof || App.model.defaultDof();
        h.dof.ry = false; h.dof.rz = false;
      }));
    }
    S.result = null;
    S.commit();
    if (App.ui) App.ui.refresh();
    if (App.canvas) App.canvas.fit();
    ui.result = null;
    ui.signature = '';
    render(true);
    S.toast('优化结果已应用到当前工作区（可用「撤销」恢复）。');
  }

  function onOptClick(e) {
    const b = e.target && e.target.closest ? e.target.closest('[data-opt]') : null;
    if (!b || b.type === 'checkbox') return;
    const act = b.dataset.opt;
    const ws = S.current(); if (!ws) return;
    ensureState();
    if (act === 'run') run();
    else if (act === 'apply') apply();
    else if (act === 'discard') { ui.result = null; render(); }
    else if (act === 'reset-vars') { ui.state = freshState(ws); render(); }
    else if (act === 'reset-cyl') {
      (ws.cylinders || []).forEach((cy) => {
        const L = App.model.distanceJoints(ws, cy.jointA, cy.jointB);
        const pad = Math.max(1e-6, L * ui.state.cylPct / 100);
        ui.state.cylinderBounds[cy.id] = { minLen: Math.max(1e-6, L - pad), maxLen: L + pad };
      });
      render();
    }
  }
  function onOptChange(e) {
    const t = e.target; if (!t || !t.dataset || !t.dataset.opt) return;
    const ws = S.current(); if (!ws) return;
    ensureState();
    const st = ui.state, act = t.dataset.opt;
    const v = Number(t.value);
    if (act === 'axis') {
      st.axes[t.dataset.jid] = st.axes[t.dataset.jid] || {};
      st.axes[t.dataset.jid][t.dataset.ax] = !!t.checked;
      render();
    } else if (act === 'jrange') {
      if (!isFinite(v) || v <= 0) return;
      const j = App.model.jointById(ws, t.dataset.jid); if (!j) return;
      st.jointBounds[j.id] = st.jointBounds[j.id] || {};
      AXES.forEach((ax) => { st.jointBounds[j.id][ax] = [j[ax] - v, j[ax] + v]; });
    } else if (act === 'rangePct') {
      if (!isFinite(v) || v <= 0) return;
      st.rangePct = v;
      const scale = App.optimizer.modelScale(ws), pad = Math.max(1e-6, scale * v / 100);
      (ws.joints || []).forEach((j) => {
        st.jointBounds[j.id] = st.jointBounds[j.id] || {};
        AXES.forEach((ax) => { st.jointBounds[j.id][ax] = [j[ax] - pad, j[ax] + pad]; });
      });
      render();
    } else if (act === 'cylPct') {
      if (!isFinite(v) || v <= 0) return;
      st.cylPct = v;
    } else if (act === 'cylmin' || act === 'cylmax') {
      if (!isFinite(v) || v < 0) return;
      const b = st.cylinderBounds[t.dataset.cid]; if (!b) return;
      b[act === 'cylmin' ? 'minLen' : 'maxLen'] = v;
    } else if (act === 'edgeEnabled') st.edgeEnabled = !!t.checked;
    else if (act === 'edgePct') { if (isFinite(v) && v > 0) st.edgePct = v; }
    else if (act === 'lockRYRZ') st.lockRYRZ = !!t.checked;
    else if (act === 'maxEvals') { if (isFinite(v)) st.maxEvals = Math.max(60, Math.min(20000, Math.round(v))); }
    else if (act === 'starts') { if (isFinite(v)) st.starts = Math.max(1, Math.min(8, Math.round(v))); }
  }

  function bind() {
    const body = $('optBody');
    if (body) {
      body.addEventListener('click', onOptClick);
      body.addEventListener('change', onOptChange);
    }
    render(true);
  }
  function open() { if (App.workbench) App.workbench.setRightTab('optimize'); render(true); }
  function toggle() { open(); }
  function refresh() {
    const ws = S.current();
    if (!ws) return;
    if (ui.wsId !== ws.id || signatureOf(ws) !== ui.signature) render(true);
  }

  App.optimizerPanel = { init: bind, render, refresh, open, toggle, ui, buildOptions };
})(typeof window !== 'undefined' ? window : globalThis);
