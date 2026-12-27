/* model.js — 三维数据模型（空间刚体杆系）
 * 每个构件每个铰点拥有独立 6 自由度 X/Y/Z/RX/RY/RZ（true=自由）；任意多构件可共铰。
 * 构件外形采用"骨架连线"：相邻铰点连边，颜色标在线上，共铰点由多色环标识。
 */
(function (root) {
  'use strict';
  const App = (root.App = root.App || {});
  const V = App.vec3;

  let _seq = Date.now() % 100000;
  function uid(prefix) { _seq += 1; return (prefix || 'id') + '_' + _seq.toString(36) + Math.floor(Math.random() * 1296).toString(36); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function deepEqual(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

  /* 内置模板：按铰点数区分，默认在 XY 平面正多边形布置，z=0，用户可拖动改 z。
   * 常用 2–8 在启动时预建；更小编号之外的铰点数由 hingeTemplate(n) 按需生成（同一套几何规则）。 */
  const TEMPLATES = {};
  function buildHingeTemplate(n) {
    let pts, radius;
    if (n === 2) { pts = [[-1.2, 0, 0], [1.2, 0, 0]]; radius = 0.2; }
    else {
      radius = 0.12;
      const R = 1.05;
      pts = [];
      for (let i = 0; i < n; i++) {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
        pts.push([+(R * Math.cos(a)).toFixed(4), +(R * Math.sin(a)).toFixed(4), 0]);
      }
    }
    return {
      id: 'n' + n, name: n + '铰点', group: '按铰点数', builtin: true,
      hinges: pts, radii: pts.map(() => radius),
      desc: n + ' 个铰点的骨架构件；默认平面布置，铰点位置可任意拖动（含 z）。'
    };
  }
  for (let n = 2; n <= 8; n++) TEMPLATES['n' + n] = buildHingeTemplate(n);
  /* 按铰点数取模板（2–64）；未预建的编号按同一规则生成并登记，供放置与 templateDef 解析。 */
  function hingeTemplate(n) {
    const k = Math.floor(Number(n));
    if (!isFinite(k) || k < 2 || k > 64) return null;
    const id = 'n' + k;
    if (!TEMPLATES[id]) TEMPLATES[id] = buildHingeTemplate(k);
    return TEMPLATES[id];
  }

  function defaultDof() { return { x: true, y: true, z: true, rx: true, ry: true, rz: true }; }

  function makeJoint(ws, x, y, z) {
    const j = { id: uid('j'), x: x || 0, y: y || 0, z: z || 0, fixedX: false, fixedY: false, fixedZ: false };
    ws.joints.push(j);
    return j;
  }
  function jointPos(j) { return V.v(j.x || 0, j.y || 0, j.z || 0); }

  function templateDef(tpl) {
    if (tpl && typeof tpl === 'object' && Array.isArray(tpl.hinges)) return tpl;
    // 自定义模板经 App.allTemplates() 合并（内置 + 用户自定义），确保组合模板可被放置
    if (App.allTemplates) {
      const all = App.allTemplates();
      if (all && all[tpl]) return all[tpl];
    }
    if (TEMPLATES[tpl]) return TEMPLATES[tpl];
    const m = /^n(\d+)$/.exec(String(tpl == null ? '' : tpl));
    if (m) { const t = hingeTemplate(Number(m[1])); if (t) return t; }
    return TEMPLATES.n2;
  }
  function templateMetrics(t) {
    const def = templateDef(t);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    (def.hinges || []).forEach((p, i) => {
      const r = (def.radii && def.radii[i]) || 0;
      minX = Math.min(minX, p[0] - r); maxX = Math.max(maxX, p[0] + r);
      minY = Math.min(minY, p[1] - r); maxY = Math.max(maxY, p[1] + r);
      minZ = Math.min(minZ, (p[2] || 0) - r); maxZ = Math.max(maxZ, (p[2] || 0) + r);
    });
    if (!isFinite(minX)) return { cx: 0, cy: 0, cz: 0, extent: 1 };
    return {
      cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, cz: (minZ + maxZ) / 2,
      extent: Math.max(maxX - minX, maxY - minY, maxZ - minZ, 1e-9)
    };
  }
  function templatePlacement(ws, tpl, worldCenter, targetPx) {
    const t = templateDef(tpl);
    const m = templateMetrics(t);
    let pxPerUnit = 90;
    try { if (App.canvas && App.canvas.view) pxPerUnit = App.canvas.view(ws).scale || 90; } catch (e) { pxPerUnit = 90; }
    const target = targetPx || 180;
    const factor = Math.max(0.1, Math.min(100, target / Math.max(1e-9, m.extent * pxPerUnit)));
    return {
      templateId: t.id, template: t, scale: factor,
      offset: { x: worldCenter.x - m.cx * factor, y: worldCenter.y - m.cy * factor, z: (worldCenter.z || 0) - m.cz * factor },
      center: worldCenter, extent: m.extent
    };
  }

  /* 用单个构件定义创建构件；part 可为模板本体或 composite 模板中的子构件定义。 */
  function makeComponentFromPart(ws, part, t, f, off, colorIdx, name) {
    const hinges = (part.hinges || []).map((p, i) => {
      const j = makeJoint(ws, p[0] * f + off.x, p[1] * f + off.y, (p[2] || 0) * f + (off.z || 0));
      return { id: uid('h'), jointId: j.id, radius: ((part.radii && part.radii[i]) || 0.2) * f, dof: defaultDof(), manualEdited: false };
    });
    const c = {
      id: uid('c'), name: name || part.name || t.name, templateId: t.id,
      hinges, bodyMass: null, com: null, extraMasses: [],
      coordLocked: false, E: null, A: null,
      color: part.color || componentColor(colorIdx)
    };
    ws.components.push(c);
    return c;
  }

  function makeComponent(ws, templateId, offset, scale) {
    const t = templateDef(templateId);
    const f = (scale && isFinite(scale) && scale > 0) ? scale : 1;
    const off = offset || { x: 0, y: 0, z: 0 };
    // 组合模板：一次放置多个子构件，返回主构件（其余已加入工作区）
    if (t.parts && t.parts.length) {
      const created = t.parts.map((part, i) => makeComponentFromPart(ws, part, t, f, off, ws.components.length, part.name || (t.name + ' ' + (i + 1))));
      created.main = created[0];
      created.all = created;
      return created; // 数组，带 main/all 别名
    }
    return makeComponentFromPart(ws, t, t, f, off, ws.components.length, t.name);
  }

  /* 工作区最小构件的骨架边长（世界单位），用于铰点球半径自适应（问题3）。 */
  function minSkeletonEdge(ws) {
    let min = Infinity;
    (ws.components || []).forEach((c) => {
      skeletonEdges(c).forEach(([a, b]) => {
        const L = distanceJoints(ws, a, b);
        if (L > 1e-9) min = Math.min(min, L);
      });
    });
    return isFinite(min) ? min : null;
  }

  /* 铰点球半径（屏幕像素）：随工作区最小构件尺寸与相机缩放自适应。
   * 保证不超过最小构件边长的一半（不遮挡构件）；构件在屏幕上过小时返回 null（改画点）。 */
  function jointBallRadius(ws, cam) {
    const minEdge = minSkeletonEdge(ws);
    if (minEdge == null) return 8; // 空工作区/无骨架边用默认
    const scale = (cam && cam.scale) || 90;
    const edgePx = minEdge * scale;
    if (edgePx < 8) return null;       // 最小构件已看不清 → 关闭球，画点
    // 默认球半径减半（原 3–9px → 2–4.5px），仍不超过最小构件边长的 28%×0.5，保证不遮挡
    return Math.max(2, Math.min(4.5, edgePx * 0.14));
  }

  const PALETTE = ['#2E6FB7', '#E07A1F', '#3F9C61', '#C8453F', '#3AA6A0', '#845BA8', '#D9668C', '#8A6A44'];
  function componentColor(i) { return PALETTE[i % PALETTE.length]; }

  function makeCylinder(ws, jointA, jointB, overrides) {
    const L = distanceJoints(ws, jointA, jointB);
    const cyl = {
      id: uid('cy'), name: '二力杆 ' + (ws.cylinders.length + 1),
      jointA, jointB, role: 'unknown', givenForce: 0,
      tensionLimit: null, compressionLimit: null,
      E: null, A: null, initialLength: L, color: '#444'
    };
    Object.assign(cyl, overrides || {});
    ws.cylinders.push(cyl);
    return cyl;
  }

  /* 外力作用点：优先铰点中心；否则边 edge=[idA,idB] 上参数 t；否则显式 point。 */
  function makeLoad(ws, componentId, opts) {
    const o = opts || {};
    const ld = {
      id: uid('ld'), componentId,
      jointId: o.jointId || null,
      edge: o.edge ? [o.edge[0], o.edge[1]] : null,
      t: o.t === undefined ? 0.5 : o.t,
      point: o.point ? { x: o.point.x, y: o.point.y, z: o.point.z || 0 } : null,
      fx: o.fx || 0, fy: o.fy || 0, fz: o.fz || 0,
      name: '外力 ' + (ws.loads.length + 1)
    };
    ws.loads.push(ld);
    return ld;
  }
  function loadPoint(ws, ld) {
    if (!ld) return null;
    const c = componentById(ws, ld.componentId);
    if (!c) return null;
    if (ld.jointId) {
      const j = jointById(ws, ld.jointId);
      if (j && c.hinges.some((h) => h.jointId === ld.jointId)) return jointPos(j);
    }
    if (ld.edge && ld.edge.length === 2) {
      const a = jointById(ws, ld.edge[0]), b = jointById(ws, ld.edge[1]);
      if (a && b && c.hinges.some((h) => h.jointId === ld.edge[0]) && c.hinges.some((h) => h.jointId === ld.edge[1])) {
        return V.lerp(jointPos(a), jointPos(b), Math.max(0, Math.min(1, ld.t)));
      }
    }
    if (ld.point) return V.v(ld.point.x, ld.point.y, ld.point.z || 0);
    return null;
  }

  /* 骨架连线：n=2 画 1 条边，n>=3 画 n 条边（首尾成环）。返回 [[jointIdA,jointIdB],...] */
  function skeletonEdges(c) {
    const ids = (c.hinges || []).map((h) => h.jointId);
    const n = ids.length;
    if (n < 2) return [];
    if (n === 2) return [[ids[0], ids[1]]];
    const edges = [];
    for (let i = 0; i < n; i++) edges.push([ids[i], ids[(i + 1) % n]]);
    return edges;
  }

  function makeWorkspace(name, unitSystemId) {
    const us = unitSystemId || 'kg_m_s_N'; // 默认国际标准单位：m, kg, s, N
    // 相机缩放：100% = 90 px/m（mm 制按物理长度归一换算为 0.09 px/mm），带缩放方案标记供旧数据迁移
    const sys = (App.units && App.units.get) ? App.units.get(us) : null;
    const base = 90 * ((sys && sys.lengthInMeters) || 1);
    return {
      id: uid('ws'), name: name || '工作区 1', unitSystemId: us, dimension: 3,
      gravity: { gMeters: 9.80665, enabled: true, dirMode: 'components', dir: { x: 0, y: 0, z: -1 }, angles: { x: 90, y: 90, z: 180 } },
      globalOrigin: null,
      joints: [], components: [], componentGroups: [], cylinders: [], loads: [],
      camera: { yaw: 55, pitch: 28, distance: 20, target: { x: 0, y: 0, z: 0 }, scale: base, zoomScheme: (App.vec3 && App.vec3.ZOOM_SCHEME) || 2 }
    };
  }

  function jointById(ws, id) { return ws.joints.find((j) => j.id === id) || null; }
  function componentById(ws, id) { return ws.components.find((c) => c.id === id) || null; }
  function cylinderById(ws, id) { return ws.cylinders.find((c) => c.id === id) || null; }
  function distanceJoints(ws, a, b) {
    const A = jointById(ws, a), B = jointById(ws, b);
    return A && B ? V.dist(jointPos(A), jointPos(B)) : 0;
  }
  function membersOfJoint(ws, jointId) {
    const out = [];
    ws.components.forEach((c) => c.hinges.forEach((h, i) => { if (h.jointId === jointId) out.push({ componentId: c.id, hingeIndex: i, hinge: h }); }));
    return out;
  }

  /* 共用铰点（共铰）的自由度是节点级状态：任一成员锁定对应自由度（或铰点自身固定）即该轴受约束，
   * 只有全部成员都自由时才显示为自由。返回铰点实际生效的 6 自由度（true=自由，false=约束）；
   * 面板显示、画布自由度图标与求解约束均以此为准。 */
  function jointDof(ws, jointId) {
    const st = defaultDof();
    const j = jointById(ws, jointId);
    if (!j) return st;
    const members = membersOfJoint(ws, jointId);
    ['x', 'y', 'z', 'rx', 'ry', 'rz'].forEach((d) => {
      const fixed = (d === 'x' && j.fixedX) || (d === 'y' && j.fixedY) || (d === 'z' && j.fixedZ);
      st[d] = !fixed && members.every((m) => !m.hinge.dof || m.hinge.dof[d] !== false);
    });
    return st;
  }

  /* 写入共用铰点某自由度：同步该铰点全部成员的铰点（解锁平移轴时一并清除铰点固定位），
   * 保证面板锁按钮、画布自由度图标与求解约束三者一致。返回写入后的状态（true=自由）。 */
  function setJointDof(ws, jointId, ax, free) {
    const j = jointById(ws, jointId);
    if (!j) return null;
    const val = !!free;
    if (val) {
      if (ax === 'x') j.fixedX = false;
      else if (ax === 'y') j.fixedY = false;
      else if (ax === 'z') j.fixedZ = false;
    }
    membersOfJoint(ws, jointId).forEach((m) => {
      const h = m.hinge;
      h.dof = h.dof || defaultDof();
      h.dof[ax] = val;
      h.manualEdited = true;
    });
    return val;
  }

  function mergeJoints(ws, fromId, toId) {
    if (fromId === toId) return false;
    ws.components.forEach((c) => c.hinges.forEach((h) => { if (h.jointId === fromId) h.jointId = toId; }));
    ws.cylinders.forEach((cy) => {
      if (cy.jointA === fromId) cy.jointA = toId;
      if (cy.jointB === fromId) cy.jointB = toId;
    });
    ws.components.forEach((c) => (c.extraMasses || []).forEach((m) => { if (m.jointId === fromId) m.jointId = toId; }));
    (ws.loads || []).forEach((ld) => {
      if (ld.jointId === fromId) ld.jointId = toId;
      if (ld.edge) ld.edge = ld.edge.map((x) => (x === fromId ? toId : x));
    });
    if (ws.globalOrigin && ws.globalOrigin.jointId === fromId) ws.globalOrigin.jointId = toId;
    ws.joints = ws.joints.filter((j) => j.id !== fromId);
    // 合并共铰后按「任一成员锁定即锁定」统一各成员铰点自由度，避免同铰点不同成员标记不一致
    const members = membersOfJoint(ws, toId);
    if (members.length > 1) {
      const eff = defaultDof();
      ['x', 'y', 'z', 'rx', 'ry', 'rz'].forEach((d) => {
        eff[d] = !members.some((m) => m.hinge.dof && m.hinge.dof[d] === false);
      });
      members.forEach((m) => { m.hinge.dof = Object.assign({}, m.hinge.dof || {}, eff); });
    }
    return true;
  }

  /* 解除铰接（拆分共铰点）：保留原铰点及连接它的二力杆/外力/锚点约束归第一个构件成员，
   * 其余构件成员在同一坐标处各获得一个独立铰点（不继承固定约束），从而可分别拖动。 */
  function splitJoint(ws, jointId) {
    const j = jointById(ws, jointId);
    if (!j) return { ok: false, reason: '铰点不存在。' };
    const members = membersOfJoint(ws, jointId);
    if (members.length <= 1) return { ok: false, reason: '该铰点未与其他构件共铰，无需解除。' };
    const created = [];
    members.slice(1).forEach((m) => {
      const c = componentById(ws, m.componentId);
      const hinge = c && c.hinges[m.hingeIndex];
      if (!hinge) return;
      const nj = { id: uid('j'), x: j.x, y: j.y, z: j.z || 0, fixedX: false, fixedY: false, fixedZ: false };
      ws.joints.push(nj);
      hinge.jointId = nj.id;
      hinge.manualEdited = true;
      // 归属该构件的附加质量点 / 外力若原本挂在此铰点，随该构件迁移到新铰点
      (c.extraMasses || []).forEach((mm) => { if (mm.jointId === jointId) mm.jointId = nj.id; });
      (ws.loads || []).forEach((ld) => { if (ld.componentId === c.id && ld.jointId === jointId) ld.jointId = nj.id; });
      created.push(nj.id);
    });
    if (!created.length) return { ok: false, reason: '该铰点未与其他构件共铰，无需解除。' };
    return { ok: true, created, count: members.length };
  }

  /* ---- 构件组合体（工作区构件栏：拖构件到另一构件上组成组合体；仅组织关系，不影响力学） ---- */
  function ensureGroups(ws) {
    if (!Array.isArray(ws.componentGroups)) ws.componentGroups = [];
    const valid = new Set((ws.components || []).map((c) => c.id));
    ws.componentGroups.forEach((g) => {
      if (!g.id) g.id = uid('g');
      if (!g.name) g.name = '组合体';
      if (!Array.isArray(g.componentIds)) g.componentIds = [];
      g.componentIds = g.componentIds.filter((id) => valid.has(id));
      if (g.collapsed === undefined) g.collapsed = true;
    });
    // 同一构件只保留在一个组合中；不足 2 个成员的组合自动解散（原地修改数组，避免外部引用失效）
    const seen = new Set();
    const kept = [];
    ws.componentGroups.forEach((g) => {
      g.componentIds = g.componentIds.filter((id) => { if (seen.has(id)) return false; seen.add(id); return true; });
      if (g.componentIds.length >= 2) kept.push(g);
    });
    ws.componentGroups.length = 0;
    kept.forEach((g) => ws.componentGroups.push(g));
    return ws.componentGroups;
  }
  function groupOfComponent(ws, componentId) {
    return ensureGroups(ws).find((g) => g.componentIds.includes(componentId)) || null;
  }
  function syncGroupOrder(ws) {
    const idx = {};
    ws.components.forEach((c, i) => { idx[c.id] = i; });
    ensureGroups(ws).forEach((g) => g.componentIds.sort((a, b) => (idx[a] == null ? 0 : idx[a]) - (idx[b] == null ? 0 : idx[b])));
  }
  function nextGroupName(ws) {
    const used = new Set(ensureGroups(ws).map((g) => g.name));
    let n = 1;
    while (used.has('组合体 ' + n)) n++;
    return '组合体 ' + n;
  }
  /* 拖动构件 fromCid 到构件 toCid 身上 → 组成/并入组合体 */
  function groupComponents(ws, fromCid, toCid) {
    if (!fromCid || !toCid || fromCid === toCid) return null;
    if (!componentById(ws, fromCid) || !componentById(ws, toCid)) return null;
    const groups = ensureGroups(ws);
    const gf = groupOfComponent(ws, fromCid), gt = groupOfComponent(ws, toCid);
    if (gf && gt && gf.id === gt.id) return null;
    let g;
    if (gf && !gt) { gf.componentIds.push(toCid); g = gf; }
    else if (!gf && gt) { gt.componentIds.push(fromCid); g = gt; }
    else if (gf && gt) {
      gt.componentIds.forEach((id) => { if (!gf.componentIds.includes(id)) gf.componentIds.push(id); });
      ws.componentGroups = groups.filter((x) => x.id !== gt.id);
      g = gf;
    } else {
      g = { id: uid('g'), name: nextGroupName(ws), componentIds: [fromCid, toCid], collapsed: true };
      groups.push(g);
    }
    syncGroupOrder(ws);
    return g;
  }
  function ungroupComponents(ws, groupId) {
    const groups = ensureGroups(ws);
    const i = groups.findIndex((g) => g.id === groupId);
    if (i < 0) return false;
    groups.splice(i, 1);
    return true;
  }
  function toggleGroupCollapsed(ws, groupId) {
    const g = ensureGroups(ws).find((x) => x.id === groupId);
    if (!g) return null;
    g.collapsed = !g.collapsed;
    return g;
  }
  /* 调整构件顺序：把 fromId 移到 toId 之前（after=false）或之后（after=true）。
   * 若 from 原属于某组合而目标不在同一组合，则从原组合移出（组合不足 2 个自动解散）。 */
  function reorderComponent(ws, fromId, toId, after) {
    if (!fromId || !toId || fromId === toId) return false;
    const arr = ws.components || [];
    const fi = arr.findIndex((c) => c.id === fromId);
    const ti = arr.findIndex((c) => c.id === toId);
    if (fi < 0 || ti < 0) return false;
    const [moved] = arr.splice(fi, 1);
    let idx = arr.findIndex((c) => c.id === toId);
    if (idx < 0) idx = arr.length;
    arr.splice(after ? idx + 1 : idx, 0, moved);
    const gf = groupOfComponent(ws, fromId), gt = groupOfComponent(ws, toId);
    if (gf && (!gt || gt.id !== gf.id)) {
      gf.componentIds = gf.componentIds.filter((id) => id !== fromId);
      if (gf.componentIds.length < 2) ws.componentGroups = ws.componentGroups.filter((g) => g.id !== gf.id);
    }
    syncGroupOrder(ws);
    return true;
  }
  /* 调整组合体整块顺序：把 groupId 的全部成员移到目标（构件或另一组合体）之前/之后 */
  function reorderGroup(ws, groupId, targetKind, targetId, after) {
    const groups = ensureGroups(ws);
    const g = groups.find((x) => x.id === groupId);
    if (!g) return false;
    let targetCid = null;
    if (targetKind === 'component') targetCid = targetId;
    else {
      const tg = groups.find((x) => x.id === targetId);
      if (!tg || tg.id === g.id) return false;
      targetCid = tg.componentIds[0];
    }
    if (!targetCid || g.componentIds.includes(targetCid)) return false;
    if (!componentById(ws, targetCid)) return false;
    const ids = g.componentIds.slice();
    const moving = ids.map((id) => componentById(ws, id)).filter(Boolean);
    if (moving.length !== ids.length) return false;
    ws.components = ws.components.filter((c) => !ids.includes(c.id));
    let ti = ws.components.findIndex((c) => c.id === targetCid);
    if (ti < 0) ti = ws.components.length;
    const insertAt = after ? ti + 1 : ti;
    ws.components.splice(insertAt, 0, ...moving);
    syncGroupOrder(ws);
    return true;
  }

  function uniqueCopyName(base, used) {
    const b = String(base || '构件').replace(/\s*副本(?:\s+\d+)?$/, '').trim() || '构件';
    let name = b + ' 副本';
    let n = 2;
    while (used.has(name)) name = b + ' 副本 ' + (n++);
    used.add(name);
    return name;
  }
  /* 复制构件：深拷贝构件与其铰点（新 id），按 (dx,dy,dz) 偏移，连带复制挂在其上的外力。
   * opts.jointMap 可传入共享映射以保留被复制组内的共铰关系；opts.offset 覆盖默认偏移。 */
  function duplicateComponent(ws, componentId, opts) {
    opts = opts || {};
    const src = componentById(ws, componentId);
    if (!src) return null;
    let dx = 0.2, dy = 0.2, dz = 0;
    if (opts.offset) { dx = opts.offset.dx || 0; dy = opts.offset.dy || 0; dz = opts.offset.dz || 0; }
    else {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
      (src.hinges || []).forEach((h) => { const j = jointById(ws, h.jointId); if (!j) return;
        minX = Math.min(minX, j.x); maxX = Math.max(maxX, j.x); minY = Math.min(minY, j.y); maxY = Math.max(maxY, j.y);
        minZ = Math.min(minZ, j.z || 0); maxZ = Math.max(maxZ, j.z || 0); });
      const span = isFinite(minX) ? Math.max(maxX - minX, maxY - minY, maxZ - minZ, 1e-6) : 1;
      dx = Math.max(0.2, span * 0.15); dy = Math.max(0.2, span * 0.15); dz = 0;
    }
    const jointMap = opts.jointMap || {};
    const c = clone(src);
    c.id = uid('c');
    c.name = uniqueCopyName(src.name, new Set((ws.components || []).map((x) => x.name)));
    (c.hinges || []).forEach((h) => {
      if (h.id) h.id = uid('h');
      const oldJid = h.jointId;
      if (!oldJid) return;
      if (jointMap[oldJid]) { h.jointId = jointMap[oldJid]; return; }
      const j = jointById(ws, oldJid);
      if (!j) return;
      const nj = clone(j);
      nj.id = uid('j');
      nj.x += dx; nj.y += dy; nj.z = (nj.z || 0) + dz;
      ws.joints.push(nj);
      jointMap[oldJid] = nj.id;
      h.jointId = nj.id;
    });
    (c.extraMasses || []).forEach((m) => { if (m.jointId && jointMap[m.jointId]) m.jointId = jointMap[m.jointId]; });
    if (c.com) c.com = { x: c.com.x + dx, y: c.com.y + dy, z: (c.com.z || 0) + dz };
    c.color = componentColor((ws.components || []).length);
    ws.components.push(c);
    (ws.loads || []).forEach((ld) => {
      if (ld.componentId !== componentId) return;
      const nl = clone(ld);
      nl.id = uid('ld');
      nl.componentId = c.id;
      if (ld.jointId && jointMap[ld.jointId]) nl.jointId = jointMap[ld.jointId];
      if (Array.isArray(ld.edge)) nl.edge = ld.edge.map((x) => jointMap[x] || x);
      if (nl.point) nl.point = { x: nl.point.x + dx, y: nl.point.y + dy, z: (nl.point.z || 0) + dz };
      ws.loads.push(nl);
    });
    const g = groupOfComponent(ws, componentId);
    if (g && !g.componentIds.includes(c.id)) g.componentIds.push(c.id);
    syncGroupOrder(ws);
    return c;
  }
  /* 复制组件（组合体）：以同一偏移复制全部成员，保留组内共铰关系 */
  function duplicateGroup(ws, groupId) {
    const groups = ensureGroups(ws);
    const g = groups.find((x) => x.id === groupId);
    if (!g) return null;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    g.componentIds.forEach((cid) => { const c = componentById(ws, cid); if (!c) return;
      (c.hinges || []).forEach((h) => { const j = jointById(ws, h.jointId); if (!j) return;
        minX = Math.min(minX, j.x); maxX = Math.max(maxX, j.x); minY = Math.min(minY, j.y); maxY = Math.max(maxY, j.y);
        minZ = Math.min(minZ, j.z || 0); maxZ = Math.max(maxZ, j.z || 0); }); });
    const span = isFinite(minX) ? Math.max(maxX - minX, maxY - minY, maxZ - minZ, 1e-6) : 1;
    const offset = { dx: Math.max(0.2, span * 0.15), dy: Math.max(0.2, span * 0.15), dz: 0 };
    const jointMap = {};
    const newIds = [];
    g.componentIds.slice().forEach((cid) => {
      const nc = duplicateComponent(ws, cid, { offset, jointMap });
      if (nc) newIds.push(nc.id);
    });
    // duplicateComponent 会把新构件挂在原组里，这里移出并放入新组
    g.componentIds = g.componentIds.filter((id) => !newIds.includes(id));
    const ng = { id: uid('g'), name: uniqueCopyName(g.name, new Set(groups.map((x) => x.name))), componentIds: newIds, collapsed: !!g.collapsed };
    groups.push(ng);
    syncGroupOrder(ws);
    return ng;
  }

  function isAnchor(ws, jointId) { return !!jointById(ws, jointId) && membersOfJoint(ws, jointId).length === 0; }
  function jointUsedByCylinder(ws, jointId) { return ws.cylinders.some((cy) => cy.jointA === jointId || cy.jointB === jointId); }

  function removeAnchor(ws, jointId) {
    const j = jointById(ws, jointId);
    if (!j || membersOfJoint(ws, jointId).length) return { ok: false, reason: '该铰点属于构件，不能作为锚点删除。' };
    let cylindersRemoved = 0;
    ws.cylinders = ws.cylinders.filter((cy) => {
      if (cy.jointA === jointId || cy.jointB === jointId) { cylindersRemoved++; return false; }
      return true;
    });
    let massesDetached = 0;
    ws.components.forEach((c) => (c.extraMasses || []).forEach((m) => {
      if (m.jointId === jointId) { m.jointId = ''; m.x = j.x; m.y = j.y; m.z = j.z || 0; massesDetached++; }
    }));
    if (ws.globalOrigin && ws.globalOrigin.jointId === jointId) ws.globalOrigin = null;
    ws.joints = ws.joints.filter((o) => o.id !== jointId);
    return { ok: true, cylindersRemoved, massesDetached };
  }

  function removeCylinder(ws, cylinderId) {
    const cy = cylinderById(ws, cylinderId);
    if (!cy) return { ok: false, reason: '二力杆不存在。' };
    const ends = [cy.jointA, cy.jointB];
    ws.cylinders = ws.cylinders.filter((x) => x.id !== cylinderId);
    const anchorsRemoved = [];
    ends.forEach((jid) => {
      if (isAnchor(ws, jid) && !jointUsedByCylinder(ws, jid)) {
        if (removeAnchor(ws, jid).ok) anchorsRemoved.push(jid);
      }
    });
    return { ok: true, cylinder: cy, anchorsRemoved };
  }

  function removeComponent(ws, componentId) {
    const c = componentById(ws, componentId);
    if (!c) return { ok: false, reason: '构件不存在。' };
    const ownJoints = c.hinges.map((h) => h.jointId);
    ws.components = ws.components.filter((x) => x.id !== componentId);
    const doomedCyls = ws.cylinders.filter((cy) => ownJoints.includes(cy.jointA) || ownJoints.includes(cy.jointB));
    const doomedIds = doomedCyls.map((cy) => cy.id);
    const anchorCandidates = [];
    doomedCyls.forEach((cy) => [cy.jointA, cy.jointB].forEach((jid) => { if (!ownJoints.includes(jid)) anchorCandidates.push(jid); }));
    ws.cylinders = ws.cylinders.filter((cy) => !doomedIds.includes(cy.id));
    const anchorsRemoved = [];
    [...new Set(anchorCandidates.concat(ownJoints))].forEach((jid) => {
      if (isAnchor(ws, jid) && !jointUsedByCylinder(ws, jid)) {
        if (removeAnchor(ws, jid).ok) anchorsRemoved.push(jid);
      }
    });
    return { ok: true, component: c, cylindersRemoved: doomedIds.length, anchorsRemoved };
  }

  function removeHinge(ws, jointId) {
    const j = jointById(ws, jointId);
    if (!j) return { ok: false, reason: '铰点不存在。' };
    let removedHinges = 0, removedComponents = 0;
    const doomedComponents = [];
    ws.components.forEach((c) => {
      const before = c.hinges.length;
      c.hinges = c.hinges.filter((h) => h.jointId !== jointId);
      const cut = before - c.hinges.length;
      if (!cut) return;
      removedHinges += cut;
      if (!c.hinges.length) { removedComponents++; doomedComponents.push(c.id); }
    });
    if (doomedComponents.length) {
      ws.components = ws.components.filter((c) => !doomedComponents.includes(c.id));
      ws.loads = ws.loads.filter((ld) => !doomedComponents.includes(ld.componentId));
    }
    ws.components.forEach((c) => (c.extraMasses || []).forEach((m) => {
      if (m.jointId === jointId) { m.jointId = ''; m.x = j.x; m.y = j.y; m.z = j.z || 0; }
    }));
    let cylindersRemoved = 0;
    ws.cylinders = ws.cylinders.filter((cy) => {
      if (cy.jointA === jointId || cy.jointB === jointId) { cylindersRemoved++; return false; }
      return true;
    });
    let loadsRemoved = 0;
    ws.loads = ws.loads.filter((ld) => {
      if (ld.jointId === jointId) { loadsRemoved++; return false; }
      if (ld.edge) { ld.edge = ld.edge.filter((x) => x !== jointId); if (ld.edge.length < 2) ld.edge = null; }
      return true;
    });
    const wasOrigin = !!(ws.globalOrigin && ws.globalOrigin.jointId === jointId);
    if (wasOrigin) ws.globalOrigin = null;
    ws.joints = ws.joints.filter((o) => o.id !== jointId);
    return { ok: true, removedHinges, removedComponents, cylindersRemoved, loadsRemoved, wasOrigin };
  }

  function translateWorkspace(ws, dx, dy, dz) {
    if (!ws || (!dx && !dy && !dz)) return;
    ws.joints.forEach((j) => { j.x += dx; j.y += dy; j.z = (j.z || 0) + (dz || 0); });
    (ws.components || []).forEach((c) => {
      if (c.com) { c.com.x += dx; c.com.y += dy; c.com.z = (c.com.z || 0) + (dz || 0); }
      (c.extraMasses || []).forEach((m) => { if (!m.jointId) { m.x = (m.x || 0) + dx; m.y = (m.y || 0) + dy; m.z = (m.z || 0) + (dz || 0); } });
    });
    (ws.loads || []).forEach((ld) => { if (ld.point) { ld.point.x += dx; ld.point.y += dy; ld.point.z = (ld.point.z || 0) + (dz || 0); } });
    if (ws.camera && ws.camera.target) {
      ws.camera.target.x -= dx; ws.camera.target.y += dy; ws.camera.target.z = (ws.camera.target.z || 0) + (dz || 0);
    }
  }

  function setGlobalOrigin(ws, jointId) {
    const j = jointById(ws, jointId);
    if (!j) return null;
    const dx = -j.x, dy = -j.y, dz = -(j.z || 0);
    translateWorkspace(ws, dx, dy, dz);
    ws.globalOrigin = { jointId };
    return { dx, dy, dz };
  }
  function normalizeOrigin(ws) {
    if (!ws || !ws.globalOrigin || !ws.globalOrigin.jointId) return null;
    const j = jointById(ws, ws.globalOrigin.jointId);
    if (!j) { ws.globalOrigin = null; return null; }
    if (Math.abs(j.x) < 1e-9 && Math.abs(j.y) < 1e-9 && Math.abs(j.z || 0) < 1e-9) return null;
    const dx = -j.x, dy = -j.y, dz = -(j.z || 0);
    translateWorkspace(ws, dx, dy, dz);
    return { dx, dy, dz };
  }

  function jointNumbering(ws) {
    const numbers = {}, owners = {};
    let n = 0;
    (ws.components || []).forEach((c) => (c.hinges || []).forEach((h, hi) => {
      const jid = h && h.jointId;
      if (!jid) return;
      if (numbers[jid] == null) { numbers[jid] = ++n; owners[jid] = { componentId: c.id, hingeId: h.id, hingeIndex: hi }; }
    }));
    (ws.joints || []).forEach((j) => { if (j && numbers[j.id] == null) numbers[j.id] = ++n; });
    return { numbers, owners };
  }
  function jointNumbers(ws) { return jointNumbering(ws).numbers; }

  function effectiveMass(ws, c, gMeters) {
    const sys = App.units.get(ws.unitSystemId);
    let total = 0; let cx = 0, cy = 0, cz = 0;
    const hinges = c.hinges.map((h) => jointById(ws, h.jointId)).filter(Boolean);
    const center = hinges.length
      ? V.v(hinges.reduce((s, p) => s + p.x, 0) / hinges.length,
            hinges.reduce((s, p) => s + p.y, 0) / hinges.length,
            hinges.reduce((s, p) => s + (p.z || 0), 0) / hinges.length)
      : V.v(0, 0, 0);
    const com = c.com ? V.v(c.com.x, c.com.y, c.com.z || 0) : center;
    const add = (m, p) => { total += m; cx += m * p.x; cy += m * p.y; cz += m * (p.z || 0); };
    if (c.bodyMass != null && c.bodyMass > 0) add(c.bodyMass, com);
    (c.extraMasses || []).forEach((m) => {
      const p = m.jointId ? jointById(ws, m.jointId) : V.v(m.x || 0, m.y || 0, m.z || 0);
      if (p && m.mass > 0) add(m.mass, jointById(ws, m.jointId) ? jointPos(p) : p);
    });
    const cg = total > 0 ? V.v(cx / total, cy / total, cz / total) : center;
    const F = App.units.weightForce(sys, total, gMeters === undefined ? ws.gravity.gMeters : gMeters);
    return { totalMass: total, com: cg, force: F };
  }

  App.model = {
    uid, clone, deepEqual, TEMPLATES, hingeTemplate, defaultDof, makeJoint, jointPos, makeComponent, makeComponentFromPart,
    templateDef, templateMetrics, templatePlacement, minSkeletonEdge, jointBallRadius,
    makeCylinder, makeLoad, loadPoint, skeletonEdges, makeWorkspace, jointById, componentById, cylinderById, distanceJoints,
    membersOfJoint, jointDof, setJointDof, mergeJoints, splitJoint, removeAnchor, removeCylinder, removeComponent, removeHinge, isAnchor, jointUsedByCylinder,
    ensureGroups, groupOfComponent, groupComponents, ungroupComponents, toggleGroupCollapsed,
    reorderComponent, reorderGroup, syncGroupOrder, nextGroupName, duplicateComponent, duplicateGroup,
    effectiveMass, componentColor, PALETTE, translateWorkspace, setGlobalOrigin, normalizeOrigin, jointNumbering, jointNumbers
  };
})(typeof window !== 'undefined' ? window : globalThis);
