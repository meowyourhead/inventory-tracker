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
