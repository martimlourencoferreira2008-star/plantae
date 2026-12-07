// Calendário de rega: regas feitas (histórico) e regas previstas, por dia e por planta.
import { DAY } from './lib.js';

const WEEK = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D'];
const key = (t) => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const startOfDay = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const monthName = (y, m) => new Date(y, m, 1).toLocaleDateString('pt-PT', { month: 'long', year: 'numeric' });
const longDay = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('pt-PT', { weekday: 'long', day: 'numeric', month: 'long' }); };
const hm = (t) => new Date(t).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });

/** Regas feitas: histórico + última rega (sem duplicados). */
export function doneEvents(plants) {
  const out = [];
  for (const p of plants) {
    const ts = new Set((p.history || []).map(Number));
    if (p.lastWatered) ts.add(Number(p.lastWatered));
    const sorted = [...ts].filter(Number.isFinite).sort((a, b) => a - b);
    let prev = -1e15;
    for (const t of sorted) { if (t - prev > 60000) out.push({ t, plant: p }); prev = t; }
  }
  return out.sort((a, b) => b.t - a.t);
}

/** Regas previstas nos próximos dias (assumindo que se rega a tempo). Atrasadas contam para hoje. */
export function dueEvents(plants, now = Date.now(), horizonDays = 120) {
  const out = []; const today = startOfDay(now); const limit = today + horizonDays * DAY;
  for (const p of plants) {
    if (!p.freq || !p.lastWatered) continue;
    let t = startOfDay(p.lastWatered) + p.freq * DAY;
    const late = t < today;
    if (late) t = today;
    for (let i = 0; i < 400 && t <= limit; i++) { out.push({ t, plant: p, late: late && i === 0 }); t += p.freq * DAY; }
  }
  return out;
}

export function initCalendar({ h, icon, getPlants, water }) {
  const root = document.querySelector('#calPanel');
  const now0 = new Date();
  const S = { y: now0.getFullYear(), m: now0.getMonth(), sel: key(Date.now()), more: false };

  function render() {
    const plants = getPlants() || [];
    const done = doneEvents(plants);
    const due = dueEvents(plants);
    const doneBy = new Map(), dueBy = new Map();
    done.forEach((e) => { const k = key(e.t); (doneBy.get(k) || doneBy.set(k, []).get(k)).push(e); });
    due.forEach((e) => { const k = key(e.t); (dueBy.get(k) || dueBy.set(k, []).get(k)).push(e); });
    const todayK = key(Date.now());

    /* cabeçalho do mês */
    const move = (d) => { const nd = new Date(S.y, S.m + d, 1); S.y = nd.getFullYear(); S.m = nd.getMonth(); render(); };
    const head = h('div', { class: 'cal-head' },
      h('button', { class: 'pbtn', type: 'button', 'aria-label': 'Mês anterior', onclick: () => move(-1) }, h('span', { class: 'bk', text: '‹' })),
      h('b', { class: 'cal-title', text: monthName(S.y, S.m) }),
      h('button', { class: 'pbtn', type: 'button', 'aria-label': 'Mês seguinte', onclick: () => move(1) }, h('span', { class: 'bk', text: '›' })));

    /* grelha */
    const first = new Date(S.y, S.m, 1);
    const lead = (first.getDay() + 6) % 7; // segunda = 0
    const days = new Date(S.y, S.m + 1, 0).getDate();
    const grid = h('div', { class: 'cal-grid', role: 'grid', 'aria-label': monthName(S.y, S.m) });
    WEEK.forEach((w) => grid.append(h('span', { class: 'dow', text: w, 'aria-hidden': 'true' })));
    for (let i = 0; i < lead; i++) grid.append(h('span', { class: 'cell blank' }));
    let monthDone = 0;
    for (let d = 1; d <= days; d++) {
      const k = S.y + '-' + String(S.m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
      const dn = (doneBy.get(k) || []).length, up = (dueBy.get(k) || []).length;
      monthDone += dn;
      const cls = 'cell' + (k === todayK ? ' today' : '') + (k === S.sel ? ' sel' : '') + (dn ? ' hasdone' : '') + (up && !dn ? ' hasdue' : '');
      const label = d + (dn ? `, ${dn} rega${dn > 1 ? 's' : ''}` : '') + (up ? `, ${up} prevista${up > 1 ? 's' : ''}` : '');
      grid.append(h('button', { class: cls, type: 'button', 'aria-label': label, 'aria-pressed': String(k === S.sel), onclick: () => { S.sel = k; render(); } },
        h('span', { class: 'dn', text: String(d) }),
        h('span', { class: 'dots' }, dn ? h('i', { class: 'dot done' }) : null, up ? h('i', { class: 'dot due' }) : null)));
    }

    const legend = h('div', { class: 'cal-legend' },
      h('span', {}, h('i', { class: 'dot done' }), ' Regada'), h('span', {}, h('i', { class: 'dot due' }), ' Prevista'),
      h('span', { class: 'muted', text: monthDone ? `${monthDone} rega${monthDone > 1 ? 's' : ''} neste mês` : 'Sem regas neste mês' }));

    /* dia selecionado */
    const dayBox = h('div', { class: 'card cal-day' }, h('h4', { text: longDay(S.sel) }));
    const dDone = doneBy.get(S.sel) || [], dDue = dueBy.get(S.sel) || [];
    dDone.sort((a, b) => a.t - b.t).forEach((e) => dayBox.append(h('div', { class: 'ev done' }, h('span', { class: 'evi' }, icon('drop')), h('div', {}, h('b', { text: e.plant.name }), h('small', { text: 'Regada às ' + hm(e.t) })))));
    dDue.forEach((e) => {
      const canWater = S.sel <= todayK;
      dayBox.append(h('div', { class: 'ev due' + (e.late ? ' late' : '') }, h('span', { class: 'evi' }, icon('drop')),
        h('div', {}, h('b', { text: e.plant.name }), h('small', { text: e.late ? 'Rega em atraso' : S.sel === todayK ? 'Regar hoje' : 'Rega prevista' })),
        canWater ? h('button', { class: 'btn primary sm', type: 'button', text: 'Regar', onclick: () => water(e.plant) }) : null));
    });
    if (!dDone.length && !dDue.length) dayBox.append(h('p', { class: 'small muted', text: 'Nenhuma rega neste dia.' }));

    /* histórico */
    const shown = S.more ? done.slice(0, 60) : done.slice(0, 8);
    const histBox = h('div', { class: 'card cal-hist' }, h('h4', { text: 'Histórico de regas' }));
    if (!shown.length) histBox.append(h('p', { class: 'small muted', text: 'Ainda não regaste nenhuma planta. Toca na gota 💧 para registar.' }));
    let lastDay = '';
    shown.forEach((e) => {
      const k = key(e.t);
      if (k !== lastDay) { lastDay = k; histBox.append(h('div', { class: 'hday', text: k === todayK ? 'Hoje' : longDay(k) })); }
      histBox.append(h('button', { class: 'hrow', type: 'button', onclick: () => { S.sel = k; const d = new Date(e.t); S.y = d.getFullYear(); S.m = d.getMonth(); render(); } },
        h('span', { class: 'dot done' }), h('b', { text: e.plant.name }), h('small', { text: hm(e.t) })));
    });
    if (done.length > 8) histBox.append(h('button', { class: 'link', type: 'button', text: S.more ? 'Ver menos' : `Ver mais (${Math.min(done.length, 60) - 8})`, onclick: () => { S.more = !S.more; render(); } }));

    const todayBtn = h('button', { class: 'link', type: 'button', text: 'Ir para hoje', onclick: () => { const n = new Date(); S.y = n.getFullYear(); S.m = n.getMonth(); S.sel = todayK; render(); } });
    root.replaceChildren(h('div', { class: 'card cal' }, head, grid, legend, h('div', { class: 'cal-foot' }, todayBtn)), dayBox, histBox);
  }
  return { render };
}
