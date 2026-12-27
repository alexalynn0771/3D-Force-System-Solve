/* solver.js — 空间多铰点刚体杆系静力求解核（路线 A：空间刚体 6DOF）
 *
 * 力学抽象：
 *   广义坐标 q = [每个刚体(ux,uy,uz,rx,ry,rz), 每个铰节点(ux,uy,uz)]
 *   E = 6N + 3M。铰点把"刚体上的固连点"与"铰节点"用三条位移耦合约束相连（销传力不传矩）。
 *   刚体上一点位移 u(p) = u₀ + ω × r，r = p − ref（ref = 该刚体首个铰点）。
 *     ω × r = (ωy·rz−ωz·ry, ωz·rx−ωx·rz, ωx·ry−ωy·rx)
 *   自由度：铰节点 X/Y/Z 锁定作用于节点；RX/RY/RZ 锁定作用于刚体对应 ω 分量。
 *   待求二力杆 = 刚性二力杆 → 沿三维轴线位移约束，乘子即轴力（拉为正）。
 *
 * 静定：A λ = −f_ext，A = Cᵀ；校核用虚功法独立复算轴力。
 * 非静定：小位移线弹性刚度法 K q = f_ext，K = Σ k cᵀc，刚性约束用大刚度罚函数。
 * 严格奇异/欠约束：SVD 伪逆给最小范数解或判机构。
 */
(function (root) {
  'use strict';
  const App = (root.App = root.App || {});
  const L = App.linalg;
  const V = App.vec3;

  /* 装配约束矩阵与外载向量：供静力求解与约束检查共用，保证两者口径完全一致。 */
  function buildSystem(ws) {
    const sys = App.units.get(ws.unitSystemId);
    const N = ws.components.length;
    const M = ws.joints.length;
    const E = 6 * N + 3 * M;
    const warnings = [];
    if (N === 0) return { empty: true, E: 0, m: 0, constraints: [], f: new Float64Array(0), At: [], warnings, refs: {}, jointIndex: {}, jdof: null };

    const jointIndex = {};
    ws.joints.forEach((j, i) => { jointIndex[j.id] = i; });
    const jdof = (jid, d) => 6 * N + 3 * jointIndex[jid] + (d === 'x' ? 0 : d === 'y' ? 1 : 2);
    const refs = {};
    ws.components.forEach((c, b) => {
      const first = c.hinges.length ? App.model.jointById(ws, c.hinges[0].jointId) : null;
      refs[b] = first ? V.v(first.x, first.y, first.z || 0) : V.v(0, 0, 0);
    });

    const constraints = [];
    function addConstraint(row, meta, kind) { constraints.push({ row, meta, kind: kind || 'rigid' }); }

    /* 刚体 b 上一点 p 沿 dir 的位移行：u = u₀ + ω × r */
    function bodyPointRow(b, p, dir) {
      const row = new Float64Array(E);
      const r = V.sub(p, refs[b]);
      const di = dir === 'x' ? 0 : dir === 'y' ? 1 : 2;
      row[6 * b + di] = 1;
      // ω × r 的分量对 (rx,ry,rz) 的系数
      if (di === 0) { row[6 * b + 4] = r.z; row[6 * b + 5] = -r.y; }        // ωy·rz − ωz·ry
      else if (di === 1) { row[6 * b + 5] = r.x; row[6 * b + 3] = -r.z; }    // ωz·rx − ωx·rz
      else { row[6 * b + 3] = r.y; row[6 * b + 4] = -r.x; }                  // ωx·ry − ωy·rx
      return row;
    }

    // 1) 刚体铰点 ↔ 铰节点 位移耦合（销）：三方向
    ws.components.forEach((c, b) => {
      c.hinges.forEach((h) => {
        const p = App.model.jointById(ws, h.jointId);
        if (!p) return;
        ['x', 'y', 'z'].forEach((dir) => {
          const row = bodyPointRow(b, V.v(p.x, p.y, p.z || 0), dir);
          row[jdof(h.jointId, dir)] = -1;
          addConstraint(row, { type: 'pin', body: b, hinge: h.id, dir }, 'rigid');
        });
      });
    });

    // 2) 铰节点接地（X/Y/Z 锁定：任一成员铰锁定即生效）
    ws.joints.forEach((j) => {
      const mem = App.model.membersOfJoint(ws, j.id);
      ['x', 'y', 'z'].forEach((dir) => {
        const key = 'fixed' + dir.toUpperCase();
        const locked = !!j[key] || mem.some((m) => m.hinge.dof && m.hinge.dof[dir] === false);
        if (locked) {
          const row = new Float64Array(E);
          row[jdof(j.id, dir)] = 1;
          addConstraint(row, { type: 'ground', joint: j.id, dir }, 'rigid');
        }
      });
    });

    // 3) 转动锁（作用于具体刚体的 ω 分量，单点锁定即锁定该刚体对应转动）
    const RIDX = { rx: 3, ry: 4, rz: 5 };
    ws.components.forEach((c, b) => {
      ['rx', 'ry', 'rz'].forEach((dir) => {
        const locked = c.hinges.filter((h) => h.dof && h.dof[dir] === false);
        if (!locked.length) return;
        if (locked.length > 1) warnings.push(`${c.name} 有 ${locked.length} 个铰点锁定 ${dir.toUpperCase()}：刚体转动为整体自由度，重复锁定按一次处理。`);
        const row = new Float64Array(E);
        row[6 * b + RIDX[dir]] = 1;
        addConstraint(row, { type: 'rotLock', body: b, dir }, 'rigid');
      });
    });

    // 4) 待求二力杆：轴向位移约束，乘子 = 轴力（拉为正）
    ws.cylinders.forEach((cy) => {
      if (cy.role !== 'unknown') return;
      const A = App.model.jointById(ws, cy.jointA), B = App.model.jointById(ws, cy.jointB);
      if (!A || !B) { warnings.push(`${cy.name} 的端点铰点缺失，已忽略。`); return; }
      const va = V.v(A.x, A.y, A.z || 0), vb = V.v(B.x, B.y, B.z || 0);
      const len = V.dist(va, vb);
      if (len < 1e-9) { warnings.push(`${cy.name} 两端铰点重合，已忽略。`); return; }
      const n = V.scale(V.sub(vb, va), 1 / len);
      const row = new Float64Array(E);
      ['x', 'y', 'z'].forEach((dir, i) => {
        row[jdof(cy.jointA, dir)] += n[dir];
        row[jdof(cy.jointB, dir)] -= n[dir];
      });
      const k = App.units.axialStiffness(sys, cy.E, cy.A, cy.initialLength || len);
      addConstraint(row, { type: 'cylinder', cylinderId: cy.id, nx: n.x, ny: n.y, nz: n.z, k, len }, 'cylinder');
    });

    // 5) 外载荷向量 f_ext
    const f = new Float64Array(E);
    const ddir = V.normalize(V.v((ws.gravity.dir || {}).x, (ws.gravity.dir || {}).y, (ws.gravity.dir || {}).z === undefined ? -1 : ws.gravity.dir.z));
    function addBodyForce(b, F, point) {
      f[6 * b] += F.x; f[6 * b + 1] += F.y; f[6 * b + 2] += F.z;
      const r = V.sub(point, refs[b]);
      const tau = V.cross(r, F);
      f[6 * b + 3] += tau.x; f[6 * b + 4] += tau.y; f[6 * b + 5] += tau.z;
    }
    // 全局加速度载荷（作用于质心，受启用开关控制）
    if (ws.gravity.enabled !== false && Math.abs(ws.gravity.gMeters || 0) > 1e-12) {
      ws.components.forEach((c, b) => {
        const mres = App.model.effectiveMass(ws, c, ws.gravity.gMeters);
        if (mres.force === 0) return;
        addBodyForce(b, V.scale(ddir, mres.force), mres.com);
      });
    }
    // 普通外力（作用于铰点 / 骨架边 / 显式点）
    ws.loads.forEach((ld) => {
      const c = App.model.componentById(ws, ld.componentId);
      if (!c) return;
      const b = ws.components.indexOf(c);
      const p = App.model.loadPoint(ws, ld);
      if (!p) return;
      addBodyForce(b, V.v(ld.fx || 0, ld.fy || 0, ld.fz || 0), p);
    });
    // 载荷二力杆：已知推力（拉为正），作用于两端铰节点
    ws.cylinders.forEach((cy) => {
      if (cy.role !== 'load') return;
      const A = App.model.jointById(ws, cy.jointA), B = App.model.jointById(ws, cy.jointB);
      if (!A || !B) return;
      const len = V.dist(V.v(A.x, A.y, A.z || 0), V.v(B.x, B.y, B.z || 0));
      if (len < 1e-9) return;
      const n = V.scale(V.sub(V.v(B.x, B.y, B.z || 0), V.v(A.x, A.y, A.z || 0)), 1 / len);
      const Fv = V.scale(n, cy.givenForce || 0);
      ['x', 'y', 'z'].forEach((dir) => {
        f[jdof(cy.jointA, dir)] += Fv[dir];
        f[jdof(cy.jointB, dir)] -= Fv[dir];
      });
    });

    const m = constraints.length;
    const At = L.zeros(E, m);
    constraints.forEach((cst, k) => { for (let i = 0; i < E; i++) At[i][k] = cst.row[i]; });
    return { empty: false, E, m, constraints, f, At, warnings, refs, jointIndex, jdof };
  }

  /* 约束条目中文标签：用于约束检查报告定位冗余 / 近相关约束 */
  function constraintLabel(ws, cst) {
    const meta = cst.meta || {};
    const AX = { x: 'X', y: 'Y', z: 'Z', rx: 'RX', ry: 'RY', rz: 'RZ' };
    const circled = (n) => (n >= 1 && n <= 20 ? String.fromCharCode(0x2460 + n - 1) : '(' + n + ')');
    const num = (jid) => (App.model.jointNumbering(ws).numbers[jid] || 1);
    if (meta.type === 'ground') return '接地：铰点 ' + circled(num(meta.joint)) + ' ' + AX[meta.dir] + ' 锁';
    if (meta.type === 'rotLock') {
      const c = App.model.componentById(ws, meta.body);
      return '锁转：' + (c ? c.name : '构件 ' + meta.body) + ' ' + AX[meta.dir];
    }
    if (meta.type === 'cylinder') {
      const cy = App.model.cylinderById(ws, meta.cylinderId);
      return '待求二力杆：' + (cy ? cy.name : meta.cylinderId) + ' 轴向';
    }
    if (meta.type === 'pin') {
      const c = App.model.componentById(ws, meta.body);
      return '铰接：' + (c ? c.name : '构件 ' + meta.body) + ' 铰点 ' + circled(num(meta.hinge)) + ' ' + AX[meta.dir];
    }
    return meta.type || '约束';
  }

  function analyze(ws, options) {
    options = options || {};
    const built = buildSystem(ws);
    if (built.empty) return { status: 'empty', warnings: ['工作区中没有构件。'], cylinders: {}, equations: 0, unknowns: 0 };
    const { E, m, constraints, f, At, warnings } = built;
    const sv = L.svd(At);
    let rank = 0, cond = Infinity;
    const relTol = 1e-12;
    if (sv.s.length) {
      const tol = relTol * (sv.s[0] || 1);
      sv.s.forEach((s) => { if (s > tol) rank++; });
      cond = sv.s[0] && sv.s[sv.s.length - 1] > 1e-14 * sv.s[0]
        ? sv.s[0] / sv.s[sv.s.length - 1] : Infinity;
    }
    const mech = Math.max(0, E - rank);
    const redundant = Math.max(0, m - rank);

    const out = {
      status: '', equations: E, unknowns: m, rank, condition: cond,
      mechanismCount: mech, redundancy: redundant, warnings, dimension: 3,
      cylinders: {}, reactions: [], forceVector: f, virtualWorkCheck: null,
      residual: null, q: null, matrix: At, singularValues: sv.s
    };
    const forceMap = (lambda) => {
      const map = {};
      constraints.forEach((cst, k) => { if (cst.meta.type === 'cylinder') map[cst.meta.cylinderId] = lambda[k]; });
      return map;
    };

    if (m < E) {
      const ls = pinvSolve(At, Array.from(f).map((v) => -v));
      const fscale = Math.max(1, L.norm(f));
      const compatible = ls.residual <= 1e-6 * fscale;
      const hasForceUnknown = ws.cylinders.some((cy) => cy.role === 'unknown');
      if (compatible && hasForceUnknown) {
        out.status = 'underdetermined'; out.lambda = ls.x; out.residual = ls.residual;
        warnings.push(`约束不足：方程 ${E} 个、未知反力 ${m} 个（机构自由度 ${Math.max(1, mech)}）。当前载荷下存在平衡解但不唯一，已按最小范数继续计算，结果仅供参考。`);
        finishCylinders(out, ws, constraints, ls.x, forceMap(ls.x));
      } else {
        out.status = 'mechanism';
        warnings.push(`约束不足：方程 ${E} 个、未知反力 ${m} 个（机构自由度 ${mech}）。一般载荷下不存在静力平衡解。`);
        finishCylinders(out, ws, constraints, null, null);
      }
      return out;
    }
    if (m === E) {
      const sol = L.gaussianSolve(At, Array.from(f).map((v) => -v), { tol: 1e-14 });
      out.residual = sol.residual;
      out.rank = sol.fullRank ? E : sol.rank;
      const scaleA = L.maxAbs(At) || 1;
      let minPiv = Infinity;
      (sol.pivots || []).forEach((pv) => { if (pv) minPiv = Math.min(minPiv, Math.abs(pv)); });
      const pivRatio = isFinite(minPiv) ? minPiv / scaleA : 0;
      if (sol.fullRank) {
        out.lambda = sol.x;
        const forces = forceMap(sol.x);
        const fscale = Math.max(1, L.norm(f));
        const relRes = sol.residual / fscale;
        const ill = !isFinite(cond) || cond > 1e6 || pivRatio < 1e-6 || !(pivRatio > 0);
        if (ill || relRes > 1e-6) {
          out.status = 'near_singular';
          warnings.push(`系数矩阵接近奇异（最小主元相对量 ${pivRatio.toExponential(2)}，条件数 ${isFinite(cond) ? cond.toExponential(2) : '∞'}）：构形接近死点或几何近乎共线，已按数值解继续计算。` +
            (relRes > 1e-6 ? ` 平衡残差 ${sol.residual.toExponential(2)}。` : ''));
        } else {
          out.status = 'determinate';
          out.virtualWorkCheck = virtualWork(constraints, f, E, forces, warnings);
        }
        finishCylinders(out, ws, constraints, sol.x, forces);
        return out;
      }
      const ls = pinvSolve(At, Array.from(f).map((v) => -v));
      out.residual = ls.residual;
      const fscale = Math.max(1, L.norm(f));
      if (ls.residual <= 1e-6 * fscale) {
        out.status = 'singular'; out.lambda = ls.x;
        warnings.push(`系数矩阵奇异/秩亏（秩 ${sol.rank}/${E}）：平衡解不唯一，已给出最小范数数值解。`);
        finishCylinders(out, ws, constraints, ls.x, forceMap(ls.x));
      } else {
        out.status = 'mechanism';
        warnings.push(`平衡方程组不相容（残差 ${ls.residual.toExponential(2)}）：当前载荷下无静力平衡解。`);
        finishCylinders(out, ws, constraints, null, null);
      }
      return out;
    }

    // 非静定：小位移线弹性刚度法
    const missing = constraints.filter((cst) => cst.meta.type === 'cylinder' && (cst.meta.k == null));
    if (missing.length) {
      out.status = 'indeterminate_missing';
      warnings.push(`判别为非静定（多余约束 ${redundant} 个）。需补填以下二力杆的弹性模量 E 与截面积 A：` +
        missing.map((c) => App.model.cylinderById(ws, c.meta.cylinderId).name).join('、') + '。未给出结果。');
      warnings.push('刚度法基于当前构形的小位移线弹性假设；大位移与几何非线性不在本阶段范围。');
      finishCylinders(out, ws, constraints, null, null);
      return out;
    }
    warnings.push('判别为非静定，按当前构形的小位移线弹性刚度法求解；大位移与几何非线性不在本阶段范围。');
    let kRef = 1;
    constraints.forEach((cst) => { if (cst.meta.type === 'cylinder' && cst.meta.k != null) kRef = Math.max(kRef, Math.abs(cst.meta.k)); });
    const penalty = kRef * 1e5;
    const K = L.zeros(E, E);
    const ks = constraints.map((cst) => (cst.meta.type === 'cylinder' ? cst.meta.k : penalty));
    constraints.forEach((cst, k) => {
      const kk = ks[k], row = cst.row;
      for (let i = 0; i < E; i++) {
        if (row[i] === 0) continue;
        for (let j = 0; j < E; j++) { if (row[j] === 0) continue; K[i][j] += kk * row[i] * row[j]; }
      }
    });
    const cnd = L.conditionOf(K);
    out.stiffnessCondition = cnd;
    if (cnd > 1e12) warnings.push(`刚度矩阵条件数 ${cnd.toExponential(2)} 偏大，罚函数结果可能失真。`);
    const qsol = L.gaussianSolve(K, Array.from(f), { tol: 1e-14 });
    if (!qsol.fullRank) warnings.push(`刚度矩阵秩亏（秩 ${qsol.rank}/${E}），存在无约束刚体位移，结果不可靠。`);
    out.q = qsol.x;
    const lambda = constraints.map((cst, k) => -ks[k] * L.dot(cst.row, qsol.x));
    out.lambda = lambda;
    const forces = {};
    constraints.forEach((cst, k) => { if (cst.meta.type === 'cylinder') forces[cst.meta.cylinderId] = lambda[k]; });
    out.residual = L.norm(L.matVec(K, qsol.x).map((v, i) => v - f[i]));
    let worstGround = 0;
    constraints.forEach((cst) => { if (cst.meta.type === 'ground') worstGround = Math.max(worstGround, Math.abs(L.dot(cst.row, qsol.x))); });
    if (worstGround > 1e-3) warnings.push(`接地位移残差 ${worstGround.toExponential(2)}（罚函数近似），请检查单位量级。`);
    out.status = 'indeterminate';
    finishCylinders(out, ws, constraints, lambda, forces);
    return out;
  }

  function pinvSolve(A, b) {
    const sv = L.svd(A);
    const mRows = A.length, nCols = mRows ? A[0].length : 0;
    const s = sv.s || [];
    const tol = 1e-12 * (s[0] || 1);
    const x = new Array(nCols).fill(0);
    const U = sv.U, Vv = sv.V;
    for (let j = 0; j < s.length; j++) {
      if (!(s[j] > tol)) continue;
      let c = 0;
      for (let i = 0; i < U.length; i++) c += U[i][j] * b[i];
      c /= s[j];
      for (let i = 0; i < nCols; i++) x[i] += Vv[i][j] * c;
    }
    const ax = L.matVec(A, x);
    let res2 = 0;
    for (let i = 0; i < mRows; i++) { const d = ax[i] - b[i]; res2 += d * d; }
    return { x, residual: Math.sqrt(res2), rank: s.filter((v) => v > tol).length };
  }

  /* 虚功校核：释放某待求二力杆后取机构虚位移 v（满足其余约束），N_vw=−(f·v)/(c·v) */
  function virtualWork(constraints, f, E, N, warnings) {
    const per = [];
    let maxRel = 0;
    constraints.forEach((cst, k) => {
      if (cst.meta.type !== 'cylinder') return;
      const rows = [];
      constraints.forEach((o, kk) => { if (kk !== k) rows.push(o.row); });
      if (!rows.length) return;
      const basis = L.nullspace(rows, E);
      const denominator = basis.map((v) => L.dot(cst.row, v));
      const filtered = basis.map((v, i) => ({ v, den: denominator[i] })).filter((o) => Math.abs(o.den) > 1e-8);
      if (!filtered.length) return;
      filtered.sort((a, b) => Math.abs(b.den) - Math.abs(a.den));
      const best = filtered[0];
      const nvw = -L.dot(f, best.v) / best.den;
      const ref = N[cst.meta.cylinderId];
      const rel = Math.abs(ref) > 1e-9 ? Math.abs(nvw - ref) / Math.abs(ref) : Math.abs(nvw - ref);
      maxRel = Math.max(maxRel, rel);
      per.push({ cylinderId: cst.meta.cylinderId, matrix: ref, virtualWork: nvw, relError: rel });
    });
    if (per.length) warnings.push(`虚功独立校核完成，最大相对偏差 ${(maxRel * 100).toFixed(6)}%。`);
    return { maxRelError: maxRel, per };
  }

  function finishCylinders(out, ws, constraints, lambda, N) {
    let fscale = 1;
    if (out.forceVector) for (let i = 0; i < out.forceVector.length; i++) fscale = Math.max(fscale, Math.abs(out.forceVector[i]));
    const viewed = new Set();
    ws.cylinders.forEach((cy) => {
      if (N && N[cy.id] != null && Math.abs(N[cy.id]) > 1e4 * fscale && !viewed.has('sensitive')) {
        viewed.add('sensitive');
        out.warnings.push(`轴力量级远超外载荷，构形可能接近死点，结果对几何极其敏感。`);
      }
      const meta = out.cylinders[cy.id] = {
        name: cy.name, role: cy.role, N: null, limited: false, level: 'normal',
        limit: null, ratio: null, color: cy.color
      };
      if (cy.role === 'load') { meta.N = cy.givenForce || 0; meta.level = 'load'; return; }
      if (N && N[cy.id] != null && isFinite(N[cy.id])) meta.N = N[cy.id];
      const val = meta.N;
      if (val == null || !isFinite(val)) return;
      const lim = val >= 0 ? cy.tensionLimit : cy.compressionLimit;
      if (lim == null || !(lim > 0)) return;
      meta.limited = true; meta.limit = lim;
      const ratio = Math.abs(val) / lim;
      meta.ratio = ratio;
      meta.level = ratio > 1 ? 'red' : ratio >= 0.85 ? 'orange' : 'normal';
    });
    if (lambda) constraints.forEach((cst, k) => out.reactions.push({ type: cst.meta.type, meta: cst.meta, lambda: lambda[k] }));
  }

  App.solver = { analyze, buildSystem, constraintLabel };
})(typeof window !== 'undefined' ? window : globalThis);
