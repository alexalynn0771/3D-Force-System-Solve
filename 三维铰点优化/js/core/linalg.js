/* linalg.js — 轻量线性代数（不依赖重型数学库）
 * 提供：矩阵基础运算、带主元高斯消元、Jacobi 特征分解、SVD(秩/条件数)、零空间。
 * 矩阵为 number[][]，向量为 number[]。
 */
(function (root) {
  'use strict';
  const App = (root.App = root.App || {});

  const EPS = 1e-12;

  function zeros(r, c) {
    const a = new Array(r);
    for (let i = 0; i < r; i++) a[i] = new Float64Array(c);
    return a;
  }
  function eye(n) {
    const a = zeros(n, n);
    for (let i = 0; i < n; i++) a[i][i] = 1;
    return a;
  }
  function clone(A) { return A.map((r) => Array.prototype.slice.call(r)); }
  function matVec(A, x) {
    const m = A.length, n = x.length, y = new Float64Array(m);
    for (let i = 0; i < m; i++) {
      let s = 0;
      const Ai = A[i];
      for (let j = 0; j < n; j++) s += Ai[j] * x[j];
      y[i] = s;
    }
    return y;
  }
  function matTVec(A, x) {
    const m = A.length, n = A[0].length, y = new Float64Array(n);
    for (let j = 0; j < n; j++) {
      let s = 0;
      for (let i = 0; i < m; i++) s += A[i][j] * x[i];
      y[j] = s;
    }
    return y;
  }
  function matMul(A, B) {
    const m = A.length, k = B.length, n = B[0].length, C = zeros(m, n);
    for (let i = 0; i < m; i++)
      for (let p = 0; p < k; p++) {
        const aip = A[i][p];
        if (aip === 0) continue;
        const Bp = B[p];
        for (let j = 0; j < n; j++) C[i][j] += aip * Bp[j];
      }
    return C;
  }
  function transpose(A) {
    const m = A.length, n = A[0].length, T = zeros(n, m);
    for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) T[j][i] = A[i][j];
    return T;
  }
  function dot(a, b) {
    let s = 0;
    for (let i = 0; i < a.length; i++) s += a[i] * b[i];
    return s;
  }
  function norm(a) { return Math.sqrt(dot(a, a)); }
  function maxAbs(A) {
    let m = 0;
    for (let i = 0; i < A.length; i++) {
      const row = A.length && A[i].length !== undefined ? A[i] : [A[i]];
      for (let j = 0; j < row.length; j++) m = Math.max(m, Math.abs(row[j]));
    }
    return m;
  }

  /* 带部分主元的高斯消元，求解 A x = b（A 为 m×n, m>=n 时取前 n 行） */
  function gaussianSolve(A, b, opts) {
    opts = opts || {};
    const tol = opts.tol || 1e-12;
    const m = A.length, n = b.length;
    const M = clone(A);
    const rhs = Float64Array.from(b);
    const pivots = [];
    let row = 0;
    const colOfRow = new Array(n).fill(-1);
    // 阈值按原始矩阵最大元相对判断，避免量级差异（如 mm 制大坐标）被误当零主元
    const scale0 = maxAbs(A) || 1;
    for (let col = 0; col < n && row < m; col++) {
      let piv = row, best = Math.abs(M[row][col]);
      for (let i = row + 1; i < m; i++) {
        const v = Math.abs(M[i][col]);
        if (v > best) { best = v; piv = i; }
      }
      if (best <= tol * scale0) { pivots.push(0); continue; }
      if (piv !== row) {
        const t = M[piv]; M[piv] = M[row]; M[row] = t;
        const tb = rhs[piv]; rhs[piv] = rhs[row]; rhs[row] = tb;
      }
      colOfRow[row] = col;
      pivots.push(M[row][col]);
      const inv = 1 / M[row][col];
      for (let i = row + 1; i < m; i++) {
        const f = M[i][col] * inv;
        if (f === 0) continue;
        for (let j = col; j < n; j++) M[i][j] -= f * M[row][j];
        rhs[i] -= f * rhs[row];
      }
      row++;
    }
    const rank = colOfRow.filter((c) => c >= 0).length;
    const x = new Float64Array(n);
    for (let i = rank - 1; i >= 0; i--) {
      const c = colOfRow[i];
      let s = rhs[i];
      for (let j = c + 1; j < n; j++) s -= M[i][j] * x[j];
      x[c] = s / M[i][c];
    }
    const resid = norm(matVec(A, x).map((v, i) => v - b[i]));
    return { x: Array.from(x), rank, pivots, residual: resid, fullRank: rank === n };
  }

  function solveLeastSquares(A, b) {
    const At = transpose(A);
    const G = matMul(At, A);
    const rhs = matTVec(A, b);
    return gaussianSolve(G, Array.from(rhs), { tol: 1e-10 });
  }

  /* Jacobi 特征分解（对称矩阵），返回按特征值降序排列的 {values, vectors}
   * vectors 为 n×n，第 j 列是 values[j] 对应的特征向量。 */
  function jacobiEigen(Ain, maxIter, tol) {
    maxIter = maxIter || 2000;
    tol = tol || 1e-13;
    const n = Ain.length;
    const a = clone(Ain);
    const v = eye(n);
    for (let iter = 0; iter < maxIter; iter++) {
      let p = 0, q = 1, max = 0;
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          const val = Math.abs(a[i][j]);
          if (val > max) { max = val; p = i; q = j; }
        }
      }
      const scale = Math.max(1, maxAbs(a));
      if (max <= tol * scale) break;
      const apq = a[p][q];
      const theta = (a[q][q] - a[p][p]) / (2 * apq || EPS);
      const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(1 + theta * theta));
      const c = 1 / Math.sqrt(1 + t * t);
      const s = t * c;
      // a[p][p], a[q][q]
      const h = t * apq;
      a[p][p] -= h;
      a[q][q] += h;
      a[p][q] = 0;
      a[q][p] = 0;
      // 其余行
      for (let k = 0; k < n; k++) {
        if (k === p || k === q) continue;
        const g = a[k][p], h2 = a[k][q];
        a[k][p] = c * g - s * h2;
        a[p][k] = a[k][p];
        a[k][q] = s * g + c * h2;
        a[q][k] = a[k][q];
      }
      // 特征向量
      for (let k = 0; k < n; k++) {
        const g = v[k][p], h2 = v[k][q];
        v[k][p] = c * g - s * h2;
        v[k][q] = s * g + c * h2;
      }
    }
    const idx = [];
    for (let i = 0; i < n; i++) idx.push(i);
    idx.sort((i, j) => a[j][j] - a[i][i]);
    const values = idx.map((i) => a[i][i]);
    const vectors = zeros(n, n);
    for (let j = 0; j < n; j++) {
      const src = idx[j];
      for (let i = 0; i < n; i++) vectors[i][j] = v[i][src];
    }
    return { values, vectors };
  }

  /* SVD：返回 { s, U, V }，s 长度 min(m,n)，V 的列是右奇异向量。
   * 采用单边 Jacobi（直接对 A 的列作正交旋转），不经过 AᵀA，避免病态/奇异矩阵
   * 在平方条件数下丢失小奇异值——这是区分"接近奇异"与"严格奇异"的关键。 */
  function svd(A) {
    const m = A.length, n = m ? A[0].length : 0;
    if (!m || !n) return { s: [], U: [], V: [], m, n };
    const B = zeros(m, n), V = eye(n);
    for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) B[i][j] = A[i][j];
    for (let sweep = 0; sweep < 80; sweep++) {
      let rotated = false;
      for (let p = 0; p < n - 1; p++) {
        for (let q = p + 1; q < n; q++) {
          let alpha = 0, beta = 0, gamma = 0;
          for (let i = 0; i < m; i++) {
            const bp = B[i][p], bq = B[i][q];
            alpha += bp * bp; beta += bq * bq; gamma += bp * bq;
          }
          const ab = Math.sqrt(alpha * beta);
          if (ab === 0 || Math.abs(gamma) <= 1e-15 * ab) continue;
          rotated = true;
          const zeta = (beta - alpha) / (2 * gamma);
          const t = (zeta >= 0 ? 1 : -1) / (Math.abs(zeta) + Math.sqrt(1 + zeta * zeta));
          const c = 1 / Math.sqrt(1 + t * t), s = c * t;
          for (let i = 0; i < m; i++) {
            const bp = B[i][p], bq = B[i][q];
            B[i][p] = c * bp - s * bq;
            B[i][q] = s * bp + c * bq;
          }
          for (let i = 0; i < n; i++) {
            const vp = V[i][p], vq = V[i][q];
            V[i][p] = c * vp - s * vq;
            V[i][q] = s * vp + c * vq;
          }
        }
      }
      if (!rotated) break;
    }
    const cols = [];
    for (let j = 0; j < n; j++) {
      let ss = 0;
      for (let i = 0; i < m; i++) ss += B[i][j] * B[i][j];
      cols.push({ j, s: Math.sqrt(ss) });
    }
    cols.sort((a, b) => b.s - a.s);
    const k = Math.min(m, n);
    const s = new Array(k), U = zeros(m, k), Vs = zeros(n, k);
    for (let jj = 0; jj < k; jj++) {
      const src = cols[jj].j, sj = cols[jj].s;
      s[jj] = sj;
      for (let i = 0; i < n; i++) Vs[i][jj] = V[i][src];
      if (sj > 0) for (let i = 0; i < m; i++) U[i][jj] = B[i][src] / sj;
    }
    return { s, U, V: Vs, m, n };
  }

  function rankOf(A, relTol) {
    const r = svd(A).s;
    if (!r.length) return 0;
    const tol = (relTol || 1e-9) * (r[0] || 1);
    let k = 0;
    for (let i = 0; i < r.length; i++) if (r[i] > tol) k++;
    return k;
  }

  function conditionOf(A) {
    const r = svd(A).s;
    if (!r.length || r[0] === 0) return Infinity;
    let smin = r[r.length - 1];
    for (let i = r.length - 1; i >= 0; i--) { if (r[i] > 1e-14 * r[0]) { smin = r[i]; break; } }
    return smin > 0 ? r[0] / smin : Infinity;
  }

  /* 右零空间：满足 C v = 0 的向量集合（C 为 mC×E）。返回 E 维基向量数组。 */
  function nullspace(C, E, relTol) {
    const Ct = transpose(C.length ? C : zeros(1, E));
    const G = matMul(Ct, C); // E×E
    const e = jacobiEigen(G);
    const tol = (relTol || 1e-9) * Math.max(1, e.values[0] || 1);
    const basis = [];
    for (let j = 0; j < E; j++) {
      if (Math.abs(e.values[j]) <= tol) {
        const v = new Array(E);
        for (let i = 0; i < E; i++) v[i] = e.vectors[i][j];
        basis.push(v);
      }
    }
    return basis;
  }

  App.linalg = {
    EPS, zeros, eye, clone, matVec, matTVec, matMul, transpose, dot, norm, maxAbs,
    gaussianSolve, solveLeastSquares, jacobiEigen, svd, rankOf, conditionOf, nullspace
  };
})(typeof window !== 'undefined' ? window : globalThis);
