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
