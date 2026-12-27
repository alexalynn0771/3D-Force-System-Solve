/* constraintPanel.js — 约束检查报告（全中文，左栏属性区「求解结果」页）
 * 命令带「约束检查」一键直达：不用切换标签、不用跳转窗口。
 */
(function (root) {
  'use strict';
  const App = (root.App = root.App || {});
  const S = App.state;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const ui = { report: null, signature: '' };

  function signatureOf(ws) {
    if (!ws) return '';
    const jSig = (ws.joints || []).map((j) => [j.id, j.x, j.y, j.z || 0, j.fixedX, j.fixedY, j.fixedZ].join(',')).join('|');
    const cSig = (ws.components || []).map((c) => c.hinges.map((h) => [h.jointId, h.dof && h.dof.x, h.dof && h.dof.y, h.dof && h.dof.z,
      h.dof && h.dof.rx, h.dof && h.dof.ry, h.dof && h.dof.rz].join('')).join(';')).join('|');
    const ySig = (ws.cylinders || []).map((cy) => [cy.id, cy.jointA, cy.jointB, cy.role].join(',')).join('|');
    return [ws.id, ws.unitSystemId, jSig, cSig, ySig].join('#');
  }

  function badgeClass(scope) {
    return ({ determinate: 'ok', over: 'warn', under: 'err', mixed: 'err', near: 'warn' })[scope.level] || 'ok';
  }
  function fmtRatio(v) { return isFinite(v) ? (v >= 10000 || v < 0.001 ? v.toExponential(2) : v.toFixed(2)) : '∞'; }

  function scopeHtml(scope) {
    let h = '<div class="chk-scope"><div class="chk-scope-head"><b>' + esc(scope.label) + '</b>' +
      '<span class="chk-verdict ' + badgeClass(scope) + '">' + esc(scope.verdict) + '</span></div>';
    h += '<div class="chk-kpi">' +
      '<div><span>平衡方程 / 约束</span><b>' + scope.equations + ' / ' + scope.constraints + '</b></div>' +
      '<div><span>独立约束秩</span><b>' + scope.rank + '</b></div>' +
      '<div><span>机构自由度</span><b>' + scope.mechanism + '</b></div>' +
      '<div><span>多余约束</span><b>' + scope.redundancy + '</b></div></div>';
    h += '<div class="chk-mini">条件数 ' + fmtRatio(scope.condition) +
      ' · 最小奇异值比 ' + (scope.minRatio > 0 ? scope.minRatio.toExponential(2) : '0') +
      ' · 整体刚体自由度 ' + scope.freeRigid.length +
      (scope.nearCount > 0 ? ' · 近相关约束 ' + scope.nearCount : '') + '</div>';
    if (scope.redundant.length) {
      h += '<div class="chk-sub">冗余约束（' + scope.redundant.length + '）<span class="chk-mini"> · 按装配顺序保留先出现的约束</span></div><ul class="chk-list">' +
        scope.redundant.slice(0, 8).map((x) => '<li><span class="chk-tag warn">冗余</span>' + esc(x.label) + '</li>').join('') +
        (scope.redundant.length > 8 ? '<li class="chk-more">… 其余 ' + (scope.redundant.length - 8) + ' 项</li>' : '') + '</ul>';
    }
    if (scope.near.length) {
      h += '<div class="chk-sub">近相关约束（' + scope.near.length + '）</div><ul class="chk-list">' +
        scope.near.slice(0, 5).map((x) => '<li><span class="chk-tag">近相关</span>' + esc(x.label) + '</li>').join('') + '</ul>';
    }
    if (scope.modes.length) {
      h += '<div class="chk-sub">机构模态（' + scope.mechanism + '）</div><ul class="chk-list">' +
        scope.modes.map((m) => '<li><span class="chk-tag ' + (m.rigid ? 'rigid' : '') + '">' + (m.rigid ? '刚体' : '内部') + '</span>' + esc(m.text) + '</li>').join('') + '</ul>';
    }
    if (scope.loadIncompat > 1e-6) {
      h += '<div class="chk-note warn">外载与机构模态不相容（正交偏差 ' + scope.loadIncompat.toExponential(2) +
        '）：该口径下一般载荷无静力平衡解。</div>';
    }
    if (scope.warnings.length) {
      h += '<ul class="chk-warns">' + scope.warnings.map((w) => '<li>' + esc(w) + '</li>').join('') + '</ul>';
    }
    return h + '</div>';
  }

  function reportHtml(report) {
    if (!report || report.empty) return '';
    const d = report.diagnostics;
    const overallBad = report.support.level !== 'determinate' || report.full.level !== 'determinate';
    let h = '<div class="sec"><div class="sec-title">约束检查 <span class="chk-verdict ' + (overallBad ? 'warn' : 'ok') + '">' +
      (overallBad ? '需复核' : '静定') + '</span></div>' +
      '<div class="mini">分别检查「支承约束」与「含待求二力杆」两种口径，定位冗余约束与机构模态。</div></div>';
    h += '<div class="sec">' + scopeHtml(report.support) + scopeHtml(report.full) + '</div>';
    h += '<div class="sec"><div class="sec-title">节点诊断</div><div class="chk-diag">' +
      '<div><span>未接地铰点</span><b>' + (d.ungrounded.length ? esc(d.ungrounded.join('、')) : '无') + '</b></div>' +
      '<div><span>孤立悬空铰点</span><b>' + (d.isolated.length ? esc(d.isolated.join('、')) : '无') + '</b></div>' +
      '<div><span>受载铰点</span><b>' + (d.loaded.length ? esc(d.loaded.join('、')) : '无') + '</b></div>' +
      '</div></div>';
    return h;
  }

  function panelHtml() {
    const head = '<div class="sec"><div class="sec-title">外部约束检查</div>' +
      '<div class="mini">分别检查「支承约束」与「含待求二力杆」两种口径，定位冗余约束与机构模态。</div>' +
      '<div class="opt-actions"><button class="opt-run" type="button" data-act="check">开始约束检查</button></div></div>';
    return head + reportHtml(ui.report);
  }

  function run() {
    const ws = S.current();
    if (App.workbench) App.workbench.setRightTab('check');
    if (!ws || !ws.components || !ws.components.length) {
      if (App.workbench) App.workbench.log('警告', '工作区无构件，无法进行约束检查。', '约束检查');
      return null;
    }
    const report = App.constraintCheck.check(ws);
    ui.report = report;
    ui.signature = signatureOf(ws);
    if (App.ui && App.ui.refresh) App.ui.refresh();
    if (App.canvas && App.canvas.render) App.canvas.render();
    const bad = report.support.level !== 'determinate' || report.full.level !== 'determinate';
    if (App.workbench) App.workbench.log(bad ? '警告' : '提示', report.summary, '约束检查');
    return report;
  }

  function refresh() {
    const ws = S.current();
    if (!ws) { ui.report = null; ui.signature = ''; return; }
    if (ui.report && ui.signature !== signatureOf(ws)) { ui.report = null; ui.signature = ''; }
  }

  App.constraintPanel = { run, refresh, reportHtml, panelHtml, signatureOf, ui };
})(typeof window !== 'undefined' ? window : globalThis);
