/* constraintCheck.js — 外部约束过约束 / 欠约束检查（纯 JS，无 DOM / 无外部依赖）
 *
 * 用途：对一串含非二力杆的刚体连杆，在部分节点接地（可只锁部分轴）、部分悬空、
 * 部分受外载的复杂工况下，检查外部约束设置是否过约束、欠约束或近奇异，
 * 用于以同运动特征的简化模型校核有限元模型的约束设置。
 *
 * 双口径独立报告（不把"待求二力杆"与"支承约束"混为一谈）：
 *   support — 仅接地 + 锁转 + 铰接耦合（不含待求二力杆）
 *   full    — 上述全部 + 待求二力杆轴向约束
 *
 * 判据（与 solver.buildSystem 共用同一装配矩阵，保证口径完全一致）：
 *   E = 6N + 3M，m = 约束行数，rank = 归一化约束矩阵秩
 *   机构自由度 = E − rank，多余约束 = m − rank
 *   逐条约束用改进 Gram-Schmidt 定位冗余 / 近相关条目
 *   机构模态由 SVD 右零空间给出，并区分整体刚体运动与内部机构
 *   载荷相容性：检查外载是否与机构模态正交（不相容则一般载荷下无平衡解）
 */
(function (root) {
  'use strict';
  const App = (root.App = root.App || {});
  const L = App.linalg;
  const AX = ['x', 'y', 'z'];

  function normVec(a) {
    let s = 0;
    for (let i = 0; i < a.length; i++) s += a[i] * a[i];
    return Math.sqrt(s);
  }
  function normalize(a) {
    const n = normVec(a);
    if (!(n > 0)) return new Array(a.length).fill(0);
    return a.map((v) => v / n);
  }
  function dot(a, b) {
    let s = 0;
    for (let i = 0; i < a.length; i++) s += a[i] * b[i];
    return s;
  }
  function cross3(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  }
  function circled(n) { return n >= 1 && n <= 20 ? String.fromCharCode(0x2460 + n - 1) : '(' + n + ')'; }
  function shortNum(v) { return Math.abs(v) < 1e-9 ? '0' : Number(v.toPrecision(3)).toString(); }

  /* 由独立约束行张成空间的正交补求零空间基（Gram-Schmidt 补全标准基）
   * basis 为归一化且相互正交的独立约束行，长度即 rank；返回 E − rank 个零空间基向量。 */
  function nullspaceFromBasis(basis, E) {
    const out = [];
    for (let k = 0; k < E; k++) {
      let v = new Array(E).fill(0);
      v[k] = 1;
      basis.concat(out).forEach((b) => {
        const d = dot(b, v);
        if (d === 0) return;
        for (let i = 0; i < E; i++) v[i] -= d * b[i];
      });
      const nv = normVec(v);
      if (nv > 1e-9) out.push(v.map((x) => x / nv));
    }
    return out;
  }

  /* 6 个整体刚体运动基（相对全局原点），按 q = [刚体 6DOF, 铰点 3DOF] 编码 */
  function rigidBodyModes(ws, E, built) {
    const N = ws.components.length, M = ws.joints.length;
    const refs = built.refs || {};
    const modes = [];
    const labels = ['整体沿 X 平移', '整体沿 Y 平移', '整体沿 Z 平移',
      '整体绕 X 转动', '整体绕 Y 转动', '整体绕 Z 转动'];
    for (let d = 0; d < 6; d++) {
      const v = new Array(E).fill(0);
      const trans = d < 3;
      const w = trans ? [0, 0, 0] : [d === 3 ? 1 : 0, d === 4 ? 1 : 0, d === 5 ? 1 : 0];
      for (let b = 0; b < N; b++) {
        const r0 = refs[b] || [0, 0, 0];
        const ref = Array.isArray(r0) ? r0 : [r0.x || 0, r0.y || 0, r0.z || 0];
        const u0 = trans ? [d === 0 ? 1 : 0, d === 1 ? 1 : 0, d === 2 ? 1 : 0]
          : cross3(w, ref);
        v[6 * b] = u0[0]; v[6 * b + 1] = u0[1]; v[6 * b + 2] = u0[2];
        v[6 * b + 3] = w[0]; v[6 * b + 4] = w[1]; v[6 * b + 5] = w[2];
      }
      if (built.jdof) {
        ws.joints.forEach((j) => {
          const p = [j.x, j.y, j.z || 0];
          const uj = trans ? [d === 0 ? 1 : 0, d === 1 ? 1 : 0, d === 2 ? 1 : 0] : cross3(w, p);
          v[built.jdof(j.id, 'x')] = uj[0];
          v[built.jdof(j.id, 'y')] = uj[1];
          v[built.jdof(j.id, 'z')] = uj[2];
        });
      }
      modes.push({ label: labels[d], vector: normalize(v), raw: v });
    }
    return modes;
  }

  /* 判断某机构模态是否对应某个整体刚体运动 */
  function rigidMatch(v, rigidModes) {
    const u = normalize(v);
    let best = null, bestAbs = 0;
    rigidModes.forEach((m) => {
      const a = Math.abs(dot(u, m.vector));
      if (a > bestAbs) { bestAbs = a; best = m; }
    });
    return bestAbs > 0.98 ? { label: best.label, overlap: bestAbs } : null;
  }

  /* 用中文描述机构模态的主要运动分量 */
  function describeMode(ws, v, E, rigidModes, built) {
    const rm = rigidMatch(v, rigidModes);
    if (rm) return { text: rm.label, rigid: true, overlap: rm.overlap, parts: [] };
    const u = normalize(v);
    const N = ws.components.length;
    const parts = [];
    const comp = [];
    for (let b = 0; b < N; b++) {
      const t = Math.hypot(u[6 * b], u[6 * b + 1], u[6 * b + 2]);
      const r = Math.hypot(u[6 * b + 3], u[6 * b + 4], u[6 * b + 5]);
      comp.push({ b, t, r });
    }
    const maxT = Math.max(0, ...comp.map((c) => c.t));
    const maxR = Math.max(0, ...comp.map((c) => c.r));
    comp.forEach((c) => {
      const cname = ws.components[c.b] ? ws.components[c.b].name : ('构件 ' + (c.b + 1));
      if (c.r > 0.05 && c.r >= maxR * 0.5) {
        const idx = [3, 4, 5].reduce((best, k) => Math.abs(u[6 * c.b + k]) > Math.abs(u[6 * c.b + best]) ? k : best, 3);
        parts.push('构件「' + cname + '」绕 ' + ['X', 'Y', 'Z'][idx - 3] + ' 转动');
      }
      if (c.t > 0.05 && c.t >= maxT * 0.5) {
        const idx = [0, 1, 2].reduce((best, k) => Math.abs(u[6 * c.b + k]) > Math.abs(u[6 * c.b + best]) ? k : best, 0);
        parts.push('构件「' + cname + '」沿 ' + ['X', 'Y', 'Z'][idx] + ' 平移');
      }
    });
    // 铰点相对运动（无构件描述时补充）
    if (!parts.length) {
      const numbering = App.model.jointNumbering(ws);
      let bestJ = null, bestMag = 0, bestAx = 0;
      ws.joints.forEach((j) => {
        const base = built && built.jdof ? built.jdof(j.id, 'x') : 6 * N + 3 * ws.joints.indexOf(j);
        AX.forEach((ax, k) => {
          const mag = Math.abs(u[base + k] || 0);
          if (mag > bestMag) { bestMag = mag; bestJ = j.id; bestAx = k; }
        });
      });
      if (bestJ && bestMag > 1e-6) parts.push('铰点 ' + circled(numbering.numbers[bestJ] || 1) + ' 沿 ' + ['X', 'Y', 'Z'][bestAx] + ' 平移');
    }
    return { text: parts.length ? '内部机构：' + parts.slice(0, 3).join('；') : '内部机构（局部自由度）', rigid: false, overlap: 0, parts: parts.slice(0, 3) };
  }

  /* 逐条约束的独立性判定（改进 Gram-Schmidt，按用户建模顺序保留先出现的约束） */
  function classifyConstraints(ws, list, E, rankTol, nearTol) {
    const basis = [];
    const independent = [], redundant = [], near = [];
    list.forEach((cst, i) => {
      const raw = new Array(E);
      for (let k = 0; k < E; k++) raw[k] = cst.row[k] || 0;
      const v = normalize(raw);
      for (let j = 0; j < basis.length; j++) {
        const d = dot(basis[j], v);
        if (d === 0) continue;
        for (let k = 0; k < E; k++) v[k] -= d * basis[j][k];
      }
      const res = normVec(v);
      const info = {
        index: i, label: App.solver.constraintLabel(ws, cst),
        kind: cst.meta.type, residual: res
      };
      if (res < rankTol) {
        redundant.push(info);
      } else {
        if (res < nearTol) near.push(info);
        basis.push(normalize(v));
        independent.push(i);
      }
    });
    return { independent, redundant, near, basis, basisCount: basis.length };
  }

  /* 节点与载荷诊断：接地轴、悬空节点、受载节点 */
  function nodeDiagnostics(ws) {
    const numbering = App.model.jointNumbering(ws);
    const loaded = new Set();
    ws.loads.forEach((ld) => {
      const p = App.model.loadPoint(ws, ld);
      if (!p) return;
      ws.joints.forEach((j) => {
        if (Math.hypot(j.x - p.x, j.y - p.y, (j.z || 0) - (p.z || 0)) < 1e-6) loaded.add(j.id);
      });
    });
    ws.cylinders.forEach((cy) => {
      if (cy.role !== 'load') return;
      if (cy.jointA) loaded.add(cy.jointA);
      if (cy.jointB) loaded.add(cy.jointB);
    });
    const joints = ws.joints.map((j) => {
      const members = App.model.membersOfJoint(ws, j.id);
      const groundAxes = AX.filter((ax) => !!j['fixed' + ax.toUpperCase()] ||
        members.some((m) => m.hinge.dof && m.hinge.dof[ax] === false));
      const cylCount = ws.cylinders.filter((cy) => cy.jointA === j.id || cy.jointB === j.id).length;
      return {
        jointId: j.id,
        label: '铰点 ' + circled(numbering.numbers[j.id] || 1),
        members: members.length,
        groundAxes,
        grounded: groundAxes.length > 0,
        cylCount,
        loaded: loaded.has(j.id),
        isolated: members.length <= 1 && groundAxes.length === 0 && cylCount === 0
      };
    });
    return {
      joints,
      ungrounded: joints.filter((j) => !j.grounded).map((j) => j.label),
      isolated: joints.filter((j) => j.isolated).map((j) => j.label),
      loaded: joints.filter((j) => j.loaded).map((j) => j.label)
    };
  }

  function analyzeScope(ws, built, list, scope) {
    const E = built.E;
    const m = list.length;
    const C = [];
    list.forEach((cst) => {
      const row = new Array(E);
      for (let k = 0; k < E; k++) row[k] = cst.row[k] || 0;
      C.push(normalize(row));
    });
    const sv = L.svd(C);
    const s = sv.s || [];
    const s0 = s[0] || 0;
    const rankTol = 1e-10 * s0;
    const nearTol = 1e-6 * s0;
    let rank = 0, stableRank = 0;
    s.forEach((v) => { if (v > rankTol) rank++; if (v > nearTol) stableRank++; });
    const nearCount = Math.max(0, rank - stableRank);
    const mechanism = Math.max(0, E - rank);
    const redundancy = Math.max(0, m - rank);
    const minNonzero = rank > 0 ? s[rank - 1] : 0;
    const minRatio = s0 > 0 ? minNonzero / s0 : 0;
    const condition = rank > 0 && minNonzero > 1e-14 * s0 ? s0 / minNonzero : Infinity;
    const nearSingular = nearCount > 0 || (rank > 0 && minRatio < 1e-6);

    const cls = classifyConstraints(ws, list, E, rankTol, nearTol);
    const rigidModes = rigidBodyModes(ws, E, built);
    const nullBasis = nullspaceFromBasis(cls.basis, E);

    // 整体刚体自由度（6 个整体刚体模态中仍未被约束且相互独立的个数）
    const freeRigid = [];
    const rigidBasis = [];
    rigidModes.forEach((rm) => {
      let worst = 0;
      C.forEach((row) => { worst = Math.max(worst, Math.abs(dot(row, rm.raw))); });
      const free = worst <= 1e-7 * Math.max(1, s0);
      if (!free) return;
      let v = rm.vector.slice();
      rigidBasis.forEach((b) => { const d = dot(b, v); v = v.map((x, k) => x - d * b[k]); });
      if (normVec(v) > 0.9) {
        rigidBasis.push(normalize(v));
        freeRigid.push(rm.label);
      }
    });

    // 机构模态：先列出可解释的整体刚体运动，再对剩余零空间去掉刚体分量后描述内部机构
    const modes = freeRigid.map((label) => ({ text: label, rigid: true, overlap: 1, parts: [] }));
    nullBasis.forEach((raw) => {
      if (modes.length >= Math.max(mechanism, 12)) return;
      let v = raw.slice();
      rigidBasis.forEach((b) => { const d = dot(b, v); v = v.map((x, k) => x - d * b[k]); });
      if (normVec(v) < 1e-5) return;
      const desc = describeMode(ws, v, E, rigidModes, built);
      if (desc.rigid) {
        if (!modes.some((m) => m.text === desc.text)) modes.push(desc);
      } else modes.push(desc);
    });

    // 载荷相容性：外载需与全部机构模态正交才存在静力平衡解
    const f = built.f || new Float64Array(E);
    const fNorm = normVec(f);
    let loadIncompat = 0;
    if (mechanism > 0 && fNorm > 1e-12) {
      nullBasis.forEach((v) => {
        const nv = normVec(v);
        if (nv > 0) loadIncompat = Math.max(loadIncompat, Math.abs(dot(f, v)) / (fNorm * nv));
      });
    }

    let level, verdict;
    if (mechanism > 0 && redundancy > 0) { level = 'mixed'; verdict = '过约束 + 欠约束'; }
    else if (mechanism > 0) { level = 'under'; verdict = '欠约束 / 机构'; }
    else if (redundancy > 0) { level = 'over'; verdict = nearSingular ? '过约束（含近相关）' : '过约束'; }
    else { level = nearSingular ? 'near' : 'determinate'; verdict = nearSingular ? '静定 · 近奇异' : '静定'; }

    const warnings = [];
    if (redundancy > 0) warnings.push('存在 ' + redundancy + ' 个多余约束：' +
      cls.redundant.slice(0, 3).map((x) => x.label).join('；') + (cls.redundant.length > 3 ? ' 等' : '') + '。');
    if (mechanism > 0) warnings.push('存在 ' + mechanism + ' 个机构自由度' +
      (freeRigid.length ? '（含整体刚体运动：' + freeRigid.join('、') + '）' : '') + '。');
    if (nearSingular) warnings.push('约束矩阵接近奇异（最小非零奇异值比 ' + minRatio.toExponential(2) + '）：构形接近死点或约束近乎共线。');
    if (loadIncompat > 1e-6) warnings.push('当前外载与机构模态不相容（正交偏差 ' + loadIncompat.toExponential(2) + '）：一般载荷下无静力平衡解。');

    return {
      scope, label: scope === 'support' ? '支承约束（不含待求二力杆）' : '完整约束（含待求二力杆）',
      equations: E, constraints: m, rank, mechanism, redundancy, condition, minRatio,
      nearSingular, level, verdict, nearCount,
      redundant: cls.redundant, near: cls.near, independentCount: cls.independent.length,
      modes, freeRigid, nullity: nullBasis.length, loadIncompat, warnings
    };
  }

  function check(ws, options) {
    options = options || {};
    if (!ws || !ws.components || !ws.components.length) {
      return { empty: true, support: null, full: null, diagnostics: null, summary: '约束检查：工作区无构件。' };
    }
    const built = App.solver.buildSystem(ws);
    const supportList = built.constraints.filter((c) => c.meta.type !== 'cylinder');
    const fullList = built.constraints;
    const support = analyzeScope(ws, built, supportList, 'support');
    const full = analyzeScope(ws, built, fullList, 'full');
    const diagnostics = nodeDiagnostics(ws);
    return {
      empty: false, support, full, diagnostics,
      summary: summary({ empty: false, support, full })
    };
  }

  function summary(report) {
    if (!report || report.empty) return '约束检查：工作区无构件。';
    const s = report.support, f = report.full;
    return '约束检查：' + s.label.slice(0, 4) + ' ' + s.verdict +
      '（机构 ' + s.mechanism + ' / 多余 ' + s.redundancy + '）；' +
      f.label.slice(0, 4) + ' ' + f.verdict +
      '（机构 ' + f.mechanism + ' / 多余 ' + f.redundancy + '）';
  }

  App.constraintCheck = { check, summary, rigidBodyModes, describeMode };
})(typeof window !== 'undefined' ? window : globalThis);
