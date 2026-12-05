// DOM checks for the Inventory UI, run inside the preview page:
//   (await import('/dev/ui-checks.js?' + Date.now())).run('toolbar')
// Each group returns [{name, pass, detail?}]. run() with no group runs all.

const $ = s => document.querySelector(s);
const tick = () => new Promise(r => setTimeout(r, 30));

function check(out, name, pass, detail) {
  out.push(detail === undefined ? { name, pass: !!pass } : { name, pass: !!pass, detail: String(detail) });
}

const groups = {
  async smoke(out) {
    check(out, '#items exists', $('#items'));
    check(out, 'window.desk defined', typeof window.desk === 'object');
  },

  async toolbar(out) {
    if (typeof go === 'function') go('dashboard');
    const bar = $('.viewBar');
    check(out, '.dashSearchRow removed', !$('.dashSearchRow'));
    for (const id of ['#dashSearch', '#batchDeleteBtn', '#sortBtn', '#colBtn', '#moreBtn'])
      check(out, `${id} inside .viewBar`, bar && $(id) && bar.contains($(id)));
    for (const id of ['#printBtn', '#expandAll'])
      check(out, `${id} inside #moreMenu`, $('#moreMenu') && $('#moreMenu').contains($(id)));
    check(out, '#qlMode not in toolbar', !(bar && bar.querySelector('#qlMode')));
    const more = $('#moreBtn'), menu = $('#moreMenu');
    if (more && menu) {
      more.click(); await tick();
      check(out, '#moreBtn opens #moreMenu', menu.classList.contains('open'));
      check(out, '#moreBtn aria-expanded=true when open', more.getAttribute('aria-expanded') === 'true');
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      await tick();
      check(out, 'outside mousedown closes #moreMenu', !menu.classList.contains('open'));
      more.click(); await tick();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await tick();
      check(out, 'Escape closes #moreMenu', !menu.classList.contains('open'));
    }
    const prev = prefs.catView;
    prefs.catView = 'card'; renderItems(); await tick();
    check(out, 'Batch delete hidden in card view', $('#batchDeleteBtn').classList.contains('hide'));
    prefs.catView = 'table'; renderItems(); await tick();
    check(out, 'Batch delete shown in table view', !$('#batchDeleteBtn').classList.contains('hide'));
    if (more && menu && typeof setUiScaleFactor === 'function') {
      const prevScale = getUiScaleFactor();
      for (const scale of [1, 1.4]) {
        await setUiScaleFactor(scale);
        for (const v of ['card', 'table']) {
          prefs.catView = v; renderItems(); await tick();
          more.click(); await tick();
          const m = menu.getBoundingClientRect();
          check(out, `More menu inside viewport at ${scale * 100}% ${v} view`,
            m.width > 0 && m.left >= 0 && m.right <= innerWidth + 1, [m.left, m.right].map(Math.round));
          closeTransientPopups();
        }
      }
      await setUiScaleFactor(prevScale);
    }
    prefs.catView = prev; renderItems();
    if ($('#expandAll')) {
      if (more && menu) { more.click(); await tick(); }
      $('#expandAll').click(); await tick();
      check(out, '#expandAll opens All items', $('#allModal').classList.contains('open'));
      check(out, 'More menu closed after Open all items', !(menu && menu.classList.contains('open')));
      $('#allClose').click(); await tick();
    }
  },

  async qlorder(out) {
    const ql = $('#qlMode');
    check(out, '#qlMode inside Settings workspace card', ql && $('#settings .workspaceCard')?.contains(ql));
    if (!ql) return;
    const prev = db.settings.quickLogoutMode || 'fefo';
    ql.querySelector('[data-mode=fifo]').click(); await tick();
    check(out, 'FIFO click sets quickLogoutMode=fifo', db.settings.quickLogoutMode === 'fifo');
    check(out, 'FIFO button active', ql.querySelector('[data-mode=fifo]').classList.contains('active'));
    ql.querySelector('[data-mode=fefo]').click(); await tick();
    check(out, 'FEFO click sets quickLogoutMode=fefo', db.settings.quickLogoutMode === 'fefo');
    if (prev !== 'fefo') ql.querySelector(`[data-mode=${prev}]`).click();
    // Data replaced while Settings is open (Restore, or another computer's save).
    go('settings'); await tick();
    const was = db.settings.quickLogoutMode || 'fefo', other = was === 'fifo' ? 'fefo' : 'fifo';
    db.settings.quickLogoutMode = other; render(); await tick();
    check(out, 'Settings toggle follows data reload', ql.querySelector(`[data-mode=${other}]`).classList.contains('active'));
    db.settings.quickLogoutMode = was; render(); go('dashboard');
  },

  async effects(out) {
    const html = document.documentElement;
    const saved = { g: localStorage.getItem('invGraphics'), m: localStorage.getItem('invMotionOverride') };
    check(out, '#motionToggle removed', !$('#motionToggle'));
    check(out, '#graphicsMode removed', !$('#graphicsMode'));
    check(out, '#effectsMode exists', $('#effectsMode'));
    check(out, 'setEffectsLevel defined', typeof setEffectsLevel === 'function');
    check(out, 'effectsLevel defined', typeof effectsLevel === 'function');
    if (typeof setEffectsLevel === 'function' && $('#effectsMode')) {
      const expect = { low: ['low', 'auto', 'low', '0'], standard: ['high', 'auto', 'high', '0'], full: ['high', 'on', 'high', '1'] };
      for (const [lvl, [g, m, sg, sm]] of Object.entries(expect)) {
        setEffectsLevel(lvl); await tick();
        check(out, `${lvl}: data-graphics=${g}`, html.dataset.graphics === g, html.dataset.graphics);
        check(out, `${lvl}: data-motion=${m}`, html.dataset.motion === m, html.dataset.motion);
        check(out, `${lvl}: stored invGraphics=${sg}`, localStorage.getItem('invGraphics') === sg);
        check(out, `${lvl}: stored invMotionOverride=${sm}`, localStorage.getItem('invMotionOverride') === sm);
        const b = $(`#effectsMode [data-effects=${lvl}]`);
        check(out, `${lvl}: button active + aria-pressed`, b && b.classList.contains('active') && b.getAttribute('aria-pressed') === 'true');
        check(out, `${lvl}: effectsLevel() round-trips`, effectsLevel() === lvl);
      }
      localStorage.setItem('invGraphics', 'low'); localStorage.setItem('invMotionOverride', '1');
      check(out, 'mixed low+override reads as low', effectsLevel() === 'low');
      $('#effectsMode [data-effects=standard]').click(); await tick();
      check(out, 'clicking Standard applies it', effectsLevel() === 'standard' && html.dataset.graphics === 'high');
    }
    const row = $('#genshinBlurRow');
    if (row) {
      const fam = html.dataset.family;
      html.dataset.family = 'glass';
      check(out, 'blur row hidden off Genshin', getComputedStyle(row).display === 'none');
      html.dataset.family = 'genshin';
      check(out, 'blur row shown on Genshin', getComputedStyle(row).display !== 'none');
      html.dataset.family = fam;
      check(out, 'blur help text says Effects', /Effects is set to Low/.test(row.querySelector('.helpDot')?.dataset.help || ''));
    }
    saved.g === null ? localStorage.removeItem('invGraphics') : localStorage.setItem('invGraphics', saved.g);
    saved.m === null ? localStorage.removeItem('invMotionOverride') : localStorage.setItem('invMotionOverride', saved.m);
    if (typeof applyGraphics === 'function') { applyGraphics(); applyMotion(); }
  },

  async tabs(out) {
    const paint = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const spy = names => { const n = {}, orig = {}; names.forEach(f => { n[f] = 0; orig[f] = window[f]; window[f] = function (...a) { n[f]++; return orig[f].apply(this, a); }; }); return { n, restore: () => names.forEach(f => window[f] = orig[f]) }; };
    const fns = ['renderItems', 'renderMonthly', 'renderExpiry', 'renderCover', 'renderStock', 'renderUsage', 'renderTop'];
    go('dashboard'); await paint();
    // Unchanged round trip: no rebuild.
    go('settings'); await paint();
    let s = spy(fns); go('dashboard'); await paint(); s.restore();
    check(out, 'returning to unchanged Dashboard skips card rebuild', s.n.renderItems === 0, s.n.renderItems);
    check(out, 'returning to unchanged Dashboard skips chart redraw', s.n.renderMonthly + s.n.renderExpiry + s.n.renderCover + s.n.renderStock === 0);
    // Data changed while away: rebuilt, new value visible.
    go('settings'); await paint();
    const it = db.items[0], oldName = it.name; it.name = oldName + ' ZZCHECK'; render();
    s = spy(fns); go('dashboard'); await paint(); s.restore();
    check(out, 'data change while away rebuilds cards', s.n.renderItems >= 1);
    check(out, 'Dashboard shows the changed data', $('#items').textContent.includes('ZZCHECK'));
    it.name = oldName; render(); await paint();
    // Visiting Charts moves the panels: charts redrawn on return, cards not.
    go('charts'); await paint(); await paint();
    s = spy(fns); go('dashboard'); await paint(); s.restore();
    check(out, 'after Charts tab, Dashboard charts are redrawn', s.n.renderMonthly >= 1 && s.n.renderStock >= 1);
    check(out, 'after Charts tab, cards are not rebuilt', s.n.renderItems === 0, s.n.renderItems);
    // Window resized while away: everything redrawn for the new size.
    go('settings'); await paint(); window.dispatchEvent(new Event('resize')); await new Promise(r => setTimeout(r, 300));
    s = spy(fns); go('dashboard'); await paint(); s.restore();
    check(out, 'resize while away redraws Dashboard', s.n.renderItems >= 1 && s.n.renderMonthly >= 1);
    // Hidden-on-Dashboard charts are not drawn there.
    go('settings'); await paint(); render();
    s = spy(fns); go('dashboard'); await paint(); s.restore();
    check(out, 'Dashboard does not draw its hidden usage/top charts', s.n.renderUsage === 0 && s.n.renderTop === 0);
  },

  async charts(out) {
    check(out, '#dashTokens removed', !$('#dashTokens'));
    check(out, '#chartsPick removed', !$('#chartsPick'));
    check(out, 'applyChartToggles removed', typeof applyChartToggles === 'undefined');
    check(out, 'renderChartsPick removed', typeof renderChartsPick === 'undefined');
    const saved = prefs.charts;
    prefs.charts = { monthly: false, expiry: false, cover: false, stock: false };
    go('dashboard'); await new Promise(r => setTimeout(r, 400));
    const bodies = { monthly: '#monthly', expiry: '#expiry', cover: '#cover', stock: '#stockChart' };
    for (const sel of Object.values(bodies)) $(sel).innerHTML = '';
    render(); await new Promise(r => setTimeout(r, 600));
    for (const [k, sel] of Object.entries(bodies)) {
      const p = $(`#dashboard .panel[data-panel=${k}]`);
      check(out, `dashboard ${k} visible despite old off flag`, p && p.offsetParent !== null);
      check(out, `dashboard ${k} re-rendered despite old off flag`, $(sel).innerHTML.trim() !== '');
    }
    go('charts'); await new Promise(r => setTimeout(r, 400));
    for (const k of ['usage', 'monthly', 'expiry', 'top', 'cover', 'stock']) {
      const p = $(`#charts .panel[data-panel=${k}]`);
      check(out, `charts tab ${k} visible`, p && p.offsetParent !== null);
    }
    go('dashboard');
    if (saved === undefined) delete prefs.charts; else prefs.charts = saved;
  },
};

export async function run(group) {
  const names = group ? [group] : Object.keys(groups);
  const out = [];
  for (const g of names) {
    if (!groups[g]) { out.push({ name: `unknown group ${g}`, pass: false }); continue; }
    try { await groups[g](out); } catch (e) { out.push({ name: `${g} threw`, pass: false, detail: e && e.stack || String(e) }); }
  }
  return { passed: out.filter(r => r.pass).length, total: out.length, failures: out.filter(r => !r.pass), results: out };
}

export { groups, check, tick };
