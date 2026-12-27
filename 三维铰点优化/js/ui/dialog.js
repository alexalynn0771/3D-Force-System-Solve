/* dialog.js — 应用内模态输入/确认框（回调式）
 * 不使用 window.prompt / window.confirm：预览面板的沙箱 iframe 未开放
 * allow-modals，原生弹窗会被静默忽略并返回 null，导致"新建/重命名/删除"看似无效。
 * 回调只在"确定"时触发；取消/关闭不触发。
 */
(function (root) {
  'use strict';
  const App = (root.App = root.App || {});
  const $ = (id) => document.getElementById(id);
  let pending = null;

  function finish(result) {
    if (!pending) return;
    const p = pending;
    pending = null;
    const modal = $('dlgModal');
    if (modal) modal.hidden = true;
    if (result != null && result !== false && p.onDone) p.onDone(result);
  }

  function open(opts) {
    const modal = $('dlgModal');
    if (!modal) return;
    if (pending) finish(null);
    opts = opts || {};
    const title = $('dlgTitle'), msg = $('dlgMsg');
    const input = $('dlgInput'), list = $('dlgSelect');
    const ok = $('dlgOk'), cancel = $('dlgCancel');
    if (title) title.textContent = opts.title || '';
    if (msg) { msg.textContent = opts.message || ''; msg.hidden = !opts.message; }
    const hasOptions = Array.isArray(opts.options) && opts.options.length > 0;
    const confirmMode = !!opts.confirmMode;
    if (input) {
      input.hidden = hasOptions || confirmMode;
      input.value = opts.value == null ? '' : String(opts.value);
      input.placeholder = opts.placeholder || '';
    }
    if (list) {
      list.hidden = !hasOptions;
      if (hasOptions) {
        list.innerHTML = opts.options.map((o, i) =>
          `<option value="${String(o.value)}" ${i === 0 ? 'selected' : ''}>${String(o.label)}</option>`).join('');
      }
    }
    if (ok) ok.textContent = opts.okText || '确定';
    if (cancel) cancel.textContent = opts.cancelText || '取消';
    modal.hidden = false;
    const focusTarget = hasOptions ? list : (confirmMode ? ok : input);
    if (focusTarget && focusTarget.focus) { try { focusTarget.focus(); } catch (e) {} }
    if (!hasOptions && !confirmMode && input && input.select) { try { input.select(); } catch (e) {} }
    pending = { opts, hasOptions, confirmMode, onDone: opts.onDone };
  }

  function currentValue() {
    if (!pending) return null;
    if (pending.hasOptions) { const list = $('dlgSelect'); return list ? list.value : null; }
    const input = $('dlgInput');
    return input ? input.value : null;
  }

  function onOk() {
    if (!pending) return;
    if (pending.confirmMode) return finish(true);
    const v = currentValue();
    if (v == null || String(v).trim() === '') {
      const input = $('dlgInput');
      if (input && input.focus) { try { input.focus(); } catch (e) {} }
      return;
    }
    finish(String(v).trim());
  }

  function onKey(e) {
    if (!pending) return;
    if (e.key === 'Escape') { e.preventDefault(); finish(null); }
    else if (e.key === 'Enter') { e.preventDefault(); onOk(); }
  }

  function init() {
    const ok = $('dlgOk'), cancel = $('dlgCancel'), modal = $('dlgModal'), input = $('dlgInput');
    if (ok) ok.addEventListener('click', onOk);
    if (cancel) cancel.addEventListener('click', () => finish(null));
    if (modal) modal.addEventListener('click', (e) => { if (e.target === modal) finish(null); });
    if (input) input.addEventListener('keydown', onKey);
    document.addEventListener('keydown', onKey);
  }

  App.dialog = {
    init,
    /* prompt(title, message, defaultValue, onOk, extra?) */
    prompt(title, message, value, onOk, extra) {
      open(Object.assign({ title, message, value, onDone: onOk }, extra || {}));
    },
    /* confirm(title, message, onOk, extra?) */
    confirm(title, message, onOk, extra) {
      open(Object.assign({ title, message, confirmMode: true, onDone: onOk }, extra || {}));
    },
    /* choose(title, message, options, onOk) —— options: [{value,label}] */
    choose(title, message, options, onOk) {
      open({ title, message, options, onDone: onOk });
    },
    isOpen() { return !!pending; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
