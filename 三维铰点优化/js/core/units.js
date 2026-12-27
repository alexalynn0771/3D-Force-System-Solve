/* units.js — 分项单位制（长度 / 质量 / 力 各自独立选择，时间固定 s）
 *   默认国际标准单位：m, kg, s, N
 *   兼容旧单位制 ID：t_m_kN（m,t,kN）、kg_mm_N（mm,kg,N）
 *   新复合键：<长度>_<质量>_s_<力>，如 m_kg_s_N、mm_t_s_kN
 * 换算：重力 F[force] = mass[mass] × massInKg × g[m/s²] / forceInN
 *   校验：t_m_kN → 1t×1000×9.80665/1000 = 9.80665 kN；kg_mm_N → 1×1×9.80665/1 = 9.80665 N
 * 显示小数位由状态 settings.decimals 统一控制（0–5，默认 1）。
 */
(function (root) {
  'use strict';
  const App = (root.App = root.App || {});

  const LENGTHS = { m: 1, mm: 0.001 };
  const MASSES = { kg: 1, t: 1000 };
  const FORCES = { N: 1, kN: 1000 };
  const LEGACY = {
    't_m_kN': { length: 'm', mass: 't', time: 's', force: 'kN' },
    'kg_mm_N': { length: 'mm', mass: 'kg', time: 's', force: 'N' },
    'kg_m_s_N': { length: 'm', mass: 'kg', time: 's', force: 'N' },
    'SI': { length: 'm', mass: 'kg', time: 's', force: 'N' }
  };

  function defaults() { return { length: 'm', mass: 'kg', time: 's', force: 'N' }; }

  /* 解析任意单位描述（对象 / 旧 ID / 复合键），返回合法分项字段 */
  function parse(spec) {
    if (spec && typeof spec === 'object') {
      return {
        length: LENGTHS[spec.length] ? spec.length : 'm',
        mass: MASSES[spec.mass] ? spec.mass : 'kg',
        time: 's',
        force: FORCES[spec.force] ? spec.force : 'N'
      };
    }
    if (typeof spec === 'string') {
      if (LEGACY[spec]) return Object.assign({}, LEGACY[spec]);
      const p = spec.split('_');
      if (p.length >= 3) {
        const length = p[0], mass = p[1];
        const force = p.length >= 4 ? p[3] : p[2];
        return {
          length: LENGTHS[length] ? length : 'm',
          mass: MASSES[mass] ? mass : 'kg',
          time: 's',
          force: FORCES[force] ? force : 'N'
        };
      }
    }
    return defaults();
  }

  function key(spec) {
    const f = parse(spec);
    return [f.length, f.mass, 's', f.force].join('_');
  }

  const cache = {};
  function build(spec) {
    const f = parse(spec);
    const id = [f.length, f.mass, 's', f.force].join('_');
    if (cache[id]) return cache[id];
    const lm = LENGTHS[f.length], mk = MASSES[f.mass], fn = FORCES[f.force];
    const stress = f.force + '/' + f.length + '²' + (f.force === 'N' && f.length === 'mm' ? ' (MPa)' : '');
    const sys = {
      id,
      label: [f.mass, f.length, 's', f.force].join(', '),
      length: f.length, force: f.force, mass: f.mass, time: 's',
      stress,
      area: f.length + '²',
      stiffness: f.force + '/' + f.length,
      moment: f.force + '·' + f.length,
      lengthInMeters: lm,
      massInKg: mk,
      forceInN: fn,
      forcePerMassLengthAccel: mk / fn,
      fields: { length: f.length, mass: f.mass, time: 's', force: f.force },
      gMeters: 9.80665
    };
    cache[id] = sys;
    return sys;
  }

  function get(spec) { return build(spec); }
  function fields(spec) { return parse(spec); }

  /* 重力加速度：输入为 m/s²，返回当前长度单位下的数值（length/s²） */
  function accelInLengthUnits(sys, gMeters) {
    return (gMeters !== undefined ? gMeters : sys.gMeters) / sys.lengthInMeters;
  }

  /* 质量(massUnit) × 重力加速度(m/s²) → 力(forceUnit)：与长度单位选择无关的物理换算式 */
  function weightForce(sys, mass, gMeters) {
    const g = (gMeters !== undefined ? gMeters : sys.gMeters);
    return mass * sys.massInKg * g / sys.forceInN;
  }

  /* 轴向刚度：E(force/length²) · A(length²) / L(length) → force/length */
  function axialStiffness(sys, E, A, L) {
    if (E == null || A == null || L == null || L <= 0) return null;
    return (E * A) / L;
  }

  function decimals(digits) {
    if (digits != null && isFinite(Number(digits))) return Math.max(0, Math.min(5, Number(digits)));
    const st = App.state && App.state.settings;
    const d = st && st.decimals;
    return (d == null || !isFinite(Number(d))) ? 1 : Math.max(0, Math.min(5, Number(d)));
  }

  function formatForce(sys, v, digits) {
    if (v == null || !isFinite(v)) return '—';
    return Number(v).toFixed(decimals(digits)) + ' ' + sys.force;
  }

  function formatLength(sys, v, digits) {
    if (v == null || !isFinite(v)) return '—';
    return Number(v).toFixed(decimals(digits)) + ' ' + sys.length;
  }

  App.units = {
    LENGTHS, MASSES, FORCES, defaults, parse, key, fields, get,
    accelInLengthUnits, weightForce, axialStiffness,
    decimals, formatForce, formatLength
  };
})(typeof window !== 'undefined' ? window : globalThis);
