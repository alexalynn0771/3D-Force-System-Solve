/* optimizer.js — 铰点位置优化核心（纯 JS，无 DOM / 无外部依赖）
 *
 * 问题：在给定静力工况下，调整选中铰点的 X/Y/Z 坐标，使所有待求二力杆的最大归一化轴力最小。
 *   min_x  pnorm_i ( N_i(x) / lim_i(x) )  +  约束罚项
 *   其中拉为正、压为负；lim_i 取该向限值（拉力/压力上限），未填时取基准最大 |N|。
 *   软最大用 p=4 范数（避免硬 max 不可导导致坐标下降停滞，参考 Hinge_Point_Optimization/+opt/evaluate.m）。
 *
 * 约束：
 *   1) 铰点 XYZ 包围盒（设计变量上下界，硬钳制）
 *   2) 二力杆最小/最大安装长度、伸缩比上限（防安装不下与死点）
 *   3) 构件骨架边长保持（防“缩臂换取力小”的伪优化，参考 HANDOVER.md P1）
 *   4) 约束秩 / 机构自由度 / 近奇异（调用 solver.analyze 的 SVD 判别）
 *   5) 轴力超限、最小铰点间距、轴力相对外载异常放大
 *   6) 可选：锁定所有构件绕 Y/Z 转动（不改原工作区，仅作用于优化副本与结果）
 *
 * 算法：多起点 + Hooke-Jeeves 模式搜索（坐标试探 + 模式加速），自适应步长，确定性伪随机种子。
 *   不依赖 MATLAB 或任何优化工具箱；MATLAB 仅用于独立核验（见 matlab参考/）。
 */
(function (root) {
  'use strict';
  const App = (root.App = root.App || {});
  const AXES = ['x', 'y', 'z'];

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function num(v, fb) { const n = Number(v); return isFinite(n) ? n : fb; }
  function dist(ws, a, b) { return App.model.distanceJoints(ws, a, b); }
  function uidSeed(seed) {
    let s = (seed >>> 0) || 1;
    return function () { s = (1664525 * s + 1013904223) >>> 0; return s / 4294967296; };
  }

  /* 模型几何尺度：用于默认边界与最小间距 */
  function modelScale(ws) {
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    (ws.joints || []).forEach((j) => {
      minX = Math.min(minX, j.x); maxX = Math.max(maxX, j.x);
      minY = Math.min(minY, j.y); maxY = Math.max(maxY, j.y);
      minZ = Math.min(minZ, j.z || 0); maxZ = Math.max(maxZ, j.z || 0);
    });
    if (!isFinite(minX)) return 1;
    return Math.max(maxX - minX, maxY - minY, maxZ - minZ, 1e-6);
  }

  /* 构件骨架边（用于边长保持约束） */
  function skeletonEdges(ws) {
    const out = [];
    (ws.components || []).forEach((c) => {
      App.model.skeletonEdges(c).forEach(([a, b]) => {
        const L = dist(ws, a, b);
        if (L > 1e-9) out.push({ componentId: c.id, a, b, L0: L });
      });
    });
    return out;
  }

  /* 待求二力杆端点铰点集合 */
  function cylinderJointIds(ws) {
    const s = new Set();
    (ws.cylinders || []).forEach((cy) => {
      if (cy.role !== 'unknown') return;
      if (cy.jointA) s.add(cy.jointA);
      if (cy.jointB) s.add(cy.jointB);
    });
    return s;
  }

  /* 生成默认优化配置
   * opts: { rangeRatio, cylLenRatio, edgeRatio, lockRYRZ, maxEvals, starts, stepRatio, seed }
   */
  function buildConfig(ws, opts) {
    opts = opts || {};
    const rangeRatio = num(opts.rangeRatio, 0.15);
    const cylLenRatio = num(opts.cylLenRatio, 0.20);
    const edgeRatio = num(opts.edgeRatio, 0.20);
    const base = App.solver.analyze(ws);
    const baseMax = Math.max(1e-9, ...(ws.cylinders || [])
      .filter((cy) => cy.role === 'unknown')
      .map((cy) => Math.abs((base.cylinders[cy.id] || {}).N || 0)));
    const cylJoints = cylinderJointIds(ws);
    const originId = (ws.globalOrigin && ws.globalOrigin.jointId) || null;
    const scale = modelScale(ws);
    const vars = [];
    const jointBounds = {};
    (ws.joints || []).forEach((j) => {
      const locked = { x: !!j.fixedX, y: !!j.fixedY, z: !!j.fixedZ };
      const isDesignDefault = cylJoints.has(j.id) && j.id !== originId && !locked.x && !locked.y && !locked.z;
      const jb = { x: [j.x, j.x], y: [j.y, j.y], z: [j.z || 0, j.z || 0], selected: isDesignDefault };
      AXES.forEach((ax) => {
        const pad = Math.max(1e-6, scale * rangeRatio);
        const lo = j[ax] - pad, hi = j[ax] + pad;
        jb[ax] = (opts.jointBounds && opts.jointBounds[j.id] && opts.jointBounds[j.id][ax])
          ? opts.jointBounds[j.id][ax].slice() : [lo, hi];
        if (isDesignDefault && !locked[ax]) vars.push({ jointId: j.id, axis: ax, lb: jb[ax][0], ub: jb[ax][1] });
      });
      jointBounds[j.id] = jb;
    });
    const cylinderBounds = {};
    (ws.cylinders || []).forEach((cy) => {
      const L = dist(ws, cy.jointA, cy.jointB);
      const pad = Math.max(1e-6, L * cylLenRatio);
      cylinderBounds[cy.id] = (opts.cylinderBounds && opts.cylinderBounds[cy.id])
        ? { minLen: num(opts.cylinderBounds[cy.id].minLen, Math.max(1e-6, L - pad)),
            maxLen: num(opts.cylinderBounds[cy.id].maxLen, L + pad) }
        : { minLen: Math.max(1e-6, L - pad), maxLen: L + pad };
    });
    const edges = skeletonEdges(ws).map((e) => {
      const cb = (opts.edgeBounds && opts.edgeBounds[e.componentId + ':' + e.a + ':' + e.b]);
      return {
        componentId: e.componentId, a: e.a, b: e.b, L0: e.L0,
        minLen: cb ? num(cb.minLen, e.L0 * (1 - edgeRatio)) : e.L0 * (1 - edgeRatio),
        maxLen: cb ? num(cb.maxLen, e.L0 * (1 + edgeRatio)) : e.L0 * (1 + edgeRatio)
      };
    });
    const cfg = {
      vars, jointBounds, cylinderBounds, edges,
      lockRYRZ: !!opts.lockRYRZ,
      refMax: num(opts.refMax, baseMax),
      p: 4,
      maxEvals: Math.max(60, Math.min(20000, Math.round(num(opts.maxEvals, 2400)))),
      starts: Math.max(1, Math.min(8, Math.round(num(opts.starts, 5)))),
      stepRatio: clamp(num(opts.stepRatio, 0.12), 0.01, 0.5),
      relTol: num(opts.relTol, 0.002),
      minDist: num(opts.minDist, Math.max(1e-8, scale * 0.005)),
      maxStrokeRatio: num(opts.maxStrokeRatio, 2.0),
      seed: Math.round(num(opts.seed, 20261225))
    };
    if (opts.vars) cfg.vars = normalizeVars(opts.vars, ws, jointBounds);
    return cfg;
  }

  function normalizeVars(vars, ws, jointBounds) {
    const originId = (ws.globalOrigin && ws.globalOrigin.jointId) || null;
    const out = [];
    (vars || []).forEach((v) => {
      const j = App.model.jointById(ws, v.jointId);
      if (!j || !AXES.includes(v.axis) || j.id === originId) return;
      if (v.axis === 'x' && j.fixedX) return;
      if (v.axis === 'y' && j.fixedY) return;
      if (v.axis === 'z' && j.fixedZ) return;
      const jb = jointBounds[j.id] && jointBounds[j.id][v.axis];
      const lb = Math.min(num(v.lb, jb ? jb[0] : j[v.axis]), num(v.ub, jb ? jb[1] : j[v.axis]));
      const ub = Math.max(num(v.lb, jb ? jb[0] : j[v.axis]), num(v.ub, jb ? jb[1] : j[v.axis]));
      if (!(ub > lb)) return;
      out.push({ jointId: j.id, axis: v.axis, lb, ub });
    });
    return out;
  }

  function varVector(ws, vars) {
    return vars.map((v) => {
      const j = App.model.jointById(ws, v.jointId);
      return clamp(num(j && j[v.axis], 0), v.lb, v.ub);
    });
  }

  /* 由设计变量向量生成工作区副本（不修改 ws） */
  function makeTrialWs(baseWs, cfg, x, lockedDof) {
    const ws = App.model.clone(baseWs);
    (cfg.vars || []).forEach((v, i) => {
      const j = App.model.jointById(ws, v.jointId);
      if (j) j[v.axis] = clamp(x[i], v.lb, v.ub);
    });
    if (cfg.lockRYRZ) {
      (ws.components || []).forEach((c) => (c.hinges || []).forEach((h) => {
        h.dof = h.dof || App.model.defaultDof();
        h.dof.ry = false; h.dof.rz = false;
      }));
    }
    return ws;
  }

  /* 目标函数评估：返回 J（含罚项）、perf、pen、违规项、逐杆轴力与长度 */
  function evaluate(ws, cfg, pre) {
    const r = App.solver.analyze(ws);
    const penItems = [];
    let pen = 0;
    const badStatus = ['mechanism', 'underdetermined', 'singular', 'empty', 'indeterminate_missing'];
    if (badStatus.indexOf(r.status) >= 0) {
      const p = 50 + 10 * (r.mechanismCount || 0);
      pen += p; penItems.push({ type: '约束', text: '机构/约束不足 (' + r.status + ')', value: p });
    } else if (r.status === 'near_singular') {
      const c = Math.max(1, num(r.condition, 1e6));
      const p = Math.min(8, 0.5 * Math.max(0, Math.log10(c) - 6));
      pen += p; penItems.push({ type: '奇异', text: '接近死点/奇异', value: p });
    }
    // 二力杆长度约束
    const lengths = {};
    (ws.cylinders || []).forEach((cy) => {
      const L = dist(ws, cy.jointA, cy.jointB);
      lengths[cy.id] = L;
      const b = cfg.cylinderBounds && cfg.cylinderBounds[cy.id];
      if (!b) return;
      const span = Math.max(1e-6, b.maxLen);
      const over = Math.max(0, b.minLen - L, L - b.maxLen) / span;
      if (over > 0) {
        const p = 25 * over;
        pen += p; penItems.push({ type: '杆长', text: cy.name + ' 超出安装长度范围', value: p });
      }
      if (b.minLen > 0 && b.maxLen / b.minLen > cfg.maxStrokeRatio) {
        const p = 5 * (b.maxLen / b.minLen - cfg.maxStrokeRatio);
        pen += p; penItems.push({ type: '伸缩比', text: cy.name + ' 伸缩比超限', value: p });
      }
    });
    // 构件骨架边长保持
    (cfg.edges || []).forEach((e) => {
      const L = dist(ws, e.a, e.b);
      const over = Math.max(0, e.minLen - L, L - e.maxLen) / Math.max(1e-6, e.L0);
      if (over > 0) {
        const p = 20 * over;
        pen += p; penItems.push({ type: '边长', text: '构件骨架边长变化超限', value: p });
      }
    });
    // 最小铰点间距
    const jj = ws.joints || [];
    for (let i = 0; i < jj.length; i++) {
      for (let k = i + 1; k < jj.length; k++) {
        const a = jj[i], b = jj[k];
        const d = Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
        if (d < cfg.minDist) {
          const p = 10 * (1 - d / cfg.minDist);
          pen += p; penItems.push({ type: '间距', text: '铰点过近', value: p });
        }
      }
    }
    // 归一化轴力（拉/压各自上限）
    const unk = (ws.cylinders || []).filter((cy) => cy.role === 'unknown');
    const p = num(cfg.p, 4);
    const forces = {};
    let sumP = 0, maxRatio = 0, maxAbsN = 0;
    const refMax = Math.max(1e-9, cfg.refMax);
    unk.forEach((cy) => {
      const N = num((r.cylinders[cy.id] || {}).N, NaN);
      const lim = N >= 0 ? cy.tensionLimit : cy.compressionLimit;
      const denom = (lim != null && lim > 0) ? lim : refMax;
      const ratio = isFinite(N) ? Math.max(0, N / denom) : 1e6;
      forces[cy.id] = { N, denom, ratio, limited: lim != null && lim > 0 };
      sumP += Math.pow(ratio, p);
      maxRatio = Math.max(maxRatio, ratio);
      maxAbsN = Math.max(maxAbsN, Math.abs(N));
      if (ratio > 1) {
        const p = 12 * (ratio - 1);
        pen += p; penItems.push({ type: '轴力', text: cy.name + ' 超过' + (N >= 0 ? '拉' : '压') + '力上限', value: p });
      }
    });
    const perf = unk.length ? Math.pow(sumP / unk.length, 1 / p) : 1e6;
    // 轴力量级远超外载 → 接近死点
    let fscale = 1;
    if (r.forceVector) for (let i = 0; i < r.forceVector.length; i++) fscale = Math.max(fscale, Math.abs(r.forceVector[i]));
    if (maxAbsN > 1e3 * fscale) {
      const p = Math.min(20, 2 * Math.log10(maxAbsN / (1e3 * fscale)));
      pen += p; penItems.push({ type: '死点', text: '轴力相对外载异常放大', value: p });
    }
    return {
      J: perf + pen, perf, pen, penItems, forces, lengths,
      status: r.status, rank: r.rank, equations: r.equations,
      mechanismCount: r.mechanismCount, condition: r.condition,
      feasible: pen < 1e-9, maxRatio, maxAbsN
    };
  }

  function compare(a, b) {
    if (a.feasible !== b.feasible) return a.feasible ? -1 : 1;
    if (a.feasible) return a.perf - b.perf;
    return (a.pen - b.pen) || (a.perf - b.perf);
  }

  /* 主入口：多起点 Hooke-Jeeves 模式搜索
   * onProgress({evals, maxEvals, bestJ, start})
   */
  function optimize(ws, cfg, onProgress) {
    const vars = cfg.vars || [];
    const x0 = varVector(ws, vars);
    const baseWs = cfg.lockRYRZ ? makeTrialWs(ws, cfg, x0, true) : App.model.clone(ws);
    const before = evaluate(baseWs, cfg);
    const n = vars.length;
    const range = vars.map((v) => Math.max(1e-9, v.ub - v.lb));
    const rand = uidSeed(num(cfg.seed, 20261225));
    let evals = 0, history = [before.J];
    let bestX = x0.slice(), bestEval = before;

    const evalX = (x) => {
      const e = evaluate(makeTrialWs(baseWs, cfg, x), cfg);
      evals++;
      if (evals % 25 === 0 && onProgress) onProgress({ evals, maxEvals: cfg.maxEvals, bestJ: bestEval.J });
      return e;
    };
    const consider = (x, e) => {
      if (compare(e, bestEval) < 0) { bestEval = e; bestX = x.slice(); }
      if (evals % 25 === 0) history.push(bestEval.J);
    };
    consider(x0, before);

    if (n > 0) {
      const perStart = Math.max(40, Math.floor(cfg.maxEvals / cfg.starts));
      for (let s = 0; s < cfg.starts && evals < cfg.maxEvals; s++) {
        let x = x0.slice();
        if (s > 0) {
          const jitter = 0.07 * (cfg.stepRatio / 0.12);
          for (let i = 0; i < n; i++) x[i] = clamp(x[i] + (rand() * 2 - 1) * jitter * range[i], vars[i].lb, vars[i].ub);
        }
        let cur = evalX(x);
        consider(x, cur);
        let step = cfg.stepRatio;
        const startEvals = evals;
        while (step >= cfg.relTol && evals - startEvals < perStart && evals < cfg.maxEvals) {
          let improved = false;
          const prev = x.slice();
          for (let i = 0; i < n; i++) {
            for (let sgn = 1; sgn >= -1; sgn -= 2) {
              const xt = x.slice();
              xt[i] = clamp(xt[i] + sgn * step * range[i], vars[i].lb, vars[i].ub);
              if (Math.abs(xt[i] - x[i]) < 1e-12) continue;
              const e = evalX(xt);
              if (e.J < cur.J - 1e-12) {
                x = xt; cur = e; improved = true; consider(x, cur); break;
              }
              if (evals >= cfg.maxEvals || evals - startEvals >= perStart) break;
            }
            if (evals >= cfg.maxEvals || evals - startEvals >= perStart) break;
          }
          if (!improved) { step *= 0.5; continue; }
          // 模式加速：沿本轮净位移再探一步
          const accel = x.map((v, i) => clamp(v + (v - prev[i]), vars[i].lb, vars[i].ub));
          const ea = evalX(accel);
          if (ea.J < cur.J - 1e-12) { x = accel; cur = ea; consider(x, cur); }
        }
        if (onProgress) onProgress({ evals, maxEvals: cfg.maxEvals, bestJ: bestEval.J, start: s + 1 });
      }
    }
    history.push(bestEval.J);
    const wsBest = makeTrialWs(baseWs, cfg, bestX);
    const after = evaluate(wsBest, cfg);
    const deltas = vars.map((v, i) => ({
      jointId: v.jointId, axis: v.axis,
      from: x0[i], to: bestX[i], delta: bestX[i] - x0[i]
    })).filter((d) => Math.abs(d.delta) > 1e-9);
    return {
      ok: true, cfg, vars, x0, xBest: bestX, wsBest,
      before, after, deltas, history, evalCount: evals,
      feasible: after.feasible,
      improvement: before.perf > 1e-8 ? (before.perf - after.perf) / before.perf : 0,
      statusText: !n ? '未选择设计变量' : (after.feasible ? '优化完成，全部约束满足' : '已找到最优折中解，但仍有约束未满足')
    };
  }

  App.optimizer = { buildConfig, evaluate, optimize, makeTrialWs, varVector, modelScale, skeletonEdges, cylinderJointIds };
})(typeof window !== 'undefined' ? window : globalThis);
