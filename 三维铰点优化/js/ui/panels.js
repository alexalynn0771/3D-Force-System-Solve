/* panels.js — 三维右侧面板（构件 / 二力杆 / 外力 / 结果 四标签页）
 * 结构与二维方案对齐；自由度扩为 X/Y/Z/RX/RY/RZ，坐标与加速度方向含 Z。
 */
(function (root) {
  'use strict';
  const App = (root.App = root.App || {});
  const M = App.model, S = App.state;
  const $ = (id) => typeof document !== 'undefined' && document.getElementById ? document.getElementById(id) : null;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v) => (v === '' || v == null ? null : Number(v));
  /* 全局显示小数位数（settings.decimals：0–5，默认 1） */
  const decDigits = () => {
    const d = S && S.settings ? S.settings.decimals : undefined;
    return (d == null || !isFinite(Number(d))) ? 1 : Math.max(0, Math.min(5, Number(d)));
  };
  const fmtVal = (v) => {
    if (v === '' || v == null || !isFinite(Number(v))) return '';
    return Number(v).toFixed(decDigits());
  };
  const stepStr = () => { const d = decDigits(); return d === 0 ? '1' : Math.pow(10, -d).toFixed(d); };
  const roundDec = (v) => {
    const n = Number(v); if (!isFinite(n)) return n;
    const p = Math.pow(10, decDigits());
    return Math.round(n * p) / p;
  };
  const circled = (n) => (n >= 1 && n <= 20 ? String.fromCharCode(0x2460 + n - 1) : '(' + n + ')');
  function fitTextCh(s) {
    let n = 0;
    for (const ch of String(s == null ? '' : s)) {
      const code = ch.charCodeAt(0);
      if (code > 255) n += 1.85;        // 中文字符约 1.85ch
      else if (ch === ' ') n += 0.5;
      else n += 0.95;
    }
    // 收紧余量：仅留少量光标位，宽度随内容自适应，减少浪费
    return Math.round((Math.max(2, n) + 0.45) * 10) / 10;
  }
  /* 顶栏下拉框宽度适应当前所选文本的实际像素宽度（文本测宽 + 左右内边距与箭头，防止 m/mm 等显示不全） */
  function fitSelectWidth(el) {
    if (!el || !el.style) return;
    let txt = '';
    try {
      const opt = el.options && el.selectedIndex != null ? el.options[el.selectedIndex] : null;
      txt = String(opt ? opt.text : (el.value == null ? '' : el.value));
    } catch (e) { txt = String(el.value == null ? '' : el.value); }
    let tw = 0;
    try {
      if (typeof document !== 'undefined' && document.createElement && document.body) {
        // 用与下拉框相同的字体在离屏画布上量文本宽度
        const cv = document.createElement('canvas');
        const ctx = cv && cv.getContext ? cv.getContext('2d') : null;
        if (ctx && ctx.measureText && typeof getComputedStyle === 'function') {
          const cs = getComputedStyle(el);
          ctx.font = (cs.fontSize || '12px') + ' ' + (cs.fontFamily || 'sans-serif');
          tw = ctx.measureText(txt).width || 0;
        }
      }
    } catch (e) { tw = 0; }
    if (!(tw > 0)) tw = txt.length * 9; // 非浏览器环境（无 canvas 测宽）兜底
    el.style.width = Math.ceil(tw + 34) + 'px';
  }

  /* 全局原点坐标栏锁定：原点铰点默认不可直接改坐标 */
  function originIdOf(ws) { return (ws && ws.globalOrigin && ws.globalOrigin.jointId) || null; }
  function isOriginJoint(ws, jid) { return !!jid && originIdOf(ws) === jid; }
  function isOriginUnlocked(jid) { return !!(S.originUnlocked && S.originUnlocked[jid]); }
  function originLockAttrs(ws, jid) {
    if (!isOriginJoint(ws, jid)) return { attr: '', title: '' };
    const unlocked = isOriginUnlocked(jid);
    return {
      attr: unlocked ? '' : ' disabled',
      title: unlocked ? '全局原点坐标已解锁：修改后所有铰点同步平移；右键此栏重新锁定' : '全局原点坐标锁定为 0,0,0；右键此栏解锁后才能编辑'
    };
  }
  function editJointCoord(ws, j, axis, val) {
    const nv = roundDec(val);
    if (!isFinite(nv)) return false;
    if (isOriginJoint(ws, j.id)) {
      if (!isOriginUnlocked(j.id)) return false;
      const d = nv - j[axis];
      if (Math.abs(d) < 1e-12) return false;
      if (axis === 'x') M.translateWorkspace(ws, d, 0, 0);
      else if (axis === 'y') M.translateWorkspace(ws, 0, d, 0);
      else M.translateWorkspace(ws, 0, 0, d);
      return true;
    }
    j[axis] = nv;
    return true;
  }

  /* 构件标签上的坐标锁图标：解锁=打开挂锁，锁定=白色闭锁 + 深色小圆底 */
  function lockSvg(locked) {
    if (locked) {
      return '<svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
        '<rect x="3.4" y="7" width="9.2" height="6.6" rx="1.6" fill="currentColor"/>' +
        '<path d="M5.4 7V5.1a2.6 2.6 0 0 1 5.2 0V7"/></svg>';
    }
    return '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
      '<rect x="3.4" y="7" width="9.2" height="6.6" rx="1.6"/>' +
      '<path d="M5.4 7V5.1a2.6 2.6 0 0 1 4.9-1.2"/></svg>';
  }

  /* 垃圾桶图标（无外边框，尺寸/圆形悬停与锁图标统一） */
  function delSvg() {
    return '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M3.2 4.6h9.6"/>' +
      '<path d="M6.2 4.6V3.4c0-.5.4-.9.9-.9h1.8c.5 0 .9.4.9.9v1.2"/>' +
      '<path d="M4.4 4.6l.5 7.1c0 .6.5 1 1.1 1h4c.6 0 1.1-.4 1.1-1l.5-7.1"/>' +
      '<path d="M6.6 7v3.4M9.4 7v3.4"/></svg>';
  }

  /* 二力杆 / 外力条目（只读）：构件管理（选中 / 改名 / 坐标锁 / 复制 / 删除 / 排序 / 组合）已统一到模型树 */
  function entityChips(items, activeId, kind) {
    if (!items.length) return '<div class="mini">尚无' + (kind === 'component' ? '构件' : kind === 'cylinder' ? '二力杆' : '外力') + '。</div>';
    return '<div class="chip-list">' + items.map((o, i) => {
      const label = esc(o.name || (kind === 'load' ? '外力 ' + (i + 1) : kind + ' ' + (i + 1)));
      return '<button class="chip ' + (o.id === activeId ? 'active' : '') + '" data-pick="' + kind + '" data-id="' + esc(o.id) + '">' + label + '</button>';
    }).join('') + '</div>';
  }

  function groupPanel(ws, g) {
    const members = g.componentIds.map((id) => M.componentById(ws, id)).filter(Boolean);
    let h = '<div class="sec"><div class="sec-title">组合体 · ' + esc(g.name || '组合体') + ' <span class="mini">' + members.length + ' 个构件</span></div>' +
      '<div class="panel-card" style="margin-bottom:6px"><div class="mini" style="margin-bottom:4px">在画布中拖动任一成员铰点即可整体移动组合体；在模型树组件行点击三角可展开 / 收起成员。</div>';
    members.forEach((c) => {
      h += '<div class="group-member"><span class="group-member-dot" style="background:' + esc(c.color || '#64748b') + '"></span><span>' + esc(c.name) + '</span></div>';
    });
    h += '</div><button class="btn ghost small danger" data-act="dissolveGroup" data-gid="' + esc(g.id) + '">解散该组合体</button></div>';
    return h;
  }

  /* 切换某构件某铰点的某自由度：自由(true) ↔ 锁定(false)；返回切换后的自由状态（null 表示无效） */
  function toggleHingeDof(ws, componentId, i, ax) {
    const c = M.componentById(ws, componentId);
    const h2 = c && c.hinges[Number(i)];
    if (!h2) return null;
    // 共铰点的自由度是节点级状态：取实际生效状态后反转，并同步写入该铰点全部成员
    const cur = M.jointDof(ws, h2.jointId);
    const next = cur[ax] === false; // 锁定(false) → 解锁(true)；自由(true) → 锁定(false)
    return M.setJointDof(ws, h2.jointId, ax, next);
  }

  function setTab(tab) { S.tab = tab; refreshPanels(); }

  /* 属性栏（独立一栏，常驻）与右栏分析标签（求解结果 / 约束检查 / 铰点优化）分开渲染 */
  function refreshPanels() {
    const prop = $('tabContent');
    if (prop) {
      if (S.tab === 'cylinder') prop.innerHTML = cylinderPanel();
      else if (S.tab === 'load') prop.innerHTML = loadPanel();
      else prop.innerHTML = componentPanel();
    }
    const rt = (App.workbench && App.workbench.ui && App.workbench.ui.rightTab) || 'result';
    const rbox = $('rightContent');
    if (rbox) {
      if (rt === 'check') rbox.innerHTML = App.constraintPanel ? App.constraintPanel.panelHtml() : '<div class="mini">约束检查模块未加载。</div>';
      else if (rt === 'result') rbox.innerHTML = resultPanel();
    }
  }

  function componentPanel() {
    const ws = S.current();
    if (!ws) return '<div class="mini">请先新建工作区。</div>';
    const groups = M.ensureGroups ? M.ensureGroups(ws) : (ws.componentGroups || []);
    const sg = S.selection.groupId ? groups.find((g) => g.id === S.selection.groupId) : null;
    if (sg && !S.selection.componentId) return groupPanel(ws, sg);
    const c = M.componentById(ws, S.selection.componentId);
    if (!c) {
      if (!ws.components.length) {
        return '<div class="sec"><div class="sec-title">工作区为空</div>' +
          '<div class="mini">点击模型树「构件 ＋」添加构件；构件的新增、改名、坐标锁、复制、删除与排序均在模型树完成。</div></div>';
      }
      return '<div class="sec"><div class="sec-title">未选中对象</div>' +
        '<div class="mini">在模型树中点选构件 / 铰点，或在图形窗口中单击铰点 / 二力杆。单击空白处可取消选择。</div></div>';
    }
    const sys = App.units.get(ws.unitSystemId);
    const numbering = M.jointNumbering(ws);
    const step = stepStr();
    // 构件列表管理（选中 / 改名 / 坐标锁 / 复制 / 删除 / 排序 / 组合）统一由模型树承担，属性栏只保留当前构件详情
    let h = '';

    // 铰点与自由度：每个铰点两行（坐标 / 6 自由度锁按钮：解锁=自由，上锁=约束）；数值与步长随全局小数位
    h += '<div class="sec"><div class="sec-title">铰点与自由度（解锁=自由，上锁=约束）</div>';
    c.hinges.forEach((hinge, i) => {
      const j = M.jointById(ws, hinge.jointId);
      if (!j) return;
      const memCount = M.membersOfJoint(ws, j.id).length;
      const la = originLockAttrs(ws, j.id);
      // 构件坐标锁（工作区构件标签右侧锁图标）生效时，本构件铰点坐标栏全部禁用变灰
      const compLocked = !!c.coordLocked;
      const dis = la.attr + (compLocked ? ' disabled' : '');
      const lockTitle = compLocked ? '该构件坐标已锁定：点击模型树中该构件行的坐标锁图标解锁' : la.title;
      const d = M.jointDof(ws, j.id); // 共铰点取全部成员的聚合状态，与画布/求解一致
      const jnum = numbering.numbers[j.id] || (i + 1);
      const dofCell = (ax) => {
        const locked = d[ax] === false;
        return '<span class="dof-item"><label>' + ax.toUpperCase() + '</label>' +
          '<button class="chip-lock dof-lock' + (locked ? ' locked' : '') + '" data-act="dof" data-i="' + i + '" data-ax="' + ax + '" aria-pressed="' + (locked ? 'false' : 'true') + '" title="' + ax.toUpperCase() + (locked ? ' 自由度已锁定（点击解锁）' : ' 自由度自由（点击锁定）') + '">' + lockSvg(locked) + '</button></span>';
      };
      // 坐标行与自由度行共用三列网格：每列=轴标签+坐标框；自由度成对 X/RX、Y/RY、Z/RZ 占同宽列并左右对齐
      const axisCells = [['X', 'jx', fmtVal(j.x)], ['Y', 'jy', fmtVal(j.y)], ['Z', 'jz', fmtVal(j.z || 0)]].map((a) =>
        '<span class="axis-col"><label>' + a[0] + '</label><input type="number" step="' + step + '" class="no-spin" data-act="' + a[1] + '" data-i="' + i + '" value="' + a[2] + '"' + dis + ' title="' + esc(lockTitle) + '"></span>').join('');
      const dofCells = [['x', 'rx'], ['y', 'ry'], ['z', 'rz']].map((pair) =>
        '<span class="dof-col">' + pair.map(dofCell).join('') + '</span>').join('');
      h += '<div class="hinge-block"><span class="hinge-tag" title="铰点编号">' + circled(jnum) + (memCount > 1 ? '<sup class="hinge-mem">×' + memCount + '</sup>' : '') + '</span>' +
        '<div class="hinge-body">' +
        '<div class="hinge-line axis-line">' + axisCells + '</div>' +
        '<div class="hinge-line dof-line">' + dofCells + '</div>' +
        '</div></div>';
    });
    h += '</div>';

    const center = c.hinges.length ? c.hinges.reduce((a, h2) => { const j = M.jointById(ws, h2.jointId); return j ? { x: a.x + j.x / c.hinges.length, y: a.y + j.y / c.hinges.length, z: a.z + (j.z || 0) / c.hinges.length } : a; }, { x: 0, y: 0, z: 0 }) : { x: 0, y: 0, z: 0 };
    const com = c.com || center;
    h += '<div class="sec"><div class="sec-title">质量与质心</div>' +
      '<div class="panel-card">' +
      '<div class="mq-row"><label>质量</label><input type="number" step="' + step + '" data-act="mass" value="' + (c.bodyMass == null ? '' : fmtVal(c.bodyMass)) + '"><span class="unit">' + sys.mass + '</span></div>' +
      '<div class="mq-row mq-com"><label>质心</label><label class="ax">X</label><input type="number" step="' + step + '" data-act="comx" value="' + fmtVal(com.x) + '">' +
      '<label class="ax">Y</label><input type="number" step="' + step + '" data-act="comy" value="' + fmtVal(com.y) + '">' +
      '<label class="ax">Z</label><input type="number" step="' + step + '" data-act="comz" value="' + fmtVal(com.z || 0) + '"></div>' +
      '<div class="panel-sub">附加质量点</div>';
    (c.extraMasses || []).forEach((m, i) => {
      const j = m.jointId ? M.jointById(ws, m.jointId) : null;
      h += '<div class="row mass-row"><select data-act="emjoint" data-i="' + i + '"><option value="">自定义坐标</option>' +
        ws.joints.map((jj, jidx) => '<option value="' + jj.id + '" ' + (jj.id === m.jointId ? 'selected' : '') + '>铰点 ' + circled(numbering.numbers[jj.id] || (jidx + 1)) + '</option>').join('') + '</select>' +
        '<input type="number" step="' + step + '" placeholder="质量" data-act="emass" data-i="' + i + '" value="' + fmtVal(m.mass) + '">' +
        (j ? '' : '<input type="number" step="' + step + '" placeholder="X" data-act="emx" data-i="' + i + '" value="' + fmtVal(m.x || 0) + '"><input type="number" step="' + step + '" placeholder="Y" data-act="emy" data-i="' + i + '" value="' + fmtVal(m.y || 0) + '"><input type="number" step="' + step + '" placeholder="Z" data-act="emz" data-i="' + i + '" value="' + fmtVal(m.z || 0) + '">') +
        '<button class="btn ghost tiny danger" data-act="delEm" data-i="' + i + '">×</button></div>';
    });
    h += '<button class="btn ghost small" data-act="addEm">＋附加质量</button></div></div>';

    h += '<div class="sec"><div class="sec-title">超静定参数</div><div class="panel-card">' +
      '<div class="row"><label>弹性模量 E</label><input type="number" step="any" class="short" data-act="cE" value="' + fmtVal(c.E) + '"><span class="unit">' + sys.stress + '</span></div>' +
      '<div class="row"><label>截面积 A</label><input type="number" step="any" class="short" data-act="cA" value="' + fmtVal(c.A) + '"><span class="unit">' + sys.area + '</span></div></div></div>';

    const anchors = ws.joints.filter((jj) => !M.membersOfJoint(ws, jj.id).length);
    if (anchors.length) {
      h += '<div class="sec"><div class="sec-title">固定锚点</div>';
      anchors.forEach((jj) => {
        const idx = numbering.numbers[jj.id] || (ws.joints.indexOf(jj) + 1);
        const la = originLockAttrs(ws, jj.id);
        h += '<div class="panel-card anchor-card"><div class="hinge-line anchor-line"><span class="hinge-tag anchor-tag">' + circled(idx) + '</span>' +
          '<div class="hinge-body"><div class="hinge-line">' +
          '<label>X</label><input type="number" step="' + step + '" class="no-spin" data-act="ajx" data-jid="' + jj.id + '" value="' + fmtVal(jj.x) + '"' + la.attr + '>' +
          '<label>Y</label><input type="number" step="' + step + '" class="no-spin" data-act="ajy" data-jid="' + jj.id + '" value="' + fmtVal(jj.y) + '"' + la.attr + '>' +
          '<label>Z</label><input type="number" step="' + step + '" class="no-spin" data-act="ajz" data-jid="' + jj.id + '" value="' + fmtVal(jj.z || 0) + '"' + la.attr + '></div>' +
          '<div class="hinge-line fixed-line">' +
          '<label class="fix-item"><input type="checkbox" data-act="afx" data-jid="' + jj.id + '" ' + (jj.fixedX ? 'checked' : '') + '><span>X固</span></label>' +
          '<label class="fix-item"><input type="checkbox" data-act="afy" data-jid="' + jj.id + '" ' + (jj.fixedY ? 'checked' : '') + '><span>Y固</span></label>' +
          '<label class="fix-item"><input type="checkbox" data-act="afz" data-jid="' + jj.id + '" ' + (jj.fixedZ ? 'checked' : '') + '><span>Z固</span></label>' +
          '<button class="chip-del del-anchor" data-act="delAnchor" data-jid="' + jj.id + '" title="删除此锚点">' + delSvg() + '</button>' +
          '</div></div></div></div>';
      });
      h += '</div>';
    }

    return h;
  }

  function cylinderPanel() {
    const ws = S.current();
    if (!ws) return '<div class="mini">请先新建工作区。</div>';
    const cy = M.cylinderById(ws, S.selection.cylinderId);
    if (!cy) {
      return '<div class="mini">' + (ws.cylinders.length
        ? '未选中二力杆：请点击「载荷与约束」列表中的二力杆，或在图形窗口中单击二力杆。'
        : '尚无二力杆，请先用「绘制二力杆」工具。') + '</div>';
    }
    const sys = App.units.get(ws.unitSystemId);
    const step = stepStr();
    const L = M.distanceJoints(ws, cy.jointA, cy.jointB);
    let h = '<div class="sec"><div class="sec-title">工作区二力杆 <span class="mini">共 ' + ws.cylinders.length + ' 根</span></div>' +
      entityChips(ws.cylinders, cy.id, 'cylinder') + '</div>' +
      '<div class="sec"><div class="sec-title">二力杆详情 · ' + esc(cy.name) + '</div><div class="panel-card">' +
      '<div class="row"><label>名称</label><input data-act="cyname" class="fit-text" style="flex:0 1 auto;width:' + fitTextCh(cy.name) + 'ch" value="' + esc(cy.name) + '"></div>' +
      '<div class="row"><label>角色</label><select data-act="role">' +
      '<option value="unknown" ' + (cy.role === 'unknown' ? 'selected' : '') + '>待求轴力（二力杆约束）</option>' +
      '<option value="load" ' + (cy.role === 'load' ? 'selected' : '') + '>给定推拉力（主动载荷）</option></select></div>' +
      '<div class="mini">当前杆长 ' + App.units.formatLength(sys, L, decDigits()) + '</div></div>' +
      '<button class="btn ghost small danger" data-act="delCyl" data-id="' + cy.id + '">删除该二力杆</button></div>';
    if (cy.role === 'load') {
      h += '<div class="sec"><div class="sec-title">给定载荷</div><div class="panel-card">' +
        '<div class="row"><label>推拉力</label><input type="number" step="' + step + '" data-act="given" value="' + fmtVal(cy.givenForce || 0) + '"><span class="unit">' + sys.force + '</span></div></div></div>';
    }
    h += '<div class="sec"><div class="sec-title">限值</div><div class="panel-card">' +
      '<div class="row"><label>拉力上限</label><input type="number" step="' + step + '" placeholder="不填" data-act="tlim" value="' + (cy.tensionLimit == null ? '' : fmtVal(cy.tensionLimit)) + '"><span class="unit">' + sys.force + '</span></div>' +
      '<div class="row"><label>压力上限</label><input type="number" step="' + step + '" placeholder="不填" data-act="clim" value="' + (cy.compressionLimit == null ? '' : fmtVal(cy.compressionLimit)) + '"><span class="unit">' + sys.force + '</span></div></div></div>';
    h += '<div class="sec"><div class="sec-title">超静定参数</div><div class="panel-card">' +
      '<div class="row"><label>弹性模量 E</label><input type="number" step="any" class="short" data-act="cyE" value="' + fmtVal(cy.E) + '"><span class="unit">' + sys.stress + '</span></div>' +
      '<div class="row"><label>截面积 A</label><input type="number" step="any" class="short" data-act="cyA" value="' + fmtVal(cy.A) + '"><span class="unit">' + sys.area + '</span></div>' +
      '<div class="row"><label>初始长度</label><input type="number" step="' + step + '" class="short" placeholder="默认杆长" data-act="cyL" value="' + fmtVal(cy.initialLength) + '"><span class="unit">' + sys.length + '</span></div></div></div>';
    return h;
  }

  /* 外力作用位置：铰点 / 骨架边 */
  function loadPositionOptions(ws, ld) {
    const c = M.componentById(ws, ld.componentId);
    const nums = M.jointNumbers(ws);
    const hnum = (jid, i) => circled(nums[jid] || (i + 1));
    let opts = '';
    if (c) {
      c.hinges.forEach((h, i) => {
        const val = 'j:' + h.jointId;
        opts += '<option value="' + val + '" ' + (ld.jointId === h.jointId ? 'selected' : '') + '>铰点' + hnum(h.jointId, i) + '</option>';
      });
      M.skeletonEdges(c).forEach((e, i) => {
        const val = 'e:' + i;
        const cur = !ld.jointId && ld.edge && ld.edge[0] === e[0] && ld.edge[1] === e[1];
        const ia = c.hinges.findIndex((x) => x.jointId === e[0]), ib = c.hinges.findIndex((x) => x.jointId === e[1]);
        opts += '<option value="' + val + '" ' + (cur ? 'selected' : '') + '>边(' + hnum(e[0], ia) + '-' + hnum(e[1], ib) + ')</option>';
      });
    }
    return opts;
  }

  function loadPanel() {
    const ws = S.current();
    if (!ws) return '<div class="mini">请先新建工作区。</div>';
    const list = '<div class="sec"><div class="sec-title">工作区外力 <span class="mini">共 ' + ws.loads.length + ' 个</span></div>' +
      entityChips(ws.loads.map((ld, i) => ({ id: ld.id, name: ld.name || '外力 ' + (i + 1) })), S.selection.loadId, 'load') + '</div>';
    if (!ws.loads.length) return list + '<div class="mini">尚无外力。用「添加外力」工具在画布构件上单击放置。</div>';
    const ld = ws.loads.find((o) => o.id === S.selection.loadId);
    if (!ld) return list + '<div class="mini">未选中外力：请点击上方列表中的外力条目，或在图形窗口中单击外力。</div>';
    const sys = App.units.get(ws.unitSystemId);
    const step = stepStr();
    return list + '<div class="sec"><div class="sec-title">外力详情 · ' + esc(ld.name || '外力') + '</div><div class="panel-card">' +
      '<div class="row"><label>作用构件</label><select data-act="ldcomp">' + ws.components.map((x) => '<option value="' + x.id + '" ' + (x.id === ld.componentId ? 'selected' : '') + '>' + esc(x.name) + '</option>').join('') + '</select></div>' +
      '<div class="row"><label>顶点/边</label><select data-act="ldprim">' + loadPositionOptions(ws, ld) + '</select></div>' +
      '<div class="row"><label>位置 t</label><input type="number" step="' + step + '" min="0" max="1" data-act="ldt" value="' + fmtVal(ld.t) + '" ' + (ld.jointId ? 'disabled' : '') + '><span class="unit">' + (ld.jointId ? '铰点中心' : '') + '</span></div>' +
      '<div class="row"><label>分量 Fx</label><input type="number" step="' + step + '" data-act="ldfx" value="' + fmtVal(ld.fx || 0) + '"><span class="unit">' + sys.force + '</span></div>' +
      '<div class="row"><label>分量 Fy</label><input type="number" step="' + step + '" data-act="ldfy" value="' + fmtVal(ld.fy || 0) + '"><span class="unit">' + sys.force + '</span></div>' +
      '<div class="row"><label>分量 Fz</label><input type="number" step="' + step + '" data-act="ldfz" value="' + fmtVal(ld.fz || 0) + '"><span class="unit">' + sys.force + '</span></div></div>' +
      '<button class="btn ghost small danger" data-act="delLoad" data-id="' + ld.id + '">删除该外力</button></div>';
  }

  function resultPanel() {
    const r = S.result;
    if (!r) return '<div class="mini">尚未求解。</div><div class="opt-actions"><button class="opt-run" type="button" data-act="solve">开始静力求解</button></div>';
    const ws = S.current();
    const sys = App.units.get(ws.unitSystemId);
    const names = { determinate: '静定 · 可唯一求解', mechanism: '机构 · 无静力平衡解', singular: '奇异/秩亏 · 最小范数解',
      near_singular: '接近奇异 · 已数值求解（请复核）', underdetermined: '约束不足 · 最小范数解（不唯一）',
      indeterminate: '非静定 · 刚度法求解', indeterminate_missing: '非静定 · 参数未填全', empty: '空工作区' };
    let h = '<div class="sec"><div class="sec-title">工作区要素概览</div><div class="chip-list">' +
      '<button class="chip" data-pick="tab" data-id="component">构件 ' + ws.components.length + '</button>' +
      '<button class="chip" data-pick="tab" data-id="cylinder">二力杆 ' + ws.cylinders.length + '</button>' +
      '<button class="chip" data-pick="tab" data-id="load">外力 ' + ws.loads.length + '</button></div></div>' +
      '<div class="sec"><div class="sec-title">判别结果 <span class="badge ' + r.status + '">' + (names[r.status] || r.status) + '</span></div><div class="panel-card">' +
      '<div class="status-line"><span>平衡方程 / 未知量</span><b>' + r.equations + ' / ' + r.unknowns + '</b></div>' +
      '<div class="status-line"><span>系数矩阵秩 / 条件数</span><b>' + r.rank + ' / ' + (isFinite(r.condition) ? r.condition.toExponential(2) : '∞') + '</b></div>' +
      '<div class="status-line"><span>机构自由度 / 多余约束</span><b>' + r.mechanismCount + ' / ' + r.redundancy + '</b></div>' +
      (r.residual != null ? '<div class="status-line"><span>平衡残差</span><b>' + r.residual.toExponential(2) + '</b></div>' : '') +
      (r.virtualWorkCheck ? '<div class="status-line"><span>虚功校核最大偏差</span><b>' + (r.virtualWorkCheck.maxRelError * 100).toFixed(8) + '%</b></div>' : '') + '</div></div>';
    h += '<div class="sec"><div class="sec-title">二力杆轴力 <span class="mini">拉为正 / 压为负</span></div>';
    ws.cylinders.forEach((cy) => {
      const info = r.cylinders[cy.id];
      if (!info) return;
      const val = info.N == null || !isFinite(info.N) ? '—' : (info.N >= 0 ? '+' : '') + App.units.formatForce(sys, info.N, decDigits());
      const limtxt = info.limited ? (info.limit == null ? '' : '限值 ' + App.units.formatForce(sys, info.limit, decDigits()) + ' · ' + Math.round(info.ratio * 100) + '%') : (cy.role === 'load' ? '给定载荷' : '未设限值');
      h += '<div class="force-row ' + info.level + '"><div><b>' + esc(cy.name) + '</b><div class="mini">' + limtxt + '</div></div><div class="force-val">' + val + '</div><div class="mini">' + (cy.role === 'load' ? '载荷杆' : '待求') + '</div></div>';
    });
    h += '</div>';
    if (r.warnings && r.warnings.length) {
      h += '<div class="sec"><div class="sec-title">提示与告警</div>';
      r.warnings.forEach((w) => { h += '<div class="warn ' + (/机构|奇异|秩亏|不存在/.test(w) ? 'err' : '') + '">' + esc(w) + '</div>'; });
      h += '</div>';
    }
    if (r.virtualWorkCheck && r.virtualWorkCheck.per && r.virtualWorkCheck.per.length) {
      h += '<div class="sec"><div class="sec-title">虚功逐杆校核</div><div class="panel-card table-card"><table class="grid"><thead><tr><th>二力杆</th><th>矩阵解</th><th>虚功解</th><th>偏差</th></tr></thead><tbody>';
      r.virtualWorkCheck.per.forEach((p) => {
        const cy = M.cylinderById(ws, p.cylinderId);
        h += '<tr><td>' + esc(cy ? cy.name : p.cylinderId) + '</td><td>' + p.matrix.toFixed(decDigits()) + '</td><td>' + p.virtualWork.toFixed(decDigits()) + '</td><td>' + (p.relError * 100).toExponential(2) + '%</td></tr>';
      });
      h += '</tbody></table></div></div>';
    }
    return h;
  }

  // ---- 事件 ----
  function findCyl(id) { const ws = S.current(); return ws ? M.cylinderById(ws, id) : null; }

  function onChange(ev) {
    const t = ev.target;
    const act = t.dataset && t.dataset.act;
    if (!act) return;
    const ws = S.current(); if (!ws) return;
    const i = t.dataset.i === undefined ? null : Number(t.dataset.i);
    const val = t.type === 'checkbox' ? t.checked : t.value;
    const c = M.componentById(ws, S.selection.componentId);
    const cy = findCyl(S.selection.cylinderId);
    const ld = ws.loads.find((o) => o.id === S.selection.loadId);
    let changed = true;

    if (act === 'cname') { const target = M.componentById(ws, t.dataset.cid) || c; if (target) target.name = val; }
    else if (act === 'tpname') { const tid = t.dataset.id; if (S.customTemplates && S.customTemplates[tid]) S.customTemplates[tid].name = val; }
    else if (act === 'coordLocked' && c) c.coordLocked = !!val;
    else if (act === 'jx' || act === 'jy' || act === 'jz') {
      const h2 = c && c.hinges[i]; const j = h2 && M.jointById(ws, h2.jointId);
      if (h2 && j) { changed = editJointCoord(ws, j, act.slice(1), val); if (changed) h2.manualEdited = true; }
    }
    else if (act === 'dof') {
      const h2 = c && c.hinges[i];
      if (h2) M.setJointDof(ws, h2.jointId, t.dataset.ax, !!val);
    }
    else if (act === 'comx' || act === 'comy' || act === 'comz') { if (c) { c.com = c.com || {}; c.com[act.slice(3)] = Number(val); } }
    else if (act === 'mass') { if (c) c.bodyMass = num(val); }
    else if (act === 'cE' || act === 'cA') { if (c) c[act === 'cE' ? 'E' : 'A'] = num(val); }
    else if (act === 'addEm') { if (c) { c.extraMasses = c.extraMasses || []; c.extraMasses.push({ id: M.uid('m'), jointId: '', x: 0, y: 0, z: 0, mass: 0 }); } }
    else if (act === 'delEm') { if (c && c.extraMasses) c.extraMasses.splice(i, 1); }
    else if (act === 'emass' || act === 'emx' || act === 'emy' || act === 'emz') {
      const m = c && c.extraMasses && c.extraMasses[i];
      if (m) m[act === 'emass' ? 'mass' : act.slice(2)] = Number(val);
    }
    else if (act === 'emjoint') { const m = c && c.extraMasses && c.extraMasses[i]; if (m) m.jointId = val || ''; }
    else if (act === 'ajx' || act === 'ajy' || act === 'ajz') {
      const jj = M.jointById(ws, t.dataset.jid);
      if (jj) { if (isOriginJoint(ws, jj.id)) changed = editJointCoord(ws, jj, act.slice(2), val); else jj[act.slice(2)] = Number(val); }
    }
    else if (act === 'afx' || act === 'afy' || act === 'afz') {
      const jj = M.jointById(ws, t.dataset.jid);
      if (jj) jj['fixed' + act.slice(2).toUpperCase()] = !!val;
    }
    else if (act === 'origin') { if (val) { M.setGlobalOrigin(ws, val); S.originUnlocked = {}; } else ws.globalOrigin = null; }
    else if (act === 'cyname' && cy) cy.name = val;
    else if (act === 'role' && cy) cy.role = val;
    else if (act === 'given' && cy) cy.givenForce = Number(val);
    else if (act === 'tlim' && cy) cy.tensionLimit = num(val);
    else if (act === 'clim' && cy) cy.compressionLimit = num(val);
    else if (act === 'cyE' || act === 'cyA' || act === 'cyL') { if (cy) cy[act === 'cyE' ? 'E' : act === 'cyA' ? 'A' : 'initialLength'] = num(val); }
    else if (ld) {
      if (act === 'ldcomp') { ld.componentId = val; ld.jointId = null; ld.edge = null; ld.t = 0.5; }
      else if (act === 'ldprim') {
        if (typeof val === 'string' && val.indexOf('j:') === 0) { ld.jointId = val.slice(2); ld.edge = null; }
        else if (typeof val === 'string' && val.indexOf('e:') === 0) {
          const c2 = M.componentById(ws, ld.componentId);
          const e = c2 && M.skeletonEdges(c2)[Number(val.slice(2))];
          ld.jointId = null; ld.edge = e ? [e[0], e[1]] : null;
        }
      }
      else if (act === 'ldt') ld.t = Math.max(0, Math.min(1, Number(val)));
      else if (act === 'ldfx' || act === 'ldfy' || act === 'ldfz') ld[act.slice(2)] = Number(val);
    } else changed = false;

    if (changed) { S.result = null; S.commit(); }
  }

  function onClick(ev) {
    const t = ev.target;
    if (!t) return;
    const closest = (sel) => (t.closest ? t.closest(sel) : null);
    // 构件标签右侧锁图标（点击 SVG 子元素也命中）
    const lockBtn = closest('[data-act="lockComp"]') || (t.dataset && t.dataset.act === 'lockComp' ? t : null);
    if (lockBtn) {
      const ws = S.current(); if (!ws) return;
      const cc = M.componentById(ws, lockBtn.dataset.id);
      if (cc) {
        cc.coordLocked = !cc.coordLocked;
        S.commit(); refreshPanels();
        S.toast(cc.coordLocked ? '构件「' + cc.name + '」坐标已锁定。' : '构件「' + cc.name + '」坐标已解锁。');
      }
      return;
    }
    // 构件标签右侧删除图标（锁图标右边）：沿用删除确认弹窗
    const delBtn = closest('[data-act="delCompChip"]') || (t.dataset && t.dataset.act === 'delCompChip' ? t : null);
    if (delBtn) {
      const ws = S.current(); if (!ws) return;
      removeComponentById(ws, delBtn.dataset.id);
      return;
    }
    // 自由度锁按钮（解锁=自由，上锁=约束）
    const dofBtn = closest('button[data-act="dof"]');
    if (dofBtn) {
      const ws = S.current(); if (!ws) return;
      const ax = dofBtn.dataset.ax;
      const free = toggleHingeDof(ws, S.selection.componentId, Number(dofBtn.dataset.i), ax);
      if (free == null) return;
      S.result = null; S.commit(); refreshPanels();
      if (App.canvas) App.canvas.render();
      S.toast(ax.toUpperCase() + (free ? ' 自由度已解锁（自由）' : ' 自由度已锁定（约束）'));
      return;
    }
    // 输入框/下拉框：交给 change/input 事件（避免重绘打断编辑）
    const tag = String(t.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    // 选中项（构件 / 组合体 / 二力杆 / 外力）
    const pickEl = closest('[data-pick]') || (t.dataset && t.dataset.pick ? t : null);
    const pick = pickEl ? pickEl.dataset.pick : null;
    if (pick) {
      if (!S.current()) return;
      if (pick === 'tab') {
        const wst = S.current(), tabId = pickEl.dataset.id;
        if (tabId === 'cylinder' && wst.cylinders[0]) S.selection = { componentId: null, jointId: null, cylinderId: wst.cylinders[0].id, loadId: null, groupId: null };
        else if (tabId === 'load' && wst.loads[0]) S.selection = { componentId: null, jointId: null, cylinderId: null, loadId: wst.loads[0].id, groupId: null };
        else if (tabId === 'component' && wst.components[0]) S.selection = { componentId: wst.components[0].id, jointId: null, cylinderId: null, loadId: null, groupId: null };
        S.setTab(tabId); return;
      }
      if (pick === 'component') {
        S.selection = { componentId: pickEl.dataset.id, jointId: null, cylinderId: null, loadId: null, groupId: null };
      } else if (pick === 'group') {
        S.selection = { componentId: null, jointId: null, cylinderId: null, loadId: null, groupId: pickEl.dataset.id };
      } else if (pick === 'cylinder') {
        S.selection = { componentId: null, jointId: null, cylinderId: pickEl.dataset.id, loadId: null, groupId: null };
      } else if (pick === 'load') {
        S.selection = { componentId: null, jointId: null, cylinderId: null, loadId: pickEl.dataset.id, groupId: null };
      }
      refreshPanels(); if (App.canvas) App.canvas.render();
      return;
    }
    const act = t.dataset && t.dataset.act;
    if (!act) return;
    const ws = S.current(); if (!ws) return;
    if (act === 'delComp') removeComponentById(ws, S.selection.componentId);
    else if (act === 'delCyl') removeCylinderById(ws, t.dataset.id || S.selection.cylinderId);
    else if (act === 'delLoad') {
      const id = t.dataset.id;
      const k = ws.loads.findIndex((o) => o.id === id);
      if (k >= 0) { const removed = ws.loads.splice(k, 1)[0]; if (S.selection.loadId === removed.id) S.selection.loadId = ws.loads.length ? ws.loads[0].id : null; S.result = null; S.commit(); S.toast('外力已删除。'); }
    }
    else if (act === 'delAnchor') removeAnchorById(ws, t.dataset.jid);
    else if (act === 'dissolveGroup') {
      const gid = t.dataset.gid || S.selection.groupId;
      if (M.ungroupComponents(ws, gid)) {
        S.selection = { componentId: null, jointId: null, cylinderId: null, loadId: null, groupId: null };
        S.result = null; S.commit();
        if (App.canvas) App.canvas.render();
        S.toast('组合体已解散。');
      }
    }
  }

  /* ---- 工作区构件列表拖拽：圆点拖动排序 / 拖到另一构件上组成组合体 ---- */
  function clearChipDropClasses() {
    if (typeof document === 'undefined' || !document.querySelectorAll) return;
    document.querySelectorAll('.drop-before,.drop-after,.drop-group').forEach((el) => {
      if (el.classList) { el.classList.remove('drop-before'); el.classList.remove('drop-after'); el.classList.remove('drop-group'); }
    });
  }
  function chipDropInfo(ev, drag, row) {
    const r = row && row.getBoundingClientRect ? row.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
    const x = ev && ev.clientX != null ? ev.clientX : 0;
    const y = ev && ev.clientY != null ? ev.clientY : 0;
    const relX = x - (r.left || 0);
    const relY = r.height ? (y - (r.top || 0)) / r.height : 0.5;
    const after = relY > 0.5;
    const targetKind = row.dataset.chipRow; // 'component' | 'group'
    const targetId = row.dataset.id;
    if (drag.kind === 'group') {
      if (!targetId || targetId === drag.id) return null;
      return { targetKind, targetId, mode: 'reorder', after };
    }
    // 拖动构件：仅支持落在构件条目上；左侧圆点列/上下边缘 → 排序，名称主体 → 组成组合体
    if (targetKind !== 'component' || !targetId || targetId === drag.id) return null;
    const edge = relY <= 0.24 || relY >= 0.76;
    const mode = (relX <= 26 || edge) ? 'reorder' : 'group';
    return { targetKind, targetId, mode, after };
  }
  function onChipDragStart(ev) {
    const t = ev.target;
    const handle = t && t.closest ? t.closest('[data-drag-handle]') : null;
    if (!handle) return;
    const kind = handle.dataset.dragHandle;
    const id = handle.dataset.id || handle.dataset.gid;
    if (!kind || !id) return;
    S.chipDrag = { kind, id };
    if (ev.dataTransfer) {
      try { ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', 'chip:' + kind + ':' + id); } catch (err) {}
    }
  }
  function onChipDragOver(ev) {
    const drag = S.chipDrag; if (!drag) return;
    const t = ev.target;
    const row = t && t.closest ? t.closest('[data-chip-row]') : null;
    clearChipDropClasses();
    if (!row) { S.chipDragOver = null; return; }
    const info = chipDropInfo(ev, drag, row);
    if (!info) { S.chipDragOver = null; return; }
    if (ev.preventDefault) ev.preventDefault();
    if (ev.dataTransfer) { try { ev.dataTransfer.dropEffect = 'move'; } catch (err) {} }
    S.chipDragOver = info;
    if (row.classList) row.classList.add(info.mode === 'group' ? 'drop-group' : (info.after ? 'drop-after' : 'drop-before'));
  }
  function onChipDrop(ev) {
    const drag = S.chipDrag;
    if (!drag) return;
    const t = ev.target;
    const row = t && t.closest ? t.closest('[data-chip-row]') : null;
    S.chipDrag = null; S.chipDragOver = null;
    clearChipDropClasses();
    if (!row) return;
    const info = chipDropInfo(ev, drag, row);
    if (!info) return;
    if (ev.preventDefault) ev.preventDefault();
    const ws = S.current(); if (!ws) return;
    if (drag.kind === 'component') {
      if (info.mode === 'group') {
        const g = M.groupComponents(ws, drag.id, info.targetId);
        if (!g) return;
        S.selection = { componentId: null, jointId: null, cylinderId: null, loadId: null, groupId: g.id };
        S.result = null; S.commit();
        if (App.canvas) App.canvas.render();
        S.toast('已将构件组成「' + g.name + '」；右键三角形展开/收起，选中组合体后可在画布整体拖动。');
      } else {
        if (!M.reorderComponent(ws, drag.id, info.targetId, info.after)) return;
        S.commit(); if (App.canvas) App.canvas.render();
        S.toast('已调整构件顺序。');
      }
    } else if (drag.kind === 'group') {
      const okMove = info.targetKind === 'group'
        ? M.reorderGroup(ws, drag.id, 'group', info.targetId, info.after)
        : M.reorderGroup(ws, drag.id, 'component', info.targetId, info.after);
      if (okMove) {
        S.commit(); if (App.canvas) App.canvas.render();
        S.toast('已调整组合体顺序。');
      }
    }
  }
  function onChipDragEnd() {
    S.chipDrag = null; S.chipDragOver = null;
    clearChipDropClasses();
  }
  /* 右键单击组合体三角形：展开 / 收起成员构件 */
  function onGroupContext(ev) {
    const t = ev.target;
    const tri = t && t.closest ? t.closest('.chip-tri') : null;
    if (!tri) return;
    if (ev.preventDefault) ev.preventDefault();
    const ws = S.current(); if (!ws) return;
    const gid = tri.dataset.gid || tri.dataset.id;
    const g = M.toggleGroupCollapsed(ws, gid);
    if (!g) return;
    S.commit();
    if (App.canvas) App.canvas.render();
    S.toast('组合体「' + g.name + '」已' + (g.collapsed ? '收起' : '展开') + '。');
  }

  function removeComponentById(ws, cid) {
    const c = M.componentById(ws, cid); if (!c) return;
    const extra = ws.cylinders.filter((cy) => c.hinges.some((h) => h.jointId === cy.jointA || h.jointId === cy.jointB)).length;
    const msg = '删除构件「' + c.name + '」？' + (extra ? '\n将同时移除依附于它的 ' + extra + ' 根二力杆及带入锚点。' : '');
    App.dialog.confirm('删除构件', msg, () => {
      const info = M.removeComponent(ws, c.id);
      if (!info.ok) { S.toast(info.reason, true); return; }
      ws.loads = ws.loads.filter((ld) => ld.componentId !== c.id);
      if (M.ensureGroups) M.ensureGroups(ws); // 清理组合体中已删除构件；不足 2 个自动解散
      S.clearSelection(); S.result = null; S.commit();
      S.toast('构件已删除。');
    }, { okText: '删除' });
  }
  function removeCylinderById(ws, id) {
    const cy = M.cylinderById(ws, id); if (!cy) return;
    App.dialog.confirm('删除二力杆', '删除二力杆「' + cy.name + '」？\其独占锚点将一并删除。', () => {
      const info = M.removeCylinder(ws, cy.id);
      if (!info.ok) { S.toast(info.reason, true); return; }
      S.selection.cylinderId = ws.cylinders.length ? ws.cylinders[0].id : null;
      S.result = null; S.commit(); S.toast('二力杆已删除。');
    }, { okText: '删除' });
  }
  function removeAnchorById(ws, jid) {
    const info = M.removeAnchor(ws, jid);
    if (!info.ok) { S.toast(info.reason, true); return; }
    if (S.selection.jointId === jid) S.selection.jointId = null;
    S.result = null; S.commit(); S.toast('锚点已删除。');
  }

  function refresh() {
    if (App.constraintPanel && App.constraintPanel.refresh) App.constraintPanel.refresh();
    renderTemplates();
    refreshPanels();
    // 单位制、保留小数位与撤销重做状态同步（工作区管理已移入模型树）
    const ws = S.current();
    const us = ws ? App.units.fields(ws.unitSystemId) : null;
    const setSel = (id, v) => { const el = $(id); if (el && v != null) el.value = v; };
    if (us) { setSel('unitLength', us.length); setSel('unitMass', us.mass); setSel('unitForce', us.force); }
    setSel('decimalSelect', String(decDigits()));
    ['unitLength', 'unitMass', 'unitForce', 'decimalSelect'].forEach((id) => fitSelectWidth($(id)));
    const bu = $('btnUndo'), br = $('btnRedo');
    if (bu) bu.disabled = !(S.history && S.history.canUndo());
    if (br) br.disabled = !(S.history && S.history.canRedo());
    syncAccelInputs();
    renderOriginInfo();
    if (App.workbench && App.workbench.refresh) App.workbench.refresh();
    if (App.optimizerPanel && App.optimizerPanel.refresh) App.optimizerPanel.refresh();
  }

  /* 左栏全局坐标系信息：只显示「原点：构件名 铰点号」（默认首件首铰点） */
  function renderOriginInfo() {
    const el = $('globalOriginInfo'); if (!el) return;
    const ws = S.current();
    if (!ws) { el.textContent = '原点：—'; return; }
    const numbering = M.jointNumbering(ws);
    let jid = ws.globalOrigin && ws.globalOrigin.jointId;
    if (!jid && ws.components.length) {
      const c0 = ws.components[0];
      jid = c0.hinges.length ? c0.hinges[0].jointId : null;
    }
    if (!jid || !M.jointById(ws, jid)) { el.textContent = '原点：—'; return; }
    const num = numbering.numbers[jid] || 1;
    const owner = numbering.owners && numbering.owners[jid];
    let name = '';
    if (owner) { const comp = M.componentById(ws, owner.componentId); name = comp ? comp.name : ''; }
    if (!name) {
      const members = M.membersOfJoint(ws, jid);
      if (members.length) { const comp = M.componentById(ws, members[0].componentId); name = comp ? comp.name : ''; }
      else name = '锚点';
    }
    el.textContent = '原点：' + (name || '—') + ' 铰点' + circled(num);
  }

  /* 左栏全局加速度控件回显当前工作区值（问题7：含方向模式与分量/夹角） */
  function syncAccelInputs() {
    const ws = S.current();
    const cb = $('accelEnable'); if (cb && ws) cb.checked = ws.gravity.enabled !== false;
    const st = $('accelState'); if (st && ws) st.textContent = ws.gravity.enabled !== false ? '已启用' : '已停用';
    const gi = $('gravityInput'); if (gi && ws) gi.value = ws.gravity.gMeters;
    if (!ws) return;
    const dirMode = ws.gravity.dirMode || 'components';
    if (typeof document !== 'undefined' && document.querySelectorAll) {
      document.querySelectorAll('[name="dirMode"]').forEach((r) => { if (r.checked !== undefined) r.checked = (r.value === dirMode); });
    }
    const setV = (id, v) => { const e = $(id); if (e && v !== undefined) e.value = v; };
    const d = ws.gravity.dir || {};
    setV('gdirX', d.x); setV('gdirY', d.y); setV('gdirZ', d.z);
    const ag = ws.gravity.angles || {};
    setV('gangX', ag.x); setV('gangY', ag.y); setV('gangZ', ag.z);
    const comp = $('dirComponents'), ang = $('dirAngles');
    if (comp) comp.hidden = dirMode !== 'components';
    if (ang) ang.hidden = dirMode !== 'angles';
  }
  const tplCopySvg = '<svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.4" y="5.4" width="9.2" height="9.2" rx="1.4"/><path d="M2.8 10.6c-.75 0-1.3-.6-1.3-1.3V2.8c0-.75.6-1.3 1.3-1.3h6.5c.75 0 1.3.6 1.3 1.3v1.2"/></svg>';
  const tplDelSvg = '<svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 4.6h9.6"/><path d="M6.2 4.6V3.4c0-.5.4-.9.9-.9h1.8c.5 0 .9.4.9.9v1.2"/><path d="M4.4 4.6l.5 7.1c0 .6.5 1 1.1 1h4c.6 0 1.1-.4 1.1-1l.5-7.1"/></svg>';

  /* 添加构件浮层内容：自定义构件条目（每条带复制 / 删除图标） + 自定义模式入口状态 */
  function renderTemplates() {
    const box = $('templateList');
    if (box) {
      const custom = S.customTemplates || {};
      const ids = Object.keys(custom);
      box.innerHTML = ids.map((id) => {
        const t = custom[id];
        return '<div class="pop-tpl" data-tpl="' + esc(id) + '" data-custom="1" title="' + esc(t.desc || '点击添加；右键：编辑 / 重命名 / 另存 / 删除') + '">' +
          '<input class="tpl-name-input" data-act="tpname" data-id="' + esc(id) + '" value="' + esc(t.name) + '" style="width:' + fitTextCh(t.name) + 'ch" title="点击编辑名称">' +
          '<button class="pop-tpl-act" type="button" data-tpl-act="copy" data-id="' + esc(id) + '" title="复制该模板">' + tplCopySvg + '</button>' +
          '<button class="pop-tpl-act danger" type="button" data-tpl-act="delete" data-id="' + esc(id) + '" title="删除该模板">' + tplDelSvg + '</button>' +
          '</div>';
      }).join('');
    }
    const btn = $('tplCustomBtn');
    if (btn) {
      btn.textContent = S.customMode ? '完成并保存' : '自定义…';
      if (btn.classList) btn.classList.toggle('active', !!S.customMode);
    }
    const abort = $('tplCustomAbort');
    if (abort) abort.hidden = !S.customMode;
    const hint = $('libHint');
    if (hint) hint.textContent = S.customMode ? '「构件建设」中组合后完成' : '点击即添加';
  }

  /* 右键坐标栏：解锁/锁定全局原点 */
  function onOriginContext(ev) {
    const t = ev.target, ds = t && t.dataset;
    if (!ds) return;
    const act = ds.act;
    if (act !== 'jx' && act !== 'jy' && act !== 'jz' && act !== 'ajx' && act !== 'ajy' && act !== 'ajz') return;
    const ws = S.current(); if (!ws) return;
    const jid = act.indexOf('aj') === 0 ? ds.jid : null;
    let j = jid ? M.jointById(ws, jid) : null;
    if (!j && S.selection.componentId) {
      const c = M.componentById(ws, S.selection.componentId);
      const h = c && c.hinges[Number(ds.i)];
      j = h && M.jointById(ws, h.jointId);
    }
    if (!j || !isOriginJoint(ws, j.id)) return;
    if (ev.preventDefault) ev.preventDefault();
    S.originUnlocked = S.originUnlocked || {};
    S.originUnlocked[j.id] = !S.originUnlocked[j.id];
    refreshPanels();
    S.toast(S.originUnlocked[j.id] ? '全局原点坐标已解锁：修改后所有铰点同步平移。' : '全局原点坐标已重新锁定。');
  }

  function onInputResize(ev) {
    const t = ev && ev.target;
    if (!t || !t.dataset) return;
    if (t.dataset.act !== 'cname' && t.dataset.act !== 'tpname') return;
    if (t.style) t.style.width = fitTextCh(t.value) + 'ch';
  }

  function init() {
    if (typeof document === 'undefined') return;
    document.addEventListener('change', onChange);
    document.addEventListener('input', onInputResize);
    document.addEventListener('click', onClick);
    document.addEventListener('contextmenu', onOriginContext);
    document.addEventListener('contextmenu', onGroupContext);
    document.addEventListener('dragstart', onChipDragStart);
    document.addEventListener('dragover', onChipDragOver);
    document.addEventListener('drop', onChipDrop);
    document.addEventListener('dragend', onChipDragEnd);
    document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => S.setTab(b.dataset.tab)));
  }

  App.ui = { init, refresh, refreshPanels, renderTemplates, setTab, toggleHingeDof, fitText: fitTextCh,
    removeAnchor: removeAnchorById, removeCylinder: removeCylinderById, removeComponent: removeComponentById };
  App.panels = App.ui; // 兼容旧测试与调用
})(typeof window !== 'undefined' ? window : globalThis);
