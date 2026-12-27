/* vec3.js — 三维向量运算与轨道相机投影（纯函数，无 DOM 依赖）
 * 供求解器（叉乘/力矩）、几何（骨架/共铰）与画布（投影/深度排序）共用。
 */
(function (root) {
  'use strict';
  const App = (root.App = root.App || {});

  function v(x, y, z) { return { x: x || 0, y: y || 0, z: z || 0 }; }
  function add(a, b) { return v(a.x + b.x, a.y + b.y, a.z + b.z); }
  function sub(a, b) { return v(a.x - b.x, a.y - b.y, a.z - b.z); }
  function scale(a, s) { return v(a.x * s, a.y * s, a.z * s); }
  function dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
  function cross(a, b) {
    return v(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
  }
  function norm(a) { return Math.sqrt(dot(a, a)); }
  function dist(a, b) { return norm(sub(a, b)); }
  function normalize(a) {
    const n = norm(a);
    return n > 1e-15 ? scale(a, 1 / n) : v(0, 0, 0);
  }
  function lerp(a, b, t) { return v(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t); }
  function isFinite3(a) { return isFinite(a.x) && isFinite(a.y) && isFinite(a.z); }

  /* ---- 缩放按物理长度归一化（与二维方案一致）----
   * 100% = 90 px/m（m 制下 90 px/单位，mm 制下 0.09 px/单位），同一物理尺寸在两种单位制下显示比例一致。
   * 最小 1%（0.9 px/m）：此时视口显示范围 = 宽/0.9 × 高/0.9 米（约 1km 量级），足以完整显示 50m×50m 及更大的模型（保持不变）；
   * 最大缩放按视口最短边动态确定：放到最大时最短边恰好容纳 10mm × 10mm
   *   （s_max = 最短边 / 0.01m；700px 短边 ⇒ 70000 px/m ≈ 77778%，mm 制同为 70 px/mm），
   * 不传视口信息时按默认最短边 700px 估算。相机对象带 zoomScheme=ZOOM_SCHEME 标记，用于旧数据迁移。 */
  const ZOOM_SCHEME = 2;
  const BASE_PX_PER_M = 90;
  const MIN_ZOOM = 0.01;                  // 1%：0.9 px/m
  const MAX_VISIBLE_MM = 10;              // 最大缩放时视口最短边可容纳的物理长度（mm）
  const DEFAULT_VIEW_SHORT_PX = 700;      // 无视口信息（迁移/无 DOM）时的兜底最短边像素
  /* 给定视口最短边像素，返回最大缩放倍数（相对 100%）：
   * 最短边 / (90 px/m × 0.01m) = 短边 / 0.9，与单位制无关（物理一致）。 */
  function maxZoomFor(shortPx) {
    const s = Number(shortPx) > 0 ? Number(shortPx) : DEFAULT_VIEW_SHORT_PX;
    return s / (BASE_PX_PER_M * MAX_VISIBLE_MM / 1000);
  }
  const MAX_ZOOM = maxZoomFor(DEFAULT_VIEW_SHORT_PX);
  /* 单位得分：unitSpec 可为工作区对象、单位键字符串或缺省（按 m） */
  function zoomBase(unitSpec) {
    let id = unitSpec;
    if (unitSpec && typeof unitSpec === 'object') id = unitSpec.unitSystemId;
    const sys = (id && App.units && App.units.get) ? App.units.get(id) : null;
    const lm = (sys && sys.lengthInMeters) || 1;
    return BASE_PX_PER_M * lm;
  }
  /* 当前工作区缩放上下限（px/单位）；viewShortPx 为几何区域最短边像素（缺省按 700） */
  function zoomLimits(unitSpec, viewShortPx) {
    const base = zoomBase(unitSpec);
    const shortPx = Number(viewShortPx) > 0 ? Number(viewShortPx) : DEFAULT_VIEW_SHORT_PX;
    const maxZoom = maxZoomFor(shortPx);
    return { base, min: base * MIN_ZOOM, max: base * maxZoom, minZoom: MIN_ZOOM, maxZoom, shortPx };
  }

  /* 轨道相机：yaw 绕 Z 轴方位角，pitch 仰角（限制在 ±89° 避免退化），
   * distance 视距，target 视点，screenCx/screenCy 屏幕中心，scale px/单位。 */
  function cameraBasis(cam) {
    // 允许 ±90°：支撑沿坐标轴法向（主视图/轴向视图）的严格正交视角；退化时 right 走下方回退分支
    const pitch = Math.max(-90, Math.min(90, cam.pitch || 0)) * Math.PI / 180;
    const yaw = (cam.yaw || 0) * Math.PI / 180;
    const cp = Math.cos(pitch), sp = Math.sin(pitch), cy = Math.cos(yaw), sy = Math.sin(yaw);
    const eyeDir = v(cp * cy, cp * sy, sp);          // 从 target 指向 eye
    const forward = scale(eyeDir, -1);               // 视线方向
    let right = cross(forward, v(0, 0, 1));
    if (norm(right) < 1e-9) right = v(1, 0, 0);
    right = normalize(right);
    const up = normalize(cross(right, forward));
    return { eyeDir, forward, right, up };
  }

  /* 投影：返回屏幕坐标 {x,y} 与深度 depth（越大越靠近相机，画家算法后画）。 */
  function project(p, cam) {
    const target = cam.target || v(0, 0, 0);
    const b = cameraBasis(cam);
    const rel = sub(p, target);
    const sx = dot(rel, b.right);
    const sy = dot(rel, b.up);
    const depth = dot(rel, b.eyeDir); // 沿 eyeDir 越正越靠近相机
    const s = cam.scale || 90;
    return {
      x: (cam.screenCx || 0) + sx * s,
      y: (cam.screenCy || 0) - sy * s,
      depth: depth,
      depthScale: Math.max(0.35, Math.min(2.2, 1 + depth * s / (cam.distance || 20) * 0.35))
    };
  }

  /* 屏幕射线与平面求交：拖动铰点时定义拖动平面。
   * 平面由点 planePoint 与法向 planeNormal 定义，屏幕点 (mx,my)。
   * 采用正交近似（right/up 与屏幕轴对齐），足够交互使用。 */
  function unprojectToPlane(mx, my, cam, planePoint, planeNormal) {
    const b = cameraBasis(cam);
    const target = cam.target || v(0, 0, 0);
    const s = cam.scale || 90;
    const sx = (mx - (cam.screenCx || 0)) / s;
    const sy = -((my - (cam.screenCy || 0)) / s);
    // 射线上一点：target + right*sx + up*sy + forward*t
    const origin = add(add(target, scale(b.right, sx)), scale(b.up, sy));
    const dir = b.forward;
    const n = normalize(planeNormal);
    const denom = dot(n, dir);
    if (Math.abs(denom) < 1e-9) return null;
    const t = dot(n, sub(planePoint, origin)) / denom;
    return add(origin, scale(dir, t));
  }

  /* 沿坐标轴法向的相机姿态：axis='x'|'y'|'z'，sign=+1 法向正方向（相机在 + 轴侧向原点看），-1 负方向。
   * 返回 {yaw, pitch}（与 cameraBasis 的 eyeDir=(cp·cy, cp·sy, sp) 对应）。 */
  function axisView(axis, sign) {
    const neg = sign === -1 || sign === '-' || sign === false;
    const a = String(axis || 'x').toLowerCase();
    if (a === 'x') return { yaw: neg ? 180 : 0, pitch: 0 };   // eyeDir = (±1,0,0)
    if (a === 'y') return { yaw: neg ? -90 : 90, pitch: 0 };  // eyeDir = (0,±1,0)
    return { yaw: 0, pitch: neg ? -90 : 90 };                  // eyeDir = (0,0,±1)
  }

  /* 给定观察姿态（yaw/pitch），把点集适配进视口：按投影后的实际包围盒居中，并放大占用面积。
   * 返回 {yaw,pitch,distance,target,scale}。视口四周只留少量边距（底部给工具条/方向标留位置）。 */
  function fitCamera(points, yaw, pitch, viewW, viewH, unitSpec) {
    const L = zoomLimits(unitSpec, Math.min(viewW || 1000, viewH || 700));
    const pts = points || [];
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    pts.forEach((p) => {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
      minZ = Math.min(minZ, p.z || 0); maxZ = Math.max(maxZ, p.z || 0);
    });
    const vw = viewW || 1000, vh = viewH || 700;
    if (!pts.length || !isFinite(minX)) {
      return { yaw: yaw == null ? 55 : yaw, pitch: pitch == null ? 28 : pitch, distance: 2.2, target: v(0, 0, 0), scale: L.base, zoomScheme: ZOOM_SCHEME };
    }
    const center = v((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2);
    const span = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 1e-9);
    const b = cameraBasis({ yaw, pitch });
    // 以包围盒中心为参考，按当前朝向把各点投影到 right/up 平面，取实际投影范围
    let minSx = Infinity, maxSx = -Infinity, minSy = Infinity, maxSy = -Infinity;
    pts.forEach((p) => {
      const rel = sub(p, center);
      const sx = dot(rel, b.right), sy = dot(rel, b.up);
      minSx = Math.min(minSx, sx); maxSx = Math.max(maxSx, sx);
      minSy = Math.min(minSy, sy); maxSy = Math.max(maxSy, sy);
    });
    const midSx = (minSx + maxSx) / 2, midSy = (minSy + maxSy) / 2;
    // 平移 target 使投影包围盒中心落在视口中心（正交投影下等价于沿 right/up 平移）
    const target = add(center, add(scale(b.right, midSx), scale(b.up, midSy)));
    const projW = maxSx - minSx, projH = maxSy - minSy;
    // 提高占用面积：左右各留 42px，顶部 44px，底部 56px（底部工具条与全局方向标）
    const usableW = Math.max(60, vw - 84), usableH = Math.max(60, vh - 100);
    let sc;
    if (projW < 1e-9 && projH < 1e-9) sc = L.base;
    else {
      const sxFit = projW > 1e-9 ? usableW / projW : Infinity;
      const syFit = projH > 1e-9 ? usableH / projH : Infinity;
      sc = Math.min(sxFit, syFit);
    }
    // 按单位制归一的缩放上下限钳制（最小 1% / 最大约 667%）
    sc = Math.max(L.min, Math.min(L.max, sc));
    return { yaw, pitch, distance: span * 2.2, target, scale: sc, zoomScheme: ZOOM_SCHEME };
  }

  /* 默认相机（主视图）：等轴测视角 yaw=55°, pitch=28°（相对旧默认 -35° 绕 Z 轴负方向等效再转 90°，
   * 使 +X/+Y/+Z 三轴正向夹角正对用户：X 左下、Y 右下、Z 向上）+ 按投影范围适配视口（高占用占比）。 */
  function defaultCamera(points, screenCx, screenCy, viewW, viewH, unitSpec) {
    const c = fitCamera(points, 55, 28, viewW, viewH, unitSpec);
    c.screenCx = screenCx || 0; c.screenCy = screenCy || 0;
    return c;
  }

  App.vec3 = {
    v, add, sub, scale, dot, cross, norm, dist, normalize, lerp, isFinite3,
    cameraBasis, project, unprojectToPlane, defaultCamera, fitCamera, axisView,
    ZOOM_SCHEME, BASE_PX_PER_M, MIN_ZOOM, MAX_ZOOM, MAX_VISIBLE_MM, DEFAULT_VIEW_SHORT_PX, maxZoomFor, zoomBase, zoomLimits
  };
})(typeof window !== 'undefined' ? window : globalThis);
