/* render3d.js — 三维场景 SVG 生成（纯函数，不依赖 DOM API）
 * 输入工作区 + 相机 + 选项，输出 SVG 片段字符串。
 * 辨认方案：骨架连线按构件色、铰点球中性色、共铰点多色环、悬停高亮、6 自由度图标只显自由项。
 */
(function (root) {
  'use strict';
  const App = (root.App = root.App || {});
  const V = App.vec3;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function f2(n) { return (Math.round(n * 100) / 100).toFixed(2); }

  /* 生成完整 SVG 内容（不含外层 <svg> 标签）。
   * opts: {width,height,selectedComp,selectedJoint,hoverComp,hoverJoint,
   *        showDof:'always'|'select'|'hover'|'none', showGrid:bool, showLabels:bool} */
  function renderScene(ws, cam, opts) {
    opts = opts || {};
    const width = opts.width || 1000, height = opts.height || 700;
    // 主题：夜间模式（opts.dark）提高对比度；白天模式输出与原先完全一致
    const dark = !!opts.dark;
    const halo = dark ? '#0b1118' : '#fff';
    const ink = dark ? '#e2e8f0' : '#334155';
    const bgCol = dark ? '#151b24' : '#eef1f6';
    const axisCol = (a) => dark ? (a === 'x' ? '#f87171' : a === 'y' ? '#34d399' : '#60a5fa')
      : (a === 'x' ? '#dc2626' : a === 'y' ? '#059669' : '#2563eb');
    const cam2 = Object.assign({}, cam, { screenCx: width / 2, screenCy: height / 2 });
    let h = '';

    // 定义：球形渐变、三轴箭头、回转箭头
    h += '<defs>';
    h += '<radialGradient id="sph" cx="35%" cy="30%" r="70%"><stop offset="0%" stop-color="#ffffff"/><stop offset="45%" stop-color="#dfe6ef"/><stop offset="100%" stop-color="#9aa7b8"/></radialGradient>';
    h += '<radialGradient id="sphFix" cx="35%" cy="30%" r="70%"><stop offset="0%" stop-color="#fef3c7"/><stop offset="55%" stop-color="#f2c14e"/><stop offset="100%" stop-color="#a16207"/></radialGradient>';
    ['x', 'y', 'z'].forEach((axis) => {
      h += `<marker id="ar_${axis}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="${axisCol(axis)}"/></marker>`;
    });
    // 左下角全局坐标系方向标投影阴影：把参考系从几何线条中“托”出来，减少重叠时的深度误读
    h += `<filter id="triadShadow" x="-40%" y="-40%" width="180%" height="180%" color-interpolation-filters="sRGB"><feDropShadow dx="0" dy="1.4" stdDeviation="1.6" flood-color="#000000" flood-opacity="${dark ? 0.55 : 0.32}"/></filter>`;
    h += '</defs>';

    // 背景与视口
    h += `<rect x="0" y="0" width="${width}" height="${height}" fill="${bgCol}" data-bg="1"/>`;

    const numbers = App.model.jointNumbers(ws);
    const circled = (n) => (n >= 1 && n <= 20 ? String.fromCharCode(0x2460 + n - 1) : '(' + n + ')');
    const jointPos = {};
    ws.joints.forEach((j) => { jointPos[j.id] = V.v(j.x, j.y, j.z || 0); });

    // 全局坐标系三轴改为视口左下角固定方向标（见文末 triadLayout / 叠加层生成），不再随世界原点投影

    // 收集可绘制元素并按深度排序（画家算法：远的先画）
    const items = [];
    const focus = opts.selectedComp || opts.hoverComp || null;
    function opacity(compId) {
      if (!focus) return 1;
      return compId === focus ? 1 : 0.15;
    }

    // 骨架连线
    ws.components.forEach((c) => {
      const ccol = dark ? lightenHex(c.color, 0.34) : c.color;
      const edges = App.model.skeletonEdges(c);
      edges.forEach(([a, b]) => {
        const pa = jointPos[a], pb = jointPos[b];
        if (!pa || !pb) return;
        const sa = V.project(pa, cam2), sb = V.project(pb, cam2);
        const depth = (sa.depth + sb.depth) / 2;
        items.push({
          depth, order: 0,
          svg: `<line x1="${f2(sa.x)}" y1="${f2(sa.y)}" x2="${f2(sb.x)}" y2="${f2(sb.y)}" stroke="${ccol}" stroke-width="${focus === c.id ? 3.2 : 2}" stroke-opacity="${opacity(c.id)}" stroke-linecap="round" data-comp="${esc(c.id)}"/>`
        });
      });
      // 构件标签放在形心
      if (opts.showLabels !== false && c.hinges.length) {
        const cen = c.hinges.reduce((acc, h) => { const p = jointPos[h.jointId]; return p ? V.add(acc, p) : acc; }, V.v(0, 0, 0));
        const cs = V.scale(cen, 1 / c.hinges.length);
        const sc = V.project(cs, cam2);
        items.push({
          depth: sc.depth + 0.01, order: 1,
          svg: `<text x="${f2(sc.x)}" y="${f2(sc.y - 12)}" text-anchor="middle" font-size="11" font-weight="600" fill="${ccol}" fill-opacity="${opacity(c.id)}" stroke="${halo}" stroke-width="3" paint-order="stroke" pointer-events="none">${esc(c.name)}</text>`
        });
      }
    });

    // 二力杆（轴线 + 标签）
    ws.cylinders.forEach((cy) => {
      const A = jointPos[cy.jointA], B = jointPos[cy.jointB];
      if (!A || !B) return;
      const sa = V.project(A, cam2), sb = V.project(B, cam2);
      const depth = (sa.depth + sb.depth) / 2;
      const mx = (sa.x + sb.x) / 2, my = (sa.y + sb.y) / 2;
      const col = dark ? lightenHex(cy.color || '#64748b', 0.3) : (cy.color || '#444');
      let label = esc(cy.name);
      const dg = (App.state && App.state.settings && App.state.settings.decimals != null) ? Math.max(0, Math.min(5, Number(App.state.settings.decimals))) : 1;
      const N = opts.cylinderForces && opts.cylinderForces[cy.id];
      if (N && N.N != null && isFinite(N.N)) label += ' ' + N.N.toFixed(dg);
      // 二力杆标签：去掉圆角矩形外框，改用 [ ] 括号包裹文字（可随文字长度自适应，白底描边保证可读）
      items.push({
        depth, order: 2,
        svg: `<line x1="${f2(sa.x)}" y1="${f2(sa.y)}" x2="${f2(sb.x)}" y2="${f2(sb.y)}" stroke="${col}" stroke-width="4" stroke-opacity="0.85" stroke-dasharray="1 0" data-cyl="${esc(cy.id)}"/>` +
          `<text x="${f2(mx)}" y="${f2(my - 10)}" text-anchor="middle" font-size="10" font-weight="600" fill="${col}" stroke="${halo}" stroke-width="3" paint-order="stroke" pointer-events="none" data-cylabel="${esc(cy.id)}">[${label}]</text>`
      });
    });

    // 外力箭头
    (ws.loads || []).forEach((ld) => {
      const p = App.model.loadPoint(ws, ld);
      if (!p) return;
      const F = V.v(ld.fx || 0, ld.fy || 0, ld.fz || 0);
      const Flen = V.norm(F);
      if (Flen < 1e-9) return;
      const tip = V.add(p, V.scale(F, 1 / Flen));
      const s0 = V.project(p, cam2), s1 = V.project(tip, cam2);
      const dx = s1.x - s0.x, dy = s1.y - s0.y, d = Math.hypot(dx, dy) || 1;
      const ux = dx / d, uy = dy / d;
      const px = 30 + Math.min(52, Flen * 6);
      const ex = s0.x + ux * px, ey = s0.y + uy * px;
      items.push({
        depth: s0.depth + 0.02, order: 3,
        svg: `<line x1="${f2(s0.x)}" y1="${f2(s0.y)}" x2="${f2(ex)}" y2="${f2(ey)}" stroke="${dark ? '#a78bfa' : '#7c3aed'}" stroke-width="2" marker-end="url(#ar_z)" pointer-events="none"/>` +
          `<text x="${f2(ex + ux * 6)}" y="${f2(ey + uy * 6 - 4)}" font-size="11" font-weight="600" fill="${dark ? '#c4b5fd' : '#6d28d9'}" stroke="${halo}" stroke-width="3" paint-order="stroke" pointer-events="none">${Flen.toFixed(1)}</text>`
      });
    });

    // 铰点球半径自适应：随最小构件尺寸与缩放变化；过小则关闭球改画点（问题3）
    const ballR = App.model.jointBallRadius(ws, cam2);
    const drawBall = ballR != null;

    // 铰点球 + 共铰环 + 编号 + 自由度图标
    ws.joints.forEach((j) => {
      const p = V.v(j.x, j.y, j.z || 0);
      const s = V.project(p, cam2);
      const members = App.model.membersOfJoint(ws, j.id);
      const isAnchor = members.length === 0;
      const isSelected = opts.selectedJoint === j.id;
      // 正交投影：所有铰点统一半径（不再按深度系数放大/缩小，避免同构件两端一大一小）
      const r = drawBall ? ballR : 2.0;
      const anyFocus = !focus || members.some((m) => m.componentId === focus);
      const op = anyFocus ? 1 : 0.18;
      let g = '';

      // 共铰点：同心多色环（仅多构件共铰时显示；各段首尾相接、半径一致，不错位）
      if (members.length > 1) {
        const rr = r + 4.5;
        const gap = 4; // 段间留白角度，避免粘连
        const span = 360 / members.length;
        members.forEach((m, i) => {
          const c = ws.components.find((cc) => cc.id === m.componentId);
          const a0 = i * span - 90 + gap / 2;
          const a1 = (i + 1) * span - 90 - gap / 2;
          g += arcPath(s.x, s.y, rr, a0, a1, (c && c.color) || '#64748b', 3.2, op);
        });
      }
      // 球体（自适应：过小则画点）
      const fixed = j.fixedX || j.fixedY || j.fixedZ || members.some((m) => m.hinge.dof && ['x', 'y', 'z'].some((d) => m.hinge.dof[d] === false));
      if (drawBall) {
        g += `<circle cx="${f2(s.x)}" cy="${f2(s.y)}" r="${f2(r)}" fill="url(#${fixed ? 'sphFix' : 'sph'})" stroke="${isSelected ? '#2563eb' : '#64748b'}" stroke-width="${isSelected ? 2.4 : 1.3}" fill-opacity="${op}"/>`;
      } else {
        g += `<circle cx="${f2(s.x)}" cy="${f2(s.y)}" r="2.2" fill="${fixed ? '#a16207' : '#475569'}" fill-opacity="${op}"/>`;
      }
      // 拖动铰点靠近另一铰点：屏幕距离足够近时高亮（忽略深度差异），提示松手即吸附合并
      if (opts.snapTarget === j.id) {
        const sr = Math.max(r + 8, 12);
        g += `<circle class="snap-halo" cx="${f2(s.x)}" cy="${f2(s.y)}" r="${f2(sr)}" fill="#f59e0b" fill-opacity="0.18" stroke="#f59e0b" stroke-width="2.2" stroke-dasharray="4 3" pointer-events="none"/>`;
        g += `<text x="${f2(s.x)}" y="${f2(s.y - sr - 5)}" text-anchor="middle" font-size="11" font-weight="700" fill="${dark ? '#fbbf24' : '#b45309'}" stroke="${halo}" stroke-width="3" paint-order="stroke" pointer-events="none">吸附</text>`;
      } else if (opts.snapTarget && isSelected) {
        // 正在拖动的铰点也给出同样的提示环，明确“两者即将合并”
        g += `<circle class="snap-halo" cx="${f2(s.x)}" cy="${f2(s.y)}" r="${f2(Math.max(r + 6, 10))}" fill="none" stroke="#f59e0b" stroke-width="2" stroke-dasharray="3 3" pointer-events="none"/>`;
      }
      // 编号
      if (opts.showLabels !== false)
        g += `<text x="${f2(s.x + r + 3)}" y="${f2(s.y - r - 2)}" font-size="13" font-weight="700" fill="${ink}" stroke="${halo}" stroke-width="3" paint-order="stroke" pointer-events="none">${circled(numbers[j.id] || 0)}</text>`;
      // 锚点标记（方块）
      if (isAnchor) g += `<rect x="${f2(s.x - r - 3)}" y="${f2(s.y - r - 3)}" width="${f2((r + 3) * 2)}" height="${f2((r + 3) * 2)}" fill="none" stroke="#64748b" stroke-width="1.2" stroke-dasharray="3 2" pointer-events="none"/>`;

      // 6 自由度图标（只画自由项）
      const mode = opts.showDof || 'select';
      const show = mode === 'always' || (mode === 'select' && isSelected) || (mode === 'hover' && opts.hoverJoint === j.id);
      if (show && drawBall) g += `<g data-dof-joint="${esc(j.id)}">` + dofIcons(p, cam2, j, members, op, dark) + '</g>';

      // 命中区（供拾取）；全局原点铰点位置固定不可拖动，光标提示 not-allowed
      const originLocked = !!(ws.globalOrigin && ws.globalOrigin.jointId === j.id);
      g += `<circle cx="${f2(s.x)}" cy="${f2(s.y)}" r="${f2(Math.max(11, r + 4))}" fill="none" stroke="none" fill-opacity="0" pointer-events="all" data-joint="${esc(j.id)}" style="cursor:${originLocked ? 'not-allowed' : 'pointer'}"><title>铰点 ${circled(numbers[j.id] || 0)}：${isAnchor ? '锚点' : members.map((m) => (ws.components.find((c) => c.id === m.componentId) || {}).name).join(' / ')}</title></circle>`;

      items.push({ depth: s.depth, order: 4, svg: g });
    });

    items.sort((a, b) => (a.depth - b.depth) || (a.order - b.order));
    items.forEach((it) => { h += it.svg; });

    // 全局原点
    if (ws.globalOrigin && ws.globalOrigin.jointId && jointPos[ws.globalOrigin.jointId]) {
      const s = V.project(jointPos[ws.globalOrigin.jointId], cam2);
      h += `<circle cx="${f2(s.x)}" cy="${f2(s.y)}" r="3" fill="${dark ? '#e2e8f0' : '#111827'}"/><text class="axis-label" x="${f2(s.x + 6)}" y="${f2(s.y - 6)}" font-size="11" fill="${dark ? '#e2e8f0' : '#111827'}" stroke="${halo}" stroke-width="3" paint-order="stroke" pointer-events="none">全局原点</text>`;
    }

    // 全局坐标系方向标：视口左下角固定叠加层（只随相机姿态转动、不随平移移动），带投影阴影；
    // 单击轴（左键=法向正方向，右键=法向负方向）由 canvas 拾取 triadLayout 后切换视角。
    const lay = triadLayout(width, height, cam2);
    let triad = `<g filter="url(#triadShadow)" data-triad="1">`;
    lay.axes.forEach((a) => {
      const col = axisCol(a.axis);
      const label = a.axis.toUpperCase();
      triad += `<g data-gaxis="${a.axis}" data-collapsed="${a.collapsed ? '1' : '0'}">`;
      if (a.collapsed) {
        // 视线与某轴重合：该轴退化为圆心小点/细环（仍可点击切回该轴正/负向）
        triad += `<circle cx="${lay.ox}" cy="${lay.oy}" r="12" fill="transparent" pointer-events="all"/>`;
        triad += `<circle cx="${lay.ox}" cy="${lay.oy}" r="3.4" fill="${col}" pointer-events="none"/>`;
        triad += `<circle cx="${lay.ox}" cy="${lay.oy}" r="6.2" fill="none" stroke="${col}" stroke-width="1" stroke-opacity="0.65" pointer-events="none"/>`;
        triad += `<text x="${f2(lay.ox + 11)}" y="${f2(lay.oy - 9)}" font-size="12" font-weight="700" fill="${col}" stroke="${halo}" stroke-width="3" paint-order="stroke" pointer-events="none">${label}</text>`;
      } else {
        triad += `<line x1="${lay.ox}" y1="${lay.oy}" x2="${f2(a.ex)}" y2="${f2(a.ey)}" stroke="transparent" stroke-width="14" pointer-events="stroke"/>`;
        triad += `<line class="triad-axis" x1="${lay.ox}" y1="${lay.oy}" x2="${f2(a.ex)}" y2="${f2(a.ey)}" stroke="${col}" stroke-width="1.2" pointer-events="none"/>`;
        triad += chevronArrow(a.ex, a.ey, lay.ox, lay.oy, col, 1.4, 8);
        const len = Math.hypot(a.dx, a.dy) || 1, ux = a.dx / len, uy = a.dy / len;
        triad += `<text x="${f2(a.ex + ux * 10)}" y="${f2(a.ey + uy * 10 + 4)}" text-anchor="middle" font-size="12" font-weight="700" fill="${col}" stroke="${halo}" stroke-width="3" paint-order="stroke" pointer-events="none">${label}</text>`;
      }
      triad += `</g>`;
    });
    triad += '</g>';
    h += triad;
    return h;
  }

  /* 视口右下角全局坐标系方向标的屏幕几何（位于图形窗口底栏上方）：
   * 原点固定在右下角（不随相机 target 平移），轴方向 = 世界轴在当前相机 right/up 上的投影（只随姿态转动）。
   * 返回 { ox, oy, len, axes: [{ axis, dx, dy, ex, ey, collapsed }] }。 */
  const TRIAD_LEN = 30;
  function triadLayout(width, height, cam) {
    const ox = Math.max(52, width - 56), oy = Math.max(92, height - 112);
    const b = V.cameraBasis(cam || {});
    const axes = ['x', 'y', 'z'].map((axis) => {
      const a = axis === 'x' ? V.v(1, 0, 0) : axis === 'y' ? V.v(0, 1, 0) : V.v(0, 0, 1);
      const dx = V.dot(a, b.right) * TRIAD_LEN;
      const dy = -V.dot(a, b.up) * TRIAD_LEN;
      const collapsed = Math.hypot(dx, dy) < 5;
      return { axis, dx, dy, ex: ox + dx, ey: oy + dy, collapsed };
    });
    return { ox, oy, len: TRIAD_LEN, axes };
  }

  /* 颜色向白色混合（z 为 0..1 的混合比例），用于夜间模式提亮构件色 */
  function lightenHex(hex, t) {
    const m = /^#([0-9a-fA-F]{6})$/.exec(String(hex || ''));
    if (!m) return hex;
    const n = parseInt(m[1], 16);
    const mix = (v) => Math.round(v + (255 - v) * t);
    return '#' + [mix((n >> 16) & 255), mix((n >> 8) & 255), mix(n & 255)].map((v) => v.toString(16).padStart(2, '0')).join('');
  }

  function arcPath(cx, cy, r, a0deg, a1deg, color, sw, op) {
    const a0 = a0deg * Math.PI / 180, a1 = a1deg * Math.PI / 180;
    const x0 = cx + r * Math.cos(a0), y0 = cy + r * Math.sin(a0);
    const x1 = cx + r * Math.cos(a1), y1 = cy + r * Math.sin(a1);
    const large = (a1deg - a0deg) > 180 ? 1 : 0;
    return `<path d="M ${f2(x0)} ${f2(y0)} A ${f2(r)} ${f2(r)} 0 ${large} 1 ${f2(x1)} ${f2(y1)}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-opacity="${op}" pointer-events="none"/>`;
  }

  /* 末端 > 形箭头：从 (fromX,fromY) 指向 (tipX,tipY)，在尖端画两条短线形成 >（问题2）。 */
  function chevronArrow(tipX, tipY, fromX, fromY, color, sw, size) {
    const dx = tipX - fromX, dy = tipY - fromY;
    const d = Math.hypot(dx, dy) || 1;
    const ux = dx / d, uy = dy / d;      // 指向尖端方向
    const px = -uy, py = ux;             // 垂直方向
    const s = size || 7;
    const b1x = tipX - ux * s + px * s * 0.55, b1y = tipY - uy * s + py * s * 0.55;
    const b2x = tipX - ux * s - px * s * 0.55, b2y = tipY - uy * s - py * s * 0.55;
    return `<path d="M ${f2(b1x)} ${f2(b1y)} L ${f2(tipX)} ${f2(tipY)} L ${f2(b2x)} ${f2(b2y)}" fill="none" stroke="${color}" stroke-width="${sw || 1.4}" stroke-linecap="round" stroke-linejoin="round" pointer-events="none"/>`;
  }

  /* 绕三维世界轴旋转的圆弧：在垂直于 axis 的平面内以铰点为圆心取一段圆弧，逐点投影到屏幕。
   * axis='x'：圆在 YZ 平面；'y'：XZ 平面；'z'：XY 平面。返回 SVG path（折线近似）+ 末端 > 箭头。 */
  function spatialRotationArc(world, cam, axis, worldR, color, op, rotKey) {
    const steps = 18;
    const a0 = -0.25, a1 = Math.PI * 1.65; // 约 342°，开口留出箭头空间
    let pts = [];
    for (let i = 0; i <= steps; i++) {
      const th = a0 + (a1 - a0) * (i / steps);
      let q;
      if (axis === 'x') q = V.v(world.x, world.y + world.r * Math.cos(th), (world.z || 0) + world.r * Math.sin(th));
      else if (axis === 'y') q = V.v(world.x + world.r * Math.cos(th), world.y, (world.z || 0) + world.r * Math.sin(th));
      else q = V.v(world.x + world.r * Math.cos(th), world.y + world.r * Math.sin(th), world.z || 0);
      pts.push(V.project(q, cam));
    }
    // worldR 用于把半径换算到世界单位：world.r 由调用方设置
    let d = 'M ' + f2(pts[0].x) + ' ' + f2(pts[0].y);
    for (let i = 1; i < pts.length; i++) d += ' L ' + f2(pts[i].x) + ' ' + f2(pts[i].y);
    const last = pts[pts.length - 1], prev = pts[pts.length - 2];
    const attr = rotKey ? ` data-rot="${rotKey}"` : '';
    return `<path${attr} d="${d}" fill="none" stroke="${color}" stroke-width="1.5" stroke-opacity="${op}" stroke-linecap="round" pointer-events="none"/>` +
      chevronArrow(last.x, last.y, prev.x, prev.y, color, 1.5, 6);
  }

  /* 6 自由度图标：X/Y/Z 沿世界轴方向的直线箭头；RX/RY/RZ 为绕对应世界轴的三维回转弧。
   * 只画自由项；共享铰点取"各成员均为自由"才显示。
   * 参数 world.r 为回转半径（世界单位），由球半径/缩放换算得到。 */
  function dofIcons(world, cam, j, members, op, dark) {
    const free = {
      x: !j.fixedX && members.every((m) => !m.hinge.dof || m.hinge.dof.x !== false),
      y: !j.fixedY && members.every((m) => !m.hinge.dof || m.hinge.dof.y !== false),
      z: !j.fixedZ && members.every((m) => !m.hinge.dof || m.hinge.dof.z !== false),
      rx: members.every((m) => !m.hinge.dof || m.hinge.dof.rx !== false),
      ry: members.every((m) => !m.hinge.dof || m.hinge.dof.ry !== false),
      rz: members.every((m) => !m.hinge.dof || m.hinge.dof.rz !== false)
    };
    let g = '';
    const cols = dark
      ? { x: '#f87171', y: '#34d399', z: '#60a5fa', rx: '#fbbf24', ry: '#c4b5fd', rz: '#22d3ee' }
      : { x: '#dc2626', y: '#059669', z: '#2563eb', rx: '#b45309', ry: '#7c3aed', rz: '#0891b2' };
    const s = V.project(world, cam);
    const base = 40 / (cam.scale || 90);        // 单倍轴段世界长度（屏幕约 40px）
    const axisLen = base * 3;                   // 节点局部坐标系轴：拉长 3 倍（屏幕约 120px）
    const arcR = base * 0.6;                    // 回转弧半径：原 0.9 缩小 1/3
    const axes = { x: V.v(1, 0, 0), y: V.v(0, 1, 0), z: V.v(0, 0, 1) };
    ['x', 'y', 'z'].forEach((ax) => {
      const rotKey = 'r' + ax;
      const showTrans = !!free[ax], showRot = !!free[rotKey];
      if (!showTrans && !showRot) return;
      const tipW = V.add(world, V.scale(axes[ax], axisLen));
      const p1 = V.project(tipW, cam);
      if (showTrans) {
        // 平动自由度箭头：沿世界轴方向，长度 3 倍
        g += `<line x1="${f2(s.x)}" y1="${f2(s.y)}" x2="${f2(p1.x)}" y2="${f2(p1.y)}" stroke="${cols[ax]}" stroke-width="1.8" stroke-opacity="${op}" pointer-events="none"/>`;
        g += chevronArrow(p1.x, p1.y, s.x, s.y, cols[ax], 1.6, 8);
      } else {
        // 仅旋转自由度时：画细引导线（非箭头），表明回转弧所在的轴
        g += `<line x1="${f2(s.x)}" y1="${f2(s.y)}" x2="${f2(p1.x)}" y2="${f2(p1.y)}" stroke="${cols[ax]}" stroke-width="1" stroke-opacity="${f2(op * 0.5)}" stroke-dasharray="3 4" pointer-events="none"/>`;
      }
      if (showRot) {
        // 回转弧：圆心位于轴段长度中点（回转符号所在平面穿过轴长度中点）
        const mid = V.add(world, V.scale(axes[ax], axisLen * 0.5));
        g += spatialRotationArc({ x: mid.x, y: mid.y, z: mid.z, r: arcR }, cam, ax, arcR, cols[rotKey], op, rotKey);
      }
    });
    return g;
  }

  App.render3d = { renderScene, arcPath, dofIcons, triadLayout };
})(typeof window !== 'undefined' ? window : globalThis);
