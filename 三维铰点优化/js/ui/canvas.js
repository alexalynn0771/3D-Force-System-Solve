/* canvas.js — 三维画布：相机投影、拾取、拖拽、工具绘制、渲染调度 */
(function (root) {
  'use strict';
  const App = (root.App = root.App || {});
  const V = App.vec3;
  const S = App.state;
  const $ = (id) => typeof document !== 'undefined' && document.getElementById ? document.getElementById(id) : null;

  function view(ws) { return ws.camera; }
  function cameraFor(ws, width, height) {
    return Object.assign({}, ws.camera, { screenCx: width / 2, screenCy: height / 2 });
  }
  function sceneSize() {
    const wrap = $('canvas') || $('canvas-wrap');
    const el = $('canvas');
    return { w: (el && el.clientWidth) || (wrap && wrap.clientWidth) || 1000, h: (el && el.clientHeight) || (wrap && wrap.clientHeight) || 700 };
  }

  /* ---- 缩放：按物理长度归一化（与二维方案一致）----
   * 100% = 90 px/m（mm 制 0.09 px/mm），最小 1%（0.9 px/m），1% 时视口显示范围 = 宽/0.9 × 高/0.9 米（约 1km 量级），
   * 可完整显示 50m×50m 及更大的几何工作区域；最大缩放按几何区域最短边动态确定：
   * 放到最大时最短边恰好容纳 10mm×10mm（s_max = 最短边px / 0.01m）。 */
  function viewShortPx() {
    const sz = sceneSize();
    return Math.max(1, Math.min(sz.w, sz.h));
  }
  function zoomLimits(ws) { return V.zoomLimits(ws || S.current(), viewShortPx()); }
  function clampZoom(ws, s) {
    const L = zoomLimits(ws);
    return Math.max(L.min, Math.min(L.max, s));
  }
  /* 适合视图：保留当前观察方向（yaw/pitch），按当前朝向的实际投影范围重新居中并提高占用面积 */
  function fitView(ws, width, height) {
    const sz = (width && height) ? { w: width, h: height } : sceneSize();
    const cur = (ws && ws.camera) || {};
    const yaw = cur.yaw == null ? 55 : cur.yaw;
    const pitch = cur.pitch == null ? 28 : cur.pitch;
    const c = V.fitCamera(ws.joints || [], yaw, pitch, sz.w, sz.h, ws);
    c.screenCx = sz.w / 2; c.screenCy = sz.h / 2;
    ws.camera = c;
    return ws.camera;
  }
  /* 主视图：恢复默认等轴测视角（yaw=55°, pitch=28°：+X/+Y/+Z 轴夹角正对用户）并按新占比适配视口 */
  function resetView(ws, width, height) {
    const sz = (width && height) ? { w: width, h: height } : sceneSize();
    ws.camera = V.defaultCamera(ws.joints || [], sz.w / 2, sz.h / 2, sz.w, sz.h, ws);
    return ws.camera;
  }
  function fit() { const ws = S.current(); if (!ws) return; fitView(ws); S.persist(); render(); }
  function home() { const ws = S.current(); if (!ws) return; resetView(ws); S.persist(); render(); }

  /* 沿坐标轴法向切换视角：左键正方向(sign=+1)、右键负方向(sign=-1)；保留当前 target 与 scale */
  function viewAlongAxis(axis, sign) {
    const ws = S.current(); if (!ws) return null;
    const pose = V.axisView(axis, sign);
    ws.camera = Object.assign({}, ws.camera || {}, { yaw: pose.yaw, pitch: pose.pitch });
    S.persist(); render();
    if (S.toast) S.toast('视图：沿 ' + (sign === -1 ? '−' : '+') + String(axis).toUpperCase() + ' 轴法向' + (sign === -1 ? '（负方向）' : '（正方向）'));
    return pose;
  }
  /* 拾取左下角全局坐标系方向标的轴：返回 'x'|'y'|'z' 或 null */
  function pickTriadAxis(mx, my, width, height, camera) {
    const curWs = (App.state && App.state.current) ? App.state.current() : null;
    const cam = camera || (curWs && curWs.camera) || {};
    if (!App.render3d || !App.render3d.triadLayout) return null;
    const lay = App.render3d.triadLayout(width, height, cam);
    const col = lay.axes.find((a) => a.collapsed);
    if (col && Math.hypot(mx - lay.ox, my - lay.oy) <= 11) return col.axis;
    let best = null, bestD = 12;
    lay.axes.forEach((a) => {
      if (a.collapsed) return;
      const d = segDist(mx, my, lay.ox, lay.oy, a.ex, a.ey);
      if (d < bestD) { bestD = d; best = a.axis; }
    });
    return best;
  }
  /* 兼容两种调用：zoom(factor) 作用于当前工作区；zoom(cam, deltaY) 纯函数式滚轮缩放 */
  function zoom(factorOrCam, deltaY) {
    if (factorOrCam && typeof factorOrCam === 'object') {
      wheelZoom(factorOrCam, deltaY || 0);
      return factorOrCam;
    }
    const ws = S.current(); if (!ws || !ws.camera) return;
    ws.camera.scale = clampZoom(ws, (ws.camera.scale || V.zoomBase(ws)) * factorOrCam);
    S.persist(); render();
  }
  function zoomBy(deltaY) { const ws = S.current(); if (!ws) return; wheelZoom(ws.camera, deltaY, ws); S.persist(); render(); }
  function wheelZoom(cam, deltaY, ws) {
    const f = Math.exp(-deltaY * 0.0015);
    // 未显式传工作区时：若 cam 就是当前工作区相机则按当前单位制取基准，否则按 m 制（90 px/单位）
    const owner = ws || ((S && S.current && S.current() && S.current().camera === cam) ? S.current() : null);
    const L = V.zoomLimits(owner, viewShortPx());
    cam.scale = Math.max(L.min, Math.min(L.max, (cam.scale || L.base) * f));
  }

  /* 渲染：调用 render3d 生成 SVG（保留三维相机与画家算法） */
  function render() {
    const el = $('canvas'); if (!el) return;
    const ws = S.current();
    const dark = !!(S.settings && S.settings.theme === 'dark');
    if (!ws) { el.innerHTML = '<text x="40" y="60" font-size="16" fill="' + (dark ? '#94a3b8' : '#5d5d5d') + '">尚无工作区，请点击「添加工作区」</text>'; updateBar(); return; }
    const { w, h } = sceneSize();
    const cam = cameraFor(ws, w, h);
    const r = S.result;
    el.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    el.innerHTML = App.render3d.renderScene(ws, cam, {
      width: w, height: h,
      selectedComp: S.selection.componentId, selectedJoint: S.selection.jointId,
      hoverComp: null, hoverJoint: null,
      showDof: S.showDof, showLabels: S.showLabels,
      cylinderForces: r && r.cylinders,
      snapTarget: S.snapTarget, loadSnap: S.loadSnap,
      dragGhost: S.dragGhost, dark
    });
    updateBar();
  }
  let rafPending = false;
  function scheduleRender() {
    if (rafPending) return;
    rafPending = true;
    const run = () => { rafPending = false; render(); };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run); else run();
  }
  function updateBar() {
    const sc = $('canvasScale');
    if (sc) {
      const ws = S.current();
      const base = ws ? V.zoomBase(ws) : 90;
      const pct = ws && ws.camera ? (ws.camera.scale || base) / base : 1;
      sc.textContent = '缩放 ' + Math.round(pct * 100) + '%';
    }
    const st = $('canvasStatus');
    if (st) {
      const t = S.tool;
      st.textContent = t === 'cylinder' ? (S.pendingCylA ? '二力杆：选择第二个铰点' : '二力杆：选择第一个铰点') :
        t === 'load' ? '外力：单击构件铰点或边放置' :
        t === 'anchor' ? '固定端：单击空白处放置' : '就绪';
    }
  }

  /* 拾取铰点 */
  function pickJoint(ws, mx, my, width, height, threshold) {
    const cam = cameraFor(ws, width, height);
    let best = null, bestD = threshold || 12;
    (ws.joints || []).forEach((j) => {
      const s = V.project(V.v(j.x, j.y, j.z || 0), cam);
      const d = Math.hypot(s.x - mx, s.y - my);
      if (d < bestD) { bestD = d; best = j.id; }
    });
    return best;
  }
  /* 拾取二力杆轴线（返回最近二力杆 id） */
  function pickCylinder(ws, mx, my, width, height, threshold) {
    const cam = cameraFor(ws, width, height);
    let best = null, bestD = threshold || 8;
    (ws.cylinders || []).forEach((cy) => {
      const A = App.model.jointById(ws, cy.jointA), B = App.model.jointById(ws, cy.jointB);
      if (!A || !B) return;
      const a = V.project(V.v(A.x, A.y, A.z || 0), cam), b = V.project(V.v(B.x, B.y, B.z || 0), cam);
      const d = segDist(mx, my, a.x, a.y, b.x, b.y);
      if (d < bestD) { bestD = d; best = cy.id; }
    });
    return best;
  }
  /* 拾取骨架边：返回 {componentId, jointA, jointB, point} */
  function pickEdge(ws, mx, my, width, height, threshold) {
    const cam = cameraFor(ws, width, height);
    let best = null, bestD = threshold || 8;
    (ws.components || []).forEach((c) => {
      App.model.skeletonEdges(c).forEach((e) => {
        const A = App.model.jointById(ws, e[0]), B = App.model.jointById(ws, e[1]);
        if (!A || !B) return;
        const a = V.project(V.v(A.x, A.y, A.z || 0), cam), b = V.project(V.v(B.x, B.y, B.z || 0), cam);
        const d = segDist(mx, my, a.x, a.y, b.x, b.y);
        if (d < bestD) {
          bestD = d;
          const t = Math.max(0, Math.min(1, ((mx - a.x) * (b.x - a.x) + (my - a.y) * (b.y - a.y)) / (((b.x - a.x) ** 2 + (b.y - a.y) ** 2) || 1)));
          best = { componentId: c.id, jointA: e[0], jointB: e[1], t, point: V.lerp(V.v(A.x, A.y, A.z || 0), V.v(B.x, B.y, B.z || 0), t) };
        }
      });
    });
    return best;
  }
  function segDist(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1;
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  /* 屏幕点 → 世界坐标（在过 target、平行屏幕的平面上） */
  function screenToWorld(ws, mx, my, width, height) {
    const cam = cameraFor(ws, width, height);
    const basis = V.cameraBasis(cam);
    return V.unprojectToPlane(mx, my, cam, cam.target || V.v(0, 0, 0), basis.eyeDir);
  }

  /* 拖动铰点时的吸附检测：只比较屏幕上（正交投影后）的平面距离，忽略深度（Z）差异。
   * 返回屏幕距离最近且小于阈值的其它铰点 id；没有则返回 null。 */
  function findSnapTarget(ws, jointId, width, height, threshold) {
    const cam = cameraFor(ws, width, height);
    const j = App.model.jointById(ws, jointId);
    if (!j) return null;
    const s0 = V.project(V.v(j.x, j.y, j.z || 0), cam);
    let best = null, bestD = threshold || 14;
    (ws.joints || []).forEach((o) => {
      if (o.id === jointId) return;
      const s = V.project(V.v(o.x, o.y, o.z || 0), cam);
      const d = Math.hypot(s.x - s0.x, s.y - s0.y); // 仅屏幕距离，不比较深度
      if (d < bestD) { bestD = d; best = o.id; }
    });
    return best;
  }

  /* 拖拽铰点：以 mousedown 时固定的世界坐标 basePoint 为基准，返回“原始位置 + 屏幕位移对应的世界偏移”。
   * 关键：基准必须是固定原值，不能每帧读当前铰点位置，否则位移会被逐帧累加导致铰点飞出视口。
   * 未传 basePoint 时兼容旧调用（读取当前位置），用于纯函数测试。 */
  function dragJoint(ws, jointId, startX, startY, curX, curY, width, height, basePoint) {
    const cam = cameraFor(ws, width, height);
    const j = App.model.jointById(ws, jointId);
    if (!j) return null;
    const p0 = basePoint ? V.v(basePoint.x, basePoint.y, basePoint.z || 0) : V.v(j.x, j.y, j.z || 0);
    const planeNormal = V.cameraBasis(cam).eyeDir;
    const a = V.unprojectToPlane(startX, startY, cam, p0, planeNormal);
    const b = V.unprojectToPlane(curX, curY, cam, p0, planeNormal);
    if (!a || !b) return null;
    return V.add(p0, V.sub(b, a));
  }
  function dragJointOnPlane(ws, jointId, startX, startY, curX, curY, width, height, planeZ) {
    const cam = cameraFor(ws, width, height);
    const j = App.model.jointById(ws, jointId);
    if (!j) return null;
    const planePoint = V.v(0, 0, planeZ === undefined ? (j.z || 0) : planeZ);
    const a = V.unprojectToPlane(startX, startY, cam, planePoint, V.v(0, 0, 1));
    const b = V.unprojectToPlane(curX, curY, cam, planePoint, V.v(0, 0, 1));
    if (!a || !b) return null;
    return V.v(b.x, b.y, planePoint.z);
  }

  function orbit(cam, dx, dy) {
    cam.yaw = ((cam.yaw || 0) + dx * 0.4) % 360;
    cam.pitch = Math.max(-89, Math.min(89, (cam.pitch || 0) - dy * 0.4));
  }
  function pan(cam, dx, dy) {
    const basis = V.cameraBasis(cam), s = cam.scale || 90;
    const move = V.add(V.scale(basis.right, -dx / s), V.scale(basis.up, dy / s));
    cam.target = V.add(cam.target || V.v(0, 0, 0), move);
  }

  /* 组合体拖动：抓取组合内全部构件铰点坐标（以及独立坐标的附加质量点）作为快照，
   * 每帧基于快照 + 总位移写入，避免逐帧累加；组内共享铰点去重。 */
  function groupSnapshot(ws, group) {
    const joints = [];
    const used = {};
    (group.componentIds || []).forEach((cid) => {
      const c = App.model.componentById(ws, cid);
      if (!c) return;
      (c.hinges || []).forEach((h) => {
        if (used[h.jointId]) return;
        const j = App.model.jointById(ws, h.jointId);
        if (j) { used[h.jointId] = true; joints.push({ id: j.id, x: j.x, y: j.y, z: j.z || 0 }); }
      });
    });
    const masses = [];
    (group.componentIds || []).forEach((cid) => {
      const c = App.model.componentById(ws, cid);
      if (!c) return;
      (c.extraMasses || []).forEach((m, i) => { if (!m.jointId) masses.push({ cid, i, x: m.x || 0, y: m.y || 0, z: m.z || 0 }); });
    });
    return { joints, masses };
  }
  function moveGroupSnapshot(ws, snapshot, dx, dy, dz) {
    if (!snapshot) return;
    snapshot.joints.forEach((s) => {
      const j = App.model.jointById(ws, s.id);
      if (j) { j.x = s.x + dx; j.y = s.y + dy; j.z = s.z + dz; }
    });
    snapshot.masses.forEach((s) => {
      const c = App.model.componentById(ws, s.cid);
      const m = c && c.extraMasses && c.extraMasses[s.i];
      if (m) { m.x = s.x + dx; m.y = s.y + dy; m.z = s.z + dz; }
    });
  }
  function jointInGroup(ws, group, jointId) {
    if (!group) return false;
    return (group.componentIds || []).some((cid) => {
      const c = App.model.componentById(ws, cid);
      return !!(c && (c.hinges || []).some((h) => h.jointId === jointId));
    });
  }
  /* 全局原点铰点：位置固定，不允许拖动 */
  function isOriginJoint(ws, jointId) {
    return !!(ws && ws.globalOrigin && ws.globalOrigin.jointId && ws.globalOrigin.jointId === jointId);
  }
  function canDragJoint(ws, jointId) { return !isOriginJoint(ws, jointId); }
  function groupBlockedByOrigin(ws, group) {
    const oid = ws && ws.globalOrigin && ws.globalOrigin.jointId;
    return !!(oid && group && jointInGroup(ws, group, oid));
  }

  function bindDrag(canvas) {
    let drag = null;
    canvas.addEventListener('mousedown', (e) => {
      const ws = S.current(); if (!ws) return;
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left, my = e.clientY - rect.top;
      const tool = S.tool;
      const gaxis = pickTriadAxis(mx, my, rect.width, rect.height, ws.camera);
      if (e.button === 2) {
        if (gaxis) { drag = null; return; } // 右键坐标轴在 contextmenu 里按负法向切换视角
        drag = { type: 'pan', sx: mx, sy: my }; return;
      }
      if (e.button !== 0) return;
      if (gaxis) { viewAlongAxis(gaxis, 1); return; } // 左键单击坐标轴：法向正方向视角
      const jid = pickJoint(ws, mx, my, rect.width, rect.height, 12);
      if (tool === 'select') {
        if (jid) {
          const j = App.model.jointById(ws, jid);
          const sg = S.selection.groupId ? (App.model.ensureGroups(ws).find((g) => g.id === S.selection.groupId)) : null;
          const originLocked = isOriginJoint(ws, jid);
          if (sg && jointInGroup(ws, sg, jid)) {
            S.snapTarget = null;
            S.selection.jointId = jid;
            if (groupBlockedByOrigin(ws, sg)) {
              if (App.ui) App.ui.refreshPanels();
              render();
              S.toast('所在组合体包含全局原点铰点，整体固定不可拖动。', true);
              return;
            }
            // 已选中组合体：拖动组内任一铰点 → 整组刚体平移
            drag = { type: 'group', gid: sg.id, jid, sx: mx, sy: my, orig: V.v(j.x, j.y, j.z || 0), snapshot: groupSnapshot(ws, sg) };
          } else if (originLocked) {
            // 选定为全局原点的铰点：可选中查看坐标/自由度，但位置固定，不能拖动
            S.snapTarget = null;
            S.selection = { componentId: null, jointId: jid, cylinderId: null, loadId: null, groupId: null };
            const memO = App.model.membersOfJoint(ws, jid);
            if (memO.length) S.selection.componentId = memO[0].componentId;
            if (App.ui) App.ui.refreshPanels();
            render();
            S.toast('全局原点铰点位置已固定，不可拖动。', true);
            return;
          } else {
            drag = { type: 'joint', jid, sx: mx, sy: my, orig: V.v(j.x, j.y, j.z || 0) };
            S.snapTarget = null;
            S.selection = { componentId: null, jointId: jid, cylinderId: null, loadId: null, groupId: null };
            const mem = App.model.membersOfJoint(ws, jid);
            if (mem.length) S.selection.componentId = mem[0].componentId;
          }
          if (App.ui) App.ui.refreshPanels();
          render();
        } else {
          const cid = pickCylinder(ws, mx, my, rect.width, rect.height, 8);
          if (cid) {
            S.selection = { componentId: null, jointId: null, cylinderId: cid, loadId: null };
            S.setTab('cylinder'); render(); return;
          }
          const ld = (ws.loads || []).find((o) => {
            const p = App.model.loadPoint(ws, o); if (!p) return false;
            const s = V.project(p, cameraFor(ws, rect.width, rect.height));
            return Math.hypot(s.x - mx, s.y - my) < 12;
          });
          if (ld) {
            S.selection = { componentId: null, jointId: null, cylinderId: null, loadId: ld.id };
            S.setTab('load'); render(); return;
          }
          drag = { type: 'orbit', sx: mx, sy: my };
          S.clearSelection(); if (App.ui) App.ui.refreshPanels(); render();
        }
      } else if (tool === 'cylinder') {
        if (jid) {
          if (!S.pendingCylA) {
            S.pendingCylA = jid; S.snapTarget = null; S.toast('已选择二力杆起点，请单击第二个铰点（可点空白处生成锚点）。');
          } else if (S.pendingCylA !== jid) {
            const cy = App.model.makeCylinder(ws, S.pendingCylA, jid);
            S.pendingCylA = null; S.snapTarget = null;
            S.selection = { componentId: null, jointId: null, cylinderId: cy.id, loadId: null };
            S.result = null; S.commit(); S.setTab('cylinder'); S.toast('二力杆已创建。'); render();
          }
        } else {
          const p = screenToWorld(ws, mx, my, rect.width, rect.height) || ws.camera.target;
          const anchor = App.model.makeJoint(ws, p.x, p.y, p.z || 0);
          anchor.fixedX = anchor.fixedY = anchor.fixedZ = true;
          if (!S.pendingCylA) { S.toast('请先单击第一个铰点，再放置锚点作为二力杆另一端。'); }
          else {
            const cy = App.model.makeCylinder(ws, S.pendingCylA, anchor.id);
            S.pendingCylA = null; S.snapTarget = null;
            S.selection = { componentId: null, jointId: null, cylinderId: cy.id, loadId: null };
            S.result = null; S.commit(); S.setTab('cylinder'); S.toast('二力杆已创建（含固定锚点）。'); render();
          }
        }
      } else if (tool === 'load') {
        let target = null;
        if (jid) {
          target = { jointId: jid, componentId: (App.model.membersOfJoint(ws, jid)[0] || {}).componentId };
        } else {
          const edge = pickEdge(ws, mx, my, rect.width, rect.height, 10);
          if (edge) target = { componentId: edge.componentId, edge: [edge.jointA, edge.jointB], t: edge.t };
        }
        if (!target || !target.componentId) { S.toast('请在构件铰点或骨架边上单击以添加外力。', true); return; }
        const ld = App.model.makeLoad(ws, target.componentId, {
          jointId: target.jointId || null, edge: target.edge || null, t: target.t === undefined ? 0.5 : target.t,
          fz: -5
        });
        S.selection = { componentId: null, jointId: null, cylinderId: null, loadId: ld.id };
        S.result = null; S.commit(); S.setTab('load'); S.toast('已添加外力（默认 Fz=-5，可在右侧修改分量）。'); render();
      } else if (tool === 'anchor') {
        const p = screenToWorld(ws, mx, my, rect.width, rect.height) || ws.camera.target;
        const anchor = App.model.makeJoint(ws, p.x, p.y, p.z || 0);
        anchor.fixedX = anchor.fixedY = anchor.fixedZ = true;
        S.result = null; S.commit(); S.setTab('component'); S.toast('已添加固定锚点。'); render();
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (!drag) return;
      const ws = S.current(); if (!ws) return;
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left, my = e.clientY - rect.top;
      const dx = mx - drag.sx, dy = my - drag.sy;
      if (drag.type === 'orbit') { orbit(ws.camera, dx, dy); drag.sx = mx; drag.sy = my; scheduleRender(); }
      else if (drag.type === 'pan') { pan(ws.camera, dx, dy); drag.sx = mx; drag.sy = my; scheduleRender(); }
      else if (drag.type === 'joint') {
        // 用固定的原始世界坐标作基准，避免位移逐帧累加导致铰点飞出
        const p = dragJoint(ws, drag.jid, drag.sx, drag.sy, mx, my, rect.width, rect.height, drag.orig);
        if (p) {
          const j = App.model.jointById(ws, drag.jid);
          j.x = p.x; j.y = p.y; j.z = p.z;
          S.result = null;
          // 贴近吸附检测（屏幕距离，忽略深度）：命中后高亮目标铰点，松手即合并
          const snap = findSnapTarget(ws, drag.jid, rect.width, rect.height, 14);
          if (S.snapTarget !== snap) S.snapTarget = snap;
          scheduleRender();
        }
      }
      else if (drag.type === 'group') {
        // 组合体整体拖动：基于初始快照 + 总位移（幂等）
        const p = dragJoint(ws, drag.jid, drag.sx, drag.sy, mx, my, rect.width, rect.height, drag.orig);
        if (p) {
          moveGroupSnapshot(ws, drag.snapshot, p.x - drag.orig.x, p.y - drag.orig.y, p.z - drag.orig.z);
          S.result = null;
          scheduleRender();
        }
      }
    });
    window.addEventListener('mouseup', () => {
      if (drag && drag.type === 'joint') {
        const ws = S.current();
        const target = (S.snapTarget && S.snapTarget !== drag.jid) ? S.snapTarget : null;
        S.snapTarget = null;
        if (ws && target && App.model.jointById(ws, target)) {
          App.model.mergeJoints(ws, drag.jid, target);
          S.selection.jointId = target;
          const mem = App.model.membersOfJoint(ws, target);
          if (mem.length) S.selection.componentId = mem[0].componentId;
          S.result = null;
          S.commit();
          S.toast('已吸附并合并铰点。');
        } else {
          S.commit();
        }
        scheduleRender();
      } else if (drag && drag.type === 'group') {
        S.snapTarget = null;
        S.commit();
        scheduleRender();
      }
      drag = null;
    });
    canvas.addEventListener('wheel', (e) => { if (e.preventDefault) e.preventDefault(); const wsW = S.current(); wheelZoom(wsW && wsW.camera, e.deltaY, wsW); S.persist(); render(); }, { passive: false });
    canvas.addEventListener('contextmenu', (e) => {
      if (e.preventDefault) e.preventDefault();
      const ws = S.current(); if (!ws) return;
      const rect = canvas.getBoundingClientRect();
      const mxC = e.clientX - rect.left, myC = e.clientY - rect.top;
      const gaxisC = pickTriadAxis(mxC, myC, rect.width, rect.height, ws.camera);
      if (gaxisC) {
        const menuT = $('ctxMenu'); if (menuT) menuT.hidden = true;
        viewAlongAxis(gaxisC, -1); // 右键单击坐标轴：法向负方向视角
        return;
      }
      if (S.tool !== 'select') return;
      const jid = pickJoint(ws, mxC, myC, rect.width, rect.height, 12);
      const menu = $('ctxMenu');
      if (!menu) return;
      if (!jid) { menu.hidden = true; return; }
      S.selection = { componentId: (App.model.membersOfJoint(ws, jid)[0] || {}).componentId || null, jointId: jid, cylinderId: null, loadId: null, groupId: null };
      menu.dataset.joint = jid;
      // 「解除铰接」：仅属于构件的铰点显示；仅共铰（≥2 成员）时可点击
      const mem = App.model.membersOfJoint(ws, jid);
      const splitBtn = menu.querySelector ? menu.querySelector('[data-ctx="split"]') : null;
      if (splitBtn) {
        splitBtn.hidden = mem.length === 0;
        splitBtn.disabled = mem.length <= 1;
        splitBtn.title = mem.length <= 1 ? '该铰点仅属于一个构件，无共铰可解除' : '将共铰的构件拆分为各自独立的铰点';
      }
      menu.hidden = false;
      if (e.clientX != null) { menu.style.left = e.clientX + 'px'; menu.style.top = e.clientY + 'px'; }
    });
  }

  /* 当前图形界面 SVG 快照（与画布显示一致的选中态/结果/主题，供截图为 JPEG） */
  function snapshotSvg() {
    const ws = S.current(); if (!ws) return null;
    const sz = sceneSize();
    const cam = cameraFor(ws, sz.w, sz.h);
    const dark = !!(S.settings && S.settings.theme === 'dark');
    const r = S.result;
    const inner = App.render3d.renderScene(ws, cam, {
      width: sz.w, height: sz.h,
      selectedComp: S.selection.componentId, selectedJoint: S.selection.jointId,
      hoverComp: null, hoverJoint: null,
      showDof: S.showDof, showLabels: S.showLabels,
      cylinderForces: r && r.cylinders,
      snapTarget: S.snapTarget, loadSnap: S.loadSnap,
      dragGhost: S.dragGhost, dark
    });
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + sz.w + '" height="' + sz.h + '" viewBox="0 0 ' + sz.w + ' ' + sz.h + '">' +
      '<style>text{font-family:"Segoe UI","Microsoft YaHei UI","Microsoft YaHei",system-ui,sans-serif}</style>' + inner + '</svg>';
    return { svg, inner, width: sz.w, height: sz.h, dark };
  }

  /* 截图文件名：空间静力求解器-YYYYMMDD-HHMMSS.jpg */
  function shotFilename(d) {
    const t = d || new Date();
    const p = (n) => String(n).padStart(2, '0');
    return '空间静力求解器-' + t.getFullYear() + p(t.getMonth() + 1) + p(t.getDate()) + '-' + p(t.getHours()) + p(t.getMinutes()) + p(t.getSeconds()) + '.jpg';
  }

  /* 截取当前图形界面为 JPEG（2x 像素，质量默认 0.92）；并行产出 PNG blob 供剪贴板回退使用 */
  function captureImage(opts) {
    opts = opts || {};
    const q = opts.quality == null ? 0.92 : opts.quality;
    return new Promise((resolve, reject) => {
      const snap = snapshotSvg();
      if (!snap) { reject(new Error('尚无工作区，无法截图')); return; }
      if (typeof document === 'undefined' || !document.createElement || typeof root.Image !== 'function') {
        reject(new Error('当前环境不支持画布截图')); return;
      }
      const outW = Math.max(1, Math.round(snap.width * 2)), outH = Math.max(1, Math.round(snap.height * 2));
      const cvs = document.createElement('canvas');
      cvs.width = outW; cvs.height = outH;
      const ctx = cvs.getContext ? cvs.getContext('2d') : null;
      if (!ctx) { reject(new Error('无法创建 2D 画布')); return; }
      const img = new root.Image();
      img.onerror = () => reject(new Error('SVG 转为图片失败'));
      img.onload = () => {
        try {
          ctx.fillStyle = snap.dark ? '#151b24' : '#eef1f6';
          ctx.fillRect(0, 0, outW, outH);
          ctx.drawImage(img, 0, 0, outW, outH);
        } catch (e) { reject(new Error('绘制截图失败：' + ((e && e.message) || e))); return; }
        const filename = shotFilename();
        const dataUrl = () => { try { return cvs.toDataURL('image/jpeg', q); } catch (e) { return ''; } };
        if (!cvs.toBlob) {
          resolve({ jpegBlob: null, pngBlob: null, dataUrl: dataUrl(), width: outW, height: outH, filename, svg: snap.svg });
          return;
        }
        cvs.toBlob((jpeg) => {
          if (!jpeg) { reject(new Error('JPEG 编码失败')); return; }
          cvs.toBlob((png) => {
            resolve({ jpegBlob: jpeg, pngBlob: png || jpeg, dataUrl: dataUrl(), width: outW, height: outH, filename, svg: snap.svg });
          }, 'image/png');
        }, 'image/jpeg', q);
      };
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(snap.svg);
    });
  }

  /* 复制截图到剪贴板：优先 JPEG，浏览器剪贴板不支持时回退 PNG */
  function copyImage(shot) {
    return new Promise((resolve, reject) => {
      const nav = root.navigator, CI = root.ClipboardItem;
      if (!shot) { reject(new Error('没有可复制的截图')); return; }
      if (!nav || !nav.clipboard || typeof nav.clipboard.write !== 'function' || typeof CI !== 'function') {
        reject(new Error('当前环境不支持剪贴板图片，请选择“保存为 JPEG 图片”')); return;
      }
      const write = (blob, type) => nav.clipboard.write([new CI({ [type]: blob })]);
      if (shot.jpegBlob) {
        write(shot.jpegBlob, 'image/jpeg').then(() => resolve('image/jpeg')).catch(() => {
          if (shot.pngBlob && shot.pngBlob !== shot.jpegBlob) {
            write(shot.pngBlob, 'image/png').then(() => resolve('image/png')).catch(() => reject(new Error('剪贴板图片写入被拒绝或缺少权限'))); 
          } else reject(new Error('剪贴板不支持 JPEG 图片，请选择“保存为 JPEG 图片”'));
        });
      } else if (shot.pngBlob) {
        write(shot.pngBlob, 'image/png').then(() => resolve('image/png')).catch(() => reject(new Error('剪贴板图片写入被拒绝或缺少权限')));
      } else reject(new Error('截图数据缺失，请重新截图'));
    });
  }

  /* 保存截图为 JPEG 文件（a[download]；不支持 Blob URL 时退回 dataURL） */
  function saveImage(shot) {
    if (!shot || typeof document === 'undefined' || !document.createElement) return false;
    let href = '', revoke = false;
    if (shot.jpegBlob && root.URL && typeof root.URL.createObjectURL === 'function') {
      try { href = root.URL.createObjectURL(shot.jpegBlob); revoke = true; } catch (e) { href = ''; }
    }
    if (!href && shot.dataUrl) href = shot.dataUrl;
    if (!href) return false;
    const a = document.createElement('a');
    a.href = href; a.download = shot.filename || shotFilename();
    if (document.body && document.body.appendChild) document.body.appendChild(a);
    let ok = true;
    try { a.click(); } catch (e) { ok = false; }
    if (a.remove) a.remove(); else if (a.parentNode && a.parentNode.removeChild) a.parentNode.removeChild(a);
    if (revoke && root.URL.revokeObjectURL) setTimeout(() => { try { root.URL.revokeObjectURL(href); } catch (e) {} }, 1500);
    return ok;
  }

  function init() {
    const canvas = $('canvas'); if (!canvas) return;
    bindDrag(canvas);
    const wrap = canvas.parentElement || $('canvas-wrap');
    if (wrap) {
      wrap.addEventListener('dragover', (e) => { if (e.preventDefault) e.preventDefault(); if (e.dataTransfer) try { e.dataTransfer.dropEffect = 'copy'; } catch (err) {} });
      wrap.addEventListener('drop', (e) => {
        if (e.preventDefault) e.preventDefault();
        const ws = S.current(); if (!ws) return;
        let tplId = S.draggingTemplate;
        if (!tplId && e.dataTransfer && e.dataTransfer.getData) try { tplId = e.dataTransfer.getData('text/plain'); } catch (err) {}
        S.draggingTemplate = null; S.dragGhost = null;
        if (!tplId || !App.allTemplates()[tplId]) return;
        const rect = canvas.getBoundingClientRect();
        const p = screenToWorld(ws, e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height) || ws.camera.target;
        const place = App.model.templatePlacement(ws, tplId, p, 180);
        const made = App.model.makeComponent(ws, place.templateId, place.offset, place.scale);
        const c = Array.isArray(made) ? made.main : made;
        S.selection = { componentId: c.id, jointId: null, cylinderId: null, loadId: null };
        S.result = null; S.commit(); S.setTab('component');
        S.toast(Array.isArray(made) ? ('已添加组合「' + App.allTemplates()[tplId].name + '」。') : ('已添加「' + c.name + '」。')); render();
      });
    }
  }

  App.canvas = { view, cameraFor, sceneSize, fitView, resetView, fit, home, viewAlongAxis, pickTriadAxis,
    zoomLimits, clampZoom,
    isOriginJoint, canDragJoint, groupBlockedByOrigin,
    zoom, zoomBy, wheelZoom, render, scheduleRender,
    pickJoint, pickCylinder, pickEdge, screenToWorld, dragJoint, dragJointOnPlane, findSnapTarget,
    groupSnapshot, moveGroupSnapshot, jointInGroup, orbit, pan,
    snapshotSvg, shotFilename, captureImage, copyImage, saveImage, init, updateBar };
})(typeof window !== 'undefined' ? window : globalThis);
