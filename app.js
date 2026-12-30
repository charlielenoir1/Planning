'use strict';
{
/* ---------- Données (sur l'appareil uniquement) ---------- */
const $ = s => document.querySelector(s), view = $('#view'), sheet = $('#sheet');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { toast('Stockage plein : modification non enregistrée'); return false; } };
const DAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const PAID = 'Congé payé', HOLIDAY = 'Férié', RECUP = 'Récup', OFF = [PAID, RECUP, HOLIDAY, 'Sans solde', 'Maladie', 'Autre'];
const EPOCH = '0000-01-01';
// sessions : { id, date, start, end, pause, note }, heures en « HH:MM » ; une fin avant le début tombe le lendemain
// presets : heures proposées en boutons sous Début et Fin, horaires remplis d'avance (from, to) et pause habituelle en minutes
// rates : taux horaires en euros, valables à partir de « from » comme les plans
// pay : nature du taux saisi (brut ou net) et cotisations salariales en %, pour passer de l'un à l'autre
// bank : { lundi: minutes supplémentaires mises en récup cette semaine-là } ; recupStart : compteur de récup au départ, en minutes
// cp : { days, on } : solde de congés payés en jours, tel qu'il était à la fin du jour « on »
// off : { date: motif }, motif vide pour un férié à compter comme un jour normal ; holidays : alsace, france ou non ; plans : heures prévues par jour (minutes, lundi d'abord), valables à partir de « from »
const blank = () => ({ sessions: [], off: {}, plans: [{ from: EPOCH, days: [420, 420, 420, 420, 420, 0, 0] }], presets: { start: ['06:45', '07:45'], end: ['15:30', '16:30'], from: '07:45', to: '15:30', pause: 45 }, rates: [], pay: { kind: 'brut', charges: 22 }, holidays: 'alsace', bank: {}, recupStart: 0, cp: null });
let data, byDay, first;
function load() { data = clean(read('heures.data', null)) || blank(); index(); }
function index() {
  byDay = new Map();
  data.sessions.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  for (const s of data.sessions) { if (!byDay.has(s.date)) byDay.set(s.date, []); byDay.get(s.date).push(s); }
  first = [...byDay.keys(), ...Object.keys(data.off).filter(d => data.off[d])].sort()[0] || '';
}
function save() { index(); write('heures.data', data); render(); }
const isDate = d => /^\d{4}-\d\d-\d\d$/.test(d) && !isNaN(noon(d)) && iso(noon(d)) === d, isTime = t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
function clean(d) { // écarte tout ce qui n'a pas la forme attendue (sauvegarde importée, stockage abîmé)
  if (!d || !Array.isArray(d.sessions)) return null;
  const out = blank();
  for (const s of d.sessions) {
    if (!s || !isDate(s.date) || !isTime(s.start) || !isTime(s.end) || s.start === s.end) continue;
    const pause = Math.max(0, Math.round(+s.pause || 0));
    if (pause < span(s)) out.sessions.push({ id: String(s.id || uid()), date: s.date, start: s.start, end: s.end, pause, note: String(s.note || '') });
  }
  for (const [k, v] of Object.entries(d.off || {})) if (isDate(k)) out.off[k] = String(v);
  for (const k of ['start', 'end']) if (Array.isArray(d.presets?.[k])) out.presets[k] = d.presets[k].filter(isTime).slice(0, 4);
  if (isTime(d.presets?.from) && isTime(d.presets.to) && d.presets.from !== d.presets.to) Object.assign(out.presets, { from: d.presets.from, to: d.presets.to });
  if (d.presets?.pause >= 0 && d.presets.pause <= 600) out.presets.pause = Math.round(d.presets.pause);
  const rates = (Array.isArray(d.rates) ? d.rates : []).filter(x => x && typeof x.from === 'string' && x.rate >= 0 && x.rate <= 1000);
  if (rates.some(x => x.from === EPOCH)) out.rates = rates.map(x => ({ from: x.from, rate: +x.rate })).sort((a, b) => a.from.localeCompare(b.from));
  if (d.pay?.kind === 'net') out.pay.kind = 'net';
  if (d.pay?.charges >= 0 && d.pay.charges <= 60) out.pay.charges = +d.pay.charges;
  for (const [k, v] of Object.entries(d.bank || {})) if (isDate(k) && wd(k) === 0 && v > 0 && v <= 10080) out.bank[k] = Math.round(v);
  if (Math.abs(d.recupStart) <= 60000) out.recupStart = Math.round(d.recupStart);
  if (d.cp?.days >= 0 && d.cp.days <= 200 && isDate(d.cp.on)) out.cp = { days: +d.cp.days, on: d.cp.on };
  if (['alsace', 'france', 'non'].includes(d.holidays)) out.holidays = d.holidays;
  const plans = (Array.isArray(d.plans) ? d.plans : []).filter(p => p && typeof p.from === 'string' && Array.isArray(p.days) && p.days.length === 7 && p.days.every(n => n >= 0 && n <= 1440));
  if (plans.some(p => p.from === EPOCH)) out.plans = plans.sort((a, b) => a.from.localeCompare(b.from));
  return out;
}

/* ---------- Dates et durées ---------- */
const pad = n => String(n).padStart(2, '0');
function iso(d) { return `${String(d.getFullYear()).padStart(4, '0')}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function noon(k) { return new Date(k + 'T12:00:00'); } // midi : les changements d'heure ne décalent jamais le jour
const add = (k, n) => { const d = noon(k); d.setDate(d.getDate() + n); return iso(d); };
const addMonths = (k, n) => { const d = noon(k), day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return iso(d); };
const today = () => iso(new Date());
const wd = k => (noon(k).getDay() + 6) % 7;
const monday = k => add(k, -wd(k));
const monthStart = k => k.slice(0, 8) + '01', monthEnd = k => add(addMonths(monthStart(k), 1), -1);
const range = (a, b) => { const r = []; for (let d = a; d <= b; d = add(d, 1)) r.push(d); return r; };
const say = (k, o) => noon(k).toLocaleDateString('fr-FR', o);
function weekNo(k) { const th = add(monday(k), 3), y = th.slice(0, 4); return Math.round((noon(th) - noon(monday(y + '-01-04'))) / 6048e5 + .5); }
const mins = t => +t.slice(0, 2) * 60 + +t.slice(3);
function span(s) { const n = mins(s.end) - mins(s.start); return n > 0 ? n : n + 1440; }
const len = s => span(s) - s.pause;
const fmt = m => m < 60 ? `${m}\u00a0min` : `${Math.floor(m / 60)}\u00a0h${m % 60 ? '\u00a0' + pad(m % 60) : ''}`;
const signed = m => (m > 0 ? '+' : m < 0 ? '−' : '') + (m ? fmt(Math.abs(m)) : '0\u00a0h');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ---------- Jours fériés ---------- */
const years = new Map();
function calendar(y) { // { date: nom }, fêtes mobiles calculées à partir de Pâques
  if (years.has(y)) return years.get(y);
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7, n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114, Y = String(y).padStart(4, '0');
  const easter = `${Y}-${pad(Math.floor(n / 31))}-${pad(n % 31 + 1)}`;
  const out = { [Y + '-01-01']: 'jour de l’An', [add(easter, -2)]: 'Vendredi saint', [add(easter, 1)]: 'lundi de Pâques', [Y + '-07-14']: 'fête nationale', [Y + '-08-15']: 'Assomption', [Y + '-11-01']: 'Toussaint', [Y + '-11-11']: 'Armistice', [Y + '-12-25']: 'Noël', [Y + '-12-26']: 'Saint-Étienne' };
  for (const [d, name] of [[add(easter, 39), 'Ascension'], [add(easter, 50), 'lundi de Pentecôte'], [Y + '-05-01', 'fête du Travail'], [Y + '-05-08', 'Victoire 1945']]) out[d] = out[d] ? `${out[d]} et ${name}` : name;
  years.set(y, out);
  return out;
}
function holiday(d) { // nom du jour férié, vide sinon
  const name = data.holidays === 'non' ? '' : calendar(+d.slice(0, 4))[d] || '';
  return data.holidays === 'france' && /^(Vendredi saint|Saint-Étienne)$/.test(name) ? '' : name;
}
const auto = d => !Object.hasOwn(data.off, d) && d >= (first || today()) && !!holiday(d); // avant le début du suivi, rien n'est ajouté
const offOf = d => data.off[d] || (auto(d) ? HOLIDAY : '');
const label = d => offOf(d) === HOLIDAY && holiday(d) ? `Férié (${holiday(d)})` : offOf(d);

/* ---------- Calculs ---------- */
const base = d => data.plans.findLast(p => p.from <= d).days[wd(d)];
const present = d => (byDay.get(d) || []).reduce((n, s) => n + len(s), 0);
const credited = d => offOf(d) === PAID || offOf(d) === HOLIDAY;
const leave = d => credited(d) && !(auto(d) && d > today()) ? Math.max(0, base(d) - present(d)) : 0; // congé payé ou férié : complète la journée jusqu'aux heures prévues ; un férié à venir n'est compté que le jour venu
const weekly = d => offOf(d) === HOLIDAY ? present(d) : present(d) + leave(d); // heures qui rapprochent des 35 h : pas les fériés chômés
const worked = d => present(d) + leave(d);
const planned = d => offOf(d) && !credited(d) ? 0 : base(d);
const rateOn = d => data.rates.findLast(x => x.from <= d)?.rate || 0;
const TIER1 = 35 * 60, TIER2 = 43 * 60; // heures supplémentaires de la semaine : +25 % de la 36e à la 43e, +50 % ensuite
function split(d, m) { // m minutes travaillées le jour d, réparties en [normales, +25 %, +50 %] selon ce qui précède dans la semaine
  const a = total(range(monday(d), d).slice(0, -1), weekly), b = a + m, upTo = x => Math.max(0, Math.min(b, x) - Math.min(a, x));
  return [upTo(TIER1), upTo(TIER2) - upTo(TIER1), m - upTo(TIER2)];
}
const pay = (d, m) => { const [n, q, h] = split(d, m); return (n + q * 1.25 + h * 1.5) * rateOn(d) / 60; };
const doubled = d => offOf(d) === HOLIDAY ? present(d) : 0;
const dueFor = d => pay(d, weekly(d)) + (worked(d) - weekly(d) + doubled(d)) * rateOn(d) / 60; // férié : heures chômées au taux normal, heures travaillées payées une fois de plus
const recupNeed = d => offOf(d) === RECUP ? Math.max(0, base(d) - present(d)) : 0; // minutes de récup prises ce jour-là, payées au taux normal
function banked(d) { // part des heures supplémentaires du jour mise en récup : [minutes faites, minutes gagnées avec la majoration]
  let left = data.bank[monday(d)] || 0;
  if (!left) return [0, 0];
  const week = range(monday(d), add(monday(d), 6)).map(x => [x, split(x, weekly(x))]), out = [0, 0];
  for (const [tier, rate] of [[1, 1.25], [2, 1.5]]) for (const [x, parts] of week) { // d'abord les heures à +25 %
    const take = Math.min(left, parts[tier]);
    left -= take;
    if (x === d) { out[0] += take; out[1] += take * rate; }
  }
  return out;
}
const weekOf = m => range(m, add(m, 6));
const overtime = m => total(weekOf(m), d => { const [, q, h] = split(d, weekly(d)); return q + h; });
function counter() { // compteur de récup à ce jour, en minutes
  const gained = Object.keys(data.bank).reduce((n, m) => n + Math.round(total(weekOf(m), d => banked(d)[1])), 0);
  return Math.round(data.recupStart + gained - total(Object.keys(data.off).filter(d => d <= today()), recupNeed));
}
const cpUsed = d => leave(d) && offOf(d) === PAID ? Math.max(.5, Math.round(leave(d) / base(d) * 2) / 2) : 0; // en jours, à la demi-journée
function cpBalance() { // { left: jours restants à ce jour, ahead: jours déjà posés plus tard }
  const t = today(), days = Object.keys(data.off).filter(d => d > data.cp.on);
  return { left: data.cp.days - total(days.filter(d => d <= t), cpUsed), ahead: total(days.filter(d => d > t), cpUsed) };
}
const inDays = n => `${n.toLocaleString('fr-FR', { maximumFractionDigits: 2 }).replace('-', '−')}\u00a0j`;
const amount = m => m < 0 ? signed(m) : m ? fmt(m) : '0\u00a0h';
const earned = d => dueFor(d) + ((d <= today() ? recupNeed(d) : 0) - banked(d)[1]) * rateOn(d) / 60;
function both(sum) { // montant au taux saisi → brut et net ; celui qui n'est pas saisi est estimé
  const keep = 1 - data.pay.charges / 100, net = data.pay.kind === 'net';
  return { net, gross: euros(net ? sum / keep : sum), after: euros(net ? sum : sum * keep) };
}
function hero(days, sub) { // heures en grand, montants à droite ; « ≈ » marque celui qui est estimé
  const w = total(days, worked), sum = total(days, earned), { net, gross, after } = both(sum);
  const text = w ? fmt(w) : '0\u00a0h', size = text.length > 8 ? ' longer' : text.length > 6 ? ' long' : ''; // un long total rétrécit pour laisser la place aux montants
  return `<div class="hero"><p class="big${size}">${text}</p>${sum ? `<div class="money num"><p>${net ? '≈\u00a0' : ''}<b class="gross">${gross}</b> brut</p><p>${net ? '' : '≈\u00a0'}<b class="net">${after}</b> net</p></div>` : ''}</div><p class="soft">${sub}</p>${sum ? extras(days) : ''}`;
}
function extras(days) { // « dont 3 h à +25 % et 1 h à +50 % »
  const sum = days.map(d => [...split(d, weekly(d)), doubled(d)]).reduce((t, x) => t.map((n, i) => n + x[i]), [0, 0, 0, 0]);
  const parts = [[sum[1], '+25'], [sum[2], '+50'], [sum[3], '+100']].filter(x => x[0]).map(([m, p]) => `${fmt(m)} à ${p}\u00a0%`);
  const [min, gain] = [0, 1].map(i => Math.round(total(days, d => banked(d)[i]))), note = min ? `<p class="soft small extras">${fmt(min)} mises en récup, soit ${fmt(gain)} au compteur</p>` : '';
  return (parts.length ? `<p class="soft small extras">dont ${parts.join(', ').replace(/, ([^,]*)$/, ' et $1')}</p>` : '') + note;
}
const euros = n => n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
const due = d => first && d < first ? 0 : planned(d); // rien n'est attendu avant le premier jour suivi
const total = (days, f) => days.reduce((n, d) => n + f(d), 0);
function gap(a, b) { // écart entre travaillé et prévu ; null si rien n'est encore suivi sur la période
  const t = today(), from = first && first > a ? first : a, to = b > t ? t : b;
  if (!first || from > to) return null;
  return total(range(from, to), d => { const g = worked(d) - planned(d); return (d === t ? Math.max(0, g) : g) - banked(d)[0]; }); // la journée en cours ne compte pas comme un retard
}
function clash(s) { // créneau existant qui chevauche s, y compris la veille et le lendemain
  const at = x => { const o = Math.round((noon(x.date) - noon(s.date)) / 864e5) * 1440 + mins(x.start); return [o, o + span(x)]; };
  const [a, b] = at(s);
  return [-1, 0, 1].flatMap(n => byDay.get(add(s.date, n)) || []).find(x => { const [c, d] = at(x); return x.id !== s.id && c < b && a < d; });
}
function check(s) {
  if (!isDate(s.date)) return 'Choisis une date.';
  if (!isTime(s.start) || !isTime(s.end)) return 'Indique l’heure de début et l’heure de fin.';
  if (s.start === s.end) return 'Le début et la fin sont à la même heure.';
  if (!(s.pause >= 0)) return 'La pause doit être un nombre de minutes.';
  if (s.pause >= span(s)) return 'La pause est plus longue que le créneau.';
  const c = clash(s);
  return c ? `Ce créneau en chevauche un autre : ${c.start} – ${c.end}${c.date === s.date ? '' : ' le ' + say(c.date, { day: 'numeric', month: 'long' })}.` : '';
}

/* ---------- Écrans ---------- */
let page = 'jour', at = ''; // at vide : aujourd'hui, même si minuit passe
const day = () => at || today();
const arrow = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d < 0 ? 'm15 5-7 7 7 7' : 'm9 5 7 7-7 7'}"/></svg>`;
const NAMES = { jour: ['Jour précédent', 'Jour suivant'], semaine: ['Semaine précédente', 'Semaine suivante'], mois: ['Mois précédent', 'Mois suivant'], annee: ['Année précédente', 'Année suivante'] };
const WHOLE = { semaine: monday, mois: monthStart, annee: k => k.slice(0, 4), jour: k => k };
function head(title, sub, prev, next) {
  const here = WHOLE[page](day()) === WHOLE[page](today());
  return `<header><div><h1>${title}</h1>${sub ? `<p class="soft small">${sub}</p>` : ''}</div><div class="step"><a href="#${page}/${prev}" aria-label="${NAMES[page][0]}">${arrow(-1)}</a>${here ? '' : `<a href="#${page}" style="padding:0 12px">Auj.</a>`}<a href="#${page}/${next}" aria-label="${NAMES[page][1]}">${arrow(1)}</a></div></header>`;
}
function summary(a, b) {
  const g = gap(a, b), all = first ? gap(first, today()) : null, current = a <= today() && b >= today();
  return `${hero(range(a, b), `sur ${fmt(total(range(a, b), due))} prévues`)}
  <dl class="sum"><dt>${current ? 'Écart à ce jour' : 'Écart'}</dt><dd class="num">${g === null ? '–' : signed(g)}</dd>${all === null ? '' : `<dt>Solde depuis le ${say(first, { day: 'numeric', month: 'short', year: 'numeric' })}</dt><dd class="num">${signed(all)}</dd>`}</dl>`;
}
function recup(m) { // compteurs de récup et de congés payés ; m : lundi de la semaine affichée, pour y mettre des heures
  const extra = m ? overtime(m) : 0;
  const cp = data.cp && cpBalance();
  return `<div class="recup"><div><span class="soft small">Récup</span><strong class="num">${amount(counter())}</strong>${extra ? `<button class="btn" data-act="bank">${data.bank[m] ? 'Modifier' : 'Mettre en récup'}</button>` : ''}</div>
    <div><span class="soft small">Congés payés</span>${cp ? `<strong class="num cp">${inDays(cp.left)}</strong>${cp.ahead ? `<span class="soft small">dont ${inDays(cp.ahead)} à venir</span>` : ''}` : '<a class="small" href="#reglages">Indiquer mon solde</a>'}</div></div>`;
}
function gainOf(m, min) { // minutes de récup obtenues pour min minutes supplémentaires de la semaine
  const q = total(weekOf(m), d => split(d, weekly(d))[1]);
  return Math.round(Math.min(min, q) * 1.25 + Math.max(0, min - q) * 1.5);
}
function bars(rows) { // rows : { href, name, sub, w, p, now, off }
  const max = Math.max(60, ...rows.map(r => Math.max(r.w, r.p)));
  return `<div class="list bars">${rows.map(r => `<a href="${r.href}"${r.now ? ' aria-current="date"' : ''} aria-label="${esc(`${r.name} ${r.sub || ''} : ${fmt(r.w)} sur ${fmt(r.p)} prévues${r.off ? ', ' + r.off : ''}`)}"><span class="name day">${r.name}${r.sub ? `<small>${r.sub}</small>` : ''}</span><span class="plot">${r.w ? `<i${r.rest ? ' class="rest"' : ''} style="width:${r.w / max * 100}%"></i>` : ''}${r.p ? `<b style="left:${r.p / max * 100}%"></b>` : ''}</span><span class="val num${r.w ? '' : ' none'}">${r.w ? fmt(r.w) : r.off ? esc(r.off) : '–'}</span></a>`).join('')}</div><p class="key soft small">Heures prévues</p>`;
}
function band(d) {
  const list = (byDay.get(d) || []).map(s => [mins(s.start), mins(s.start) + span(s)]);
  const from = Math.floor(Math.min(8 * 60, ...list.map(x => x[0])) / 120) * 2, to = Math.min(48, Math.ceil(Math.max(20 * 60, ...list.map(x => x[1])) / 120) * 2);
  const x = m => (m / 60 - from) / (to - from) * 100, by = to - from > 14 ? 4 : 2, ticks = [];
  for (let h = from; h <= to; h += by) ticks.push(`<span style="left:${x(h * 60)}%">${h % 24}\u00a0h</span>`);
  return `<div class="band" aria-hidden="true"><div class="track">${list.map(([a, b]) => `<i style="left:${x(a)}%;width:${x(b) - x(a)}%"></i>`).join('')}</div><div class="hours">${ticks.join('')}</div></div>`;
}
function usual(d) { // premier créneau : horaires par défaut ; suivants : créneau de même rang du dernier jour saisi avant d
  const list = byDay.get(d) || [], n = list.length, { from, to, pause } = data.presets;
  if (!n) return { start: from, end: to, pause };
  const prev = data.sessions.findLast(s => s.date < d), s = prev && byDay.get(prev.date)[n], end = list.at(-1).end;
  return s && end <= s.start ? { start: s.start, end: s.end, pause: s.pause } : { start: end, end: '', pause: 0 };
}
const chip = t => `${+t.slice(0, 2)}h${t.slice(3)}`;
function times(s) { // champs Début et Fin, avec leurs heures habituelles à toucher
  return `<div class="pair times">${[['start', 'Début'], ['end', 'Fin']].map(([k, name]) => `<div><label>${name}<input class="field" type="time" name="${k}" value="${s[k]}"></label><div class="chips">${data.presets[k].map(t => `<button type="button" data-act="preset" data-for="${k}" data-time="${t}" aria-label="${name} à ${chip(t)}" aria-pressed="${t === s[k]}">${chip(t)}</button>`).join('')}</div></div>`).join('')}</div>`;
}
function press(form) { for (const b of form.querySelectorAll('[data-time]')) b.setAttribute('aria-pressed', form.elements[b.dataset.for].value === b.dataset.time); }
function forecast(s) { // durée et gain des horaires affichés, avant d'enregistrer
  if (!isTime(s.start) || !isTime(s.end) || s.start === s.end || !(s.pause >= 0) || s.pause >= span(s)) return '';
  const rate = rateOn(day()), { net, gross, after } = both(pay(day(), len(s)));
  return `${fmt(len(s))}${rate ? `, soit <strong>${gross} brut</strong>${net ? ' (estimé)' : ''} et <strong>${after} net</strong>${net ? '' : ' (estimé)'}${split(day(), len(s))[0] < len(s) ? ', heures supplémentaires majorées' : ''}` : ' de travail. <a href="#reglages">Fixer mon taux horaire</a>'}`;
}
function quick(d) {
  const s = usual(d);
  return `<form id="quick" class="stack" novalidate>${times(s)}
    <div class="pair save"><label>Pause, en minutes<input class="field" type="number" inputmode="numeric" min="0" name="pause" value="${s.pause || ''}" placeholder="0"></label><button class="btn hot">Enregistrer</button></div><p id="forecast" class="num">${forecast(s)}</p><p class="err" role="alert"></p></form>`;
}
function preview(form) {
  if (form?.id !== 'quick') return;
  const f = form.elements;
  $('#forecast').innerHTML = forecast({ start: f.start.value, end: f.end.value, pause: f.pause.validity.badInput ? NaN : Math.round(+f.pause.value) });
}
const screens = {
  jour() {
    const d = day(), t = today(), w = worked(d), p = planned(d), off = offOf(d), left = p - w, list = byDay.get(d) || [], ask = p && !off;
    let state = doubled(d) ? `${label(d)} travaillé, payé double${leave(d) ? `, ${fmt(leave(d))} comptées en plus` : ''}` : leave(d) ? `${label(d)}, ${fmt(leave(d))} comptées` : auto(d) && p ? `${label(d)}, ${fmt(p)} seront comptées` : recupNeed(d) ? `Récup payée, ${fmt(recupNeed(d))} ${d > t ? 'seront ' : ''}retirées du compteur` : p ? `sur ${fmt(p)} prévues` : off ? `${esc(label(d))}, aucune heure prévue` : 'Aucune heure prévue';
    if (w && left < 0) state += `, ${signed(-left)}`;
    else if (w && d === t && left > 0 && !off) state += `, encore ${fmt(left)}`;
    return head(say(d, { weekday: 'long', day: 'numeric', month: 'long' }), d.slice(0, 4) === t.slice(0, 4) ? '' : d.slice(0, 4), add(d, -1), add(d, 1))
      + `${hero([d], state)}${list.length ? `${band(d)}<div class="list">${list.map(s => `<button class="slot" data-act="edit" data-id="${esc(s.id)}"><span><strong class="num">${s.start} – ${s.end}</strong>${s.pause || s.note ? `<small>${[s.pause ? `Pause ${fmt(s.pause)}` : '', esc(s.note)].filter(Boolean).join(' · ')}</small>` : ''}</span><span class="num">${fmt(len(s))}</span></button>`).join('')}</div>` : ask ? quick(d) : ''}
      <div class="${list.length || !ask ? 'pair' : 'stack'}" style="margin-top:${list.length || ask ? 10 : 24}px">${list.length || !ask ? '<button class="btn" data-act="new">Ajouter un créneau</button>' : ''}${off ? `<button class="btn" data-act="present">${off === HOLIDAY ? 'Compter comme jour normal' : 'Retirer l’absence'}</button>` : '<button class="btn" data-act="off">Noter une absence</button>'}</div>`;
  },
  semaine() {
    const a = monday(day()), b = add(a, 6), same = a.slice(0, 7) === b.slice(0, 7);
    return head(`Semaine ${weekNo(a)}`, `${say(a, same ? { day: 'numeric' } : { day: 'numeric', month: 'long' })} – ${say(b, { day: 'numeric', month: 'long', year: 'numeric' })}`, add(a, -7), add(a, 7))
      + summary(a, b) + recup(a) + bars(range(a, b).map(d => ({ href: '#jour/' + d, name: DAYS[wd(d)], sub: say(d, { day: 'numeric', month: 'short' }) + (credited(d) && worked(d) ? ' ' + offOf(d).toLowerCase() : ''), rest: leave(d) && !present(d), w: worked(d), p: due(d), now: d === today(), off: offOf(d) })));
  },
  mois() {
    const a = monthStart(day()), b = monthEnd(a), t = today(), short = m => `${Math.floor(m / 60)}:${pad(m % 60)}`, rows = [];
    for (let m = monday(a); m <= b; m = add(m, 7)) {
      const days = range(m, add(m, 6)), sum = total(days.filter(d => d >= a && d <= b), worked);
      rows.push(`<tr>${days.map(d => { if (d < a || d > b) return '<td></td>'; const w = worked(d), off = offOf(d); return `<td><a href="#jour/${d}"${d === t ? ' class="now" aria-current="date"' : ''} aria-label="${esc(`${say(d, { weekday: 'long', day: 'numeric', month: 'long' })} : ${w ? fmt(w) + (credited(d) ? ', ' + label(d) : '') : label(d) || 'rien'}`)}">${+d.slice(8)}${w && credited(d) ? `<span class="off">${off === PAID ? 'CP' : off}</span>` : ''}${w ? `<b class="num">${short(w)}</b>` : off ? `<span class="off">${off === HOLIDAY || off === RECUP ? off : 'Abs.'}</span>` : ''}</a></td>`; }).join('')}<td class="wk"><a href="#semaine/${m}" aria-label="Semaine ${weekNo(m)} : ${fmt(sum)} ce mois-ci">S${weekNo(m)}<b class="num">${sum ? short(sum) : '–'}</b></a></td></tr>`);
    }
    return head(say(a, { month: 'long', year: 'numeric' }), '', addMonths(a, -1), addMonths(a, 1)) + summary(a, b) + recup()
      + `<table class="cal"><thead><tr>${DAYS.map(d => `<th scope="col"><abbr title="${d}" style="text-decoration:none">${d[0].toUpperCase()}</abbr></th>`).join('')}<th scope="col" style="width:15%;text-align:right;padding-right:6px">Total</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
  },
  annee() {
    const y = day().slice(0, 4), a = y + '-01-01', months = Array.from({ length: 12 }, (_, i) => `${y}-${pad(i + 1)}-01`);
    return head(y, '', addMonths(a, -12), addMonths(a, 12)) + summary(a, y + '-12-31') + recup()
      + bars(months.map(m => { const days = range(m, monthEnd(m)); return { href: '#mois/' + m, name: say(m, { month: 'long' }), w: total(days, worked), p: total(days, due), now: m === monthStart(today()) }; }));
  },
  reglages() {
    const p = data.plans.findLast(p => p.from <= today()).days, at = read('heures.saved', 0);
    return `<header><h1>Réglages</h1></header>
      <h2 style="margin-top:0">Heures prévues</h2><form id="plan" class="stack" novalidate><p class="soft">Par exemple 7, 7,5 ou 7h30. Laisse 0 pour un jour non travaillé.</p>
      <div class="week">${DAYS.map((d, i) => `<label><span class="day" style="display:block">${d}</span><input class="field" name="d${i}" autocomplete="off" value="${p[i] ? fmt(p[i]) : 0}"></label>`).join('')}<strong>Total</strong><strong class="num" id="sum" style="text-align:right;padding-right:14px">${fmt(p.reduce((x, y) => x + y, 0))}</strong></div>
      <label>Appliquer<select class="field" name="scope"><option value="week">À partir de cette semaine</option><option value="all">Partout, semaines passées comprises</option></select></label>
      <p class="err" role="alert"></p><button class="btn hot">Enregistrer les heures prévues</button></form>
      <h2>Taux horaire</h2><form id="pay" class="stack" novalidate><p class="soft">Sert à calculer ce que tu gagnes, en brut et en net. Chaque semaine, les heures sont majorées de 25 % de la 36e à la 43e, puis de 50 % au-delà. Les congés payés comptent dans ce calcul, pas les jours fériés non travaillés. Les heures travaillées un jour férié sont payées double. Un jour de récup est payé normalement.</p>
      <label>Euros par heure<input class="field" name="rate" inputmode="decimal" autocomplete="off" placeholder="Par exemple 12,50" value="${rateOn(today()) ? String(rateOn(today())).replace('.', ',') : ''}"></label>
      <div class="pair"><label>Ce taux est<select class="field" name="kind"><option value="brut">Brut</option><option value="net"${data.pay.kind === 'net' ? ' selected' : ''}>Net</option></select></label><label>Cotisations, en %<input class="field" name="charges" inputmode="decimal" autocomplete="off" value="${String(data.pay.charges).replace('.', ',')}"></label></div>
      <p class="soft small">Les cotisations sont la part retirée du brut pour obtenir le net, souvent autour de 22 % pour un salarié non cadre. Ta fiche de paie permet de l’ajuster.</p>
      ${data.rates.length ? '<label>Appliquer<select class="field" name="scope"><option value="week">À partir de cette semaine</option><option value="all">Partout, semaines passées comprises</option></select></label>' : ''}
      <p class="err" role="alert"></p><button class="btn">Enregistrer le taux horaire</button></form>
      <h2>Congés payés</h2><form id="cp" class="stack" novalidate><p class="soft">Regarde le solde sur ta fiche de paie. Les congés payés notés à partir de demain en seront retirés. Quand tu en gagnes de nouveaux, mets le solde à jour ici.</p>
      <label>Jours qu’il me reste aujourd’hui<input class="field" name="days" inputmode="decimal" autocomplete="off" placeholder="Par exemple 12,5" value="${data.cp ? String(+cpBalance().left.toFixed(2)).replace('.', ',') : ''}"></label>
      <p class="err" role="alert"></p><button class="btn">Enregistrer le solde</button></form>
      <h2>Récup</h2><form id="recup" class="stack" novalidate><p class="soft">Compteur actuel : <strong class="num">${amount(counter())}</strong>. Pour le remplir, ouvre une semaine avec des heures supplémentaires et touche « Mettre en récup ».</p>
      <label>Heures déjà au compteur avant Planitaf<input class="field" name="start" autocomplete="off" placeholder="Par exemple 12h30" value="${data.recupStart ? fmt(data.recupStart) : ''}"></label>
      <p class="err" role="alert"></p><button class="btn">Enregistrer le compteur</button></form>
      <h2>Jours fériés</h2><form id="holidays" class="stack" novalidate><p class="soft">Ils sont remplis tout seuls. Si tu travailles un jour férié, ajoute simplement ton créneau : il est payé double.</p>
      <label>Calendrier<select class="field" name="region">${[['alsace', 'Alsace-Moselle (Vendredi saint et 26 décembre en plus)'], ['france', 'Reste de la France'], ['non', 'Ne pas les remplir']].map(([v, t]) => `<option value="${v}"${v === data.holidays ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
      <p class="err" role="alert"></p><button class="btn">Enregistrer le calendrier</button></form>
      <h2>Horaires habituels</h2><form id="presets" class="stack" novalidate><p class="soft">Les boutons proposés sous Début et Fin : sépare les heures par une virgule, quatre au plus. En dessous, ce qui est rempli d’avance chaque jour.</p>
      <div class="pair"><label>Début<input class="field" name="start" autocomplete="off" value="${data.presets.start.map(chip).join(', ')}"></label><label>Fin<input class="field" name="end" autocomplete="off" value="${data.presets.end.map(chip).join(', ')}"></label></div>
      <div class="pair"><label>Début par défaut<input class="field" type="time" name="from" value="${data.presets.from}"></label><label>Fin par défaut<input class="field" type="time" name="to" value="${data.presets.to}"></label></div>
      <label>Pause par défaut, en minutes<input class="field" type="number" inputmode="numeric" min="0" name="pause" value="${data.presets.pause}"></label>
      <p class="err" role="alert"></p><button class="btn">Enregistrer les horaires habituels</button></form>
      <h2>Rappel</h2><div class="stack"><p class="soft">Ton iPhone te rappelle de noter tes heures à 19 h, du lundi au vendredi. Le rappel s’ajoute dans l’app Calendrier, où tu peux changer l’heure ou le supprimer.</p>
      <a class="btn" href="rappel.ics" target="_blank" rel="noopener">Ajouter le rappel</a><p class="soft">Si rien ne s’ouvre, copie le lien et colle-le dans Safari.</p><button class="btn" data-act="link">Copier le lien</button></div>
      <h2>Exporter</h2><div class="stack"><p class="soft">Un tableau de tous tes créneaux et absences, à ouvrir dans Excel ou Numbers.</p><button class="btn" data-act="csv">Exporter le tableau</button></div>
      <h2>Sauvegarde</h2><div class="stack"><p class="soft">Tes heures n’existent que sur cet appareil. ${at ? `Dernière sauvegarde le ${new Date(at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}.` : 'Aucune sauvegarde pour l’instant.'}</p><button class="btn" data-act="backup">Sauvegarder</button><button class="btn" data-act="restore">Restaurer une sauvegarde</button><input type="file" id="file" accept=".json,application/json" hidden></div>`;
  }
};
function route() {
  const [p, d] = location.hash.slice(1).split('/');
  page = Object.hasOwn(screens, p) ? p : 'jour'; at = d && isDate(d) && d !== today() ? d : '';
  render(); scrollTo(0, 0);
}
function render() {
  const f = view.contains(document.activeElement) ? document.activeElement : null, k = f && (f.dataset.id ? `[data-id="${CSS.escape(f.dataset.id)}"]` : f.dataset.act ? `[data-act="${f.dataset.act}"]` : f.getAttribute('href') ? `[href="${f.getAttribute('href')}"]` : '');
  view.innerHTML = screens[page]();
  if (k) view.querySelector(k)?.focus({ preventScroll: true });
  for (const a of $('#tabs').children) { // les onglets gardent la période consultée
    const id = a.getAttribute('href').slice(1).split('/')[0];
    a.setAttribute('href', '#' + id + (at && id !== 'reglages' ? '/' + at : ''));
    if (id === page) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
}

/* ---------- Fenêtres ---------- */
let editing = null, undo = null, toastTimer;
function toast(text, back) {
  undo = back || null;
  $('#toast').innerHTML = `<span>${esc(text)}</span>${back ? '<button data-act="undo">Annuler</button>' : ''}`;
  $('#toast').classList.add('on'); clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').classList.remove('on'); undo = null; }, back ? 7000 : 3500);
}
function open(html) { sheet.innerHTML = html; if (!sheet.open) sheet.showModal(); }
function slotSheet(s, kind, title) { // kind : new ou edit
  editing = { kind, id: s.id };
  open(`<form id="slot" class="stack" novalidate><h1 id="sheet-title">${title}</h1><label>Date<input class="field" type="date" name="date" value="${s.date}"></label>
    ${times(s)}
    <label>Pause, en minutes<input class="field" type="number" inputmode="numeric" min="0" name="pause" value="${s.pause || ''}" placeholder="0"></label>
    <label>Note<input class="field" name="note" maxlength="200" value="${esc(s.note)}" placeholder="Client, projet, lieu…"></label>
    <p class="err" role="alert"></p><button class="btn hot">Enregistrer</button>
    <div class="pair">${kind === 'new' ? '' : `<button type="button" class="btn" data-act="remove">Supprimer</button>`}<button type="button" class="btn" data-act="close"${kind === 'new' ? ' style="grid-column:span 2"' : ''}>Annuler</button></div></form>`);
}
const acts = {
  preset(b) { b.form.elements[b.dataset.for].value = b.dataset.time; press(b.form); preview(b.form); },
  new() {
    const d = day();
    slotSheet({ id: uid(), date: d, note: '', ...usual(d) }, 'new', 'Nouveau créneau');
  },
  edit(b) { slotSheet(data.sessions.find(s => s.id === b.dataset.id), 'edit', 'Modifier le créneau'); },
  remove() {
    sheet.close();
    const s = data.sessions.find(x => x.id === editing.id);
    data.sessions = data.sessions.filter(x => x !== s); save();
    toast('Créneau supprimé', () => { data.sessions.push(s); save(); });
  },
  off() { const d = day(); open(`<form id="away" class="stack" novalidate><h1 id="sheet-title">Noter une absence</h1><p class="soft">Un congé payé ou un jour férié compte tes heures prévues. Une récup est payée normalement et retirée de ton compteur de récup. Les autres absences ne comptent rien. Sur plusieurs jours, les fériés du calendrier restent fériés.</p><label>Motif<select class="field" name="why">${OFF.map(o => `<option>${o}</option>`).join('')}</select></label><div class="pair"><label>Du<input class="field" type="date" name="from" value="${d}"></label><label>Au<input class="field" type="date" name="to" value="${d}"></label></div><p class="err" role="alert"></p><button class="btn hot">Enregistrer</button><button type="button" class="btn" data-act="close">Annuler</button></form>`); },
  present() {
    const d = day(), had = Object.hasOwn(data.off, d), was = data.off[d], normal = offOf(d) === HOLIDAY && holiday(d);
    if (normal) data.off[d] = ''; else delete data.off[d];
    save(); toast(normal ? 'Compté comme un jour normal' : 'Absence retirée', () => { if (had) data.off[d] = was; else delete data.off[d]; save(); });
  },
  bank() {
    const m = monday(day()), max = overtime(m), now = Math.min(data.bank[m] || max, max);
    open(`<form id="bank" class="stack" novalidate><h1 id="sheet-title">Mettre en récup</h1><p class="soft">Tu as ${fmt(max)} supplémentaires cette semaine. Celles mises en récup ne sont pas payées cette semaine : elles vont au compteur, majoration comprise. Écris 0 pour tout faire payer.</p>
      <label>Heures à mettre en récup<input class="field" name="hours" autocomplete="off" value="${fmt(now)}"></label><p id="gain" class="num">${fmt(gainOf(m, now))} au compteur</p><p class="err" role="alert"></p><button class="btn hot">Enregistrer</button><button type="button" class="btn" data-act="close">Annuler</button></form>`);
  },
  link() {
    const url = new URL('rappel.ics', location.href).href;
    const failed = () => toast('Copie impossible. Appuie longtemps sur « Ajouter le rappel ».');
    if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => toast('Lien copié'), failed); else failed();
  },
  close() { sheet.close(); },
  undo() { const f = undo; $('#toast').classList.remove('on'); undo = null; f?.(); },
  csv() {
    if (!first) return toast('Rien à exporter pour l’instant');
    const cell = v => { v = String(v); if (/^[=+\-@]/.test(v)) v = "'" + v; return /[";\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
    const rows = [...data.sessions.map(s => [s.date, DAYS[wd(s.date)], s.start, s.end, s.pause, (len(s) / 60).toFixed(2).replace('.', ','), s.note]), ...range(first, today()).filter(auto).concat(Object.keys(data.off).filter(d => data.off[d])).map(d => [d, label(d)]).map(([d, w]) => [d, DAYS[wd(d)], '', '', '', leave(d) ? (leave(d) / 60).toFixed(2).replace('.', ',') : '', w])].sort((a, b) => (a[0] + a[2]).localeCompare(b[0] + b[2]));
    give('\ufeff' + [['Date', 'Jour', 'Début', 'Fin', 'Pause (min)', 'Durée (h)', 'Note'], ...rows].map(r => r.map(cell).join(';')).join('\r\n'), `heures-${today()}.csv`, 'text/csv');
  },
  async backup() { if (await give(JSON.stringify({ app: 'heures', version: 1, ...data }), `planitaf-sauvegarde-${today()}.json`, 'application/json')) { write('heures.saved', Date.now()); render(); } },
  restore() { $('#file').click(); }
};
async function give(text, name, type) { // feuille de partage sur téléphone, téléchargement ailleurs
  const file = new File([text], name, { type });
  if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: name });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); toast('Fichier créé'); return true;
}
function parse(v, max = 1440) { // « 7 », « 7,5 », « 7h30 », « 7:30 », « 45 min » → minutes
  v = v.replace(/\s/g, '').toLowerCase().replace(',', '.');
  let m, n = NaN;
  if (!v) n = 0; else if ((m = v.match(/^(\d{1,3})[h:](\d{1,2})?$/))) n = +(m[2] || 0) < 60 ? m[1] * 60 + +(m[2] || 0) : NaN;
  else if ((m = v.match(/^(\d+)min$/))) n = +m[1]; else if (/^\d+(\.\d+)?$/.test(v)) n = Math.round(v * 60);
  return n <= max ? n : NaN;
}
const forms = {
  slot(f, fail) {
    const s = { id: editing.id, date: f.date.value, start: f.start.value, end: f.end.value, pause: f.pause.validity.badInput ? NaN : Math.round(+f.pause.value), note: f.note.value.trim() }, e = check(s);
    if (e) return fail(e);
    data.sessions = data.sessions.filter(x => x.id !== s.id); data.sessions.push(s);
    sheet.close(); save(); toast(`${fmt(len(s))} enregistrées`);
  },
  quick(f, fail) {
    const s = { id: uid(), date: day(), start: f.start.value, end: f.end.value, pause: f.pause.validity.badInput ? NaN : Math.round(+f.pause.value), note: '' }, e = check(s);
    if (e) return fail(e);
    data.sessions.push(s); save();
    toast(`${fmt(len(s))} enregistrées`, () => { data.sessions = data.sessions.filter(x => x.id !== s.id); save(); });
  },
  away(f, fail) {
    const a = f.from.value, b = f.to.value;
    if (!isDate(a) || !isDate(b)) return fail('Choisis les deux dates.');
    if (b < a) return fail('La fin est avant le début.');
    if (b > add(a, 366)) return fail('Une absence peut durer un an au plus.');
    const days = range(a, b).filter(d => (a === b || !auto(d)) && ([PAID, RECUP].includes(f.why.value) ? base(d) : a === b || data.off[d] || planned(d))); // sur une période, les jours déjà libres restent libres
    if (!days.length) return fail('Aucune heure n’est prévue sur ces dates.');
    for (const d of days) data.off[d] = f.why.value;
    sheet.close(); save(); toast(days.length > 1 ? `${days.length} jours d’absence notés` : 'Absence notée');
  },
  pay(f, fail) {
    const v = f.rate.value.replace(/[\s€]/g, '').replace(',', '.'), rate = v ? +v : 0;
    if (!/^(\d+(\.\d{1,2})?)?$/.test(v) || rate > 1000) return fail('Taux illisible. Écris par exemple 12,50.');
    const c = f.charges.value.replace(/[\s%]/g, '').replace(',', '.');
    if (!/^\d+(\.\d+)?$/.test(c) || +c > 60) { f.charges.focus(); return fail('Cotisations illisibles. Écris par exemple 22, 60 au plus.'); }
    data.pay = { kind: f.kind.value, charges: +c };
    const from = !data.rates.length || f.scope.value === 'all' ? EPOCH : monday(today()); // le premier taux vaut pour tout
    if (from === EPOCH || rate !== rateOn(today())) data.rates = [...data.rates.filter(x => x.from < from), { from, rate }];
    save(); toast(rate ? 'Taux horaire enregistré' : 'Taux horaire retiré');
  },
  holidays(f) { data.holidays = f.region.value; save(); toast('Calendrier enregistré'); },
  bank(f, fail) {
    const m = monday(day()), max = overtime(m), n = parse(f.hours.value, max);
    if (isNaN(n)) return fail(`Écris une durée entre 0 et ${fmt(max)}, par exemple 2h30.`);
    if (n) data.bank[m] = n; else delete data.bank[m];
    sheet.close(); save(); toast(n ? `Compteur de récup : ${amount(counter())}` : 'Heures supplémentaires payées');
  },
  cp(f, fail) {
    const v = f.days.value.replace(/\s|j(ours?)?$/gi, '').replace(',', '.');
    if (v && (!/^\d+(\.\d{1,2})?$/.test(v) || +v > 200)) return fail('Nombre de jours illisible. Écris par exemple 12,5.');
    data.cp = v ? { days: +v, on: today() } : null;
    save(); toast(v ? `Solde de congés payés : ${inDays(+v)}` : 'Solde de congés payés retiré');
  },
  recup(f, fail) {
    const n = parse(f.start.value, 60000);
    if (isNaN(n)) return fail('Durée illisible. Écris par exemple 12h30.');
    data.recupStart = n; save(); toast(`Compteur de récup : ${amount(counter())}`);
  },
  presets(f, fail) {
    const out = { from: f.from.value, to: f.to.value, pause: f.pause.validity.badInput ? NaN : Math.round(+f.pause.value) };
    if (!isTime(out.from) || !isTime(out.to) || out.from === out.to) return fail('Indique un début et une fin par défaut différents.');
    if (!(out.pause >= 0 && out.pause <= 600)) { f.pause.focus(); return fail('La pause doit être un nombre de minutes, 600 au plus.'); }
    for (const k of ['start', 'end']) {
      const all = f[k].value.split(/[,;\s]+/).filter(Boolean).map(v => { const m = v.match(/^(\d{1,2})(?:[h:](\d{2})?)?$/i); return m ? pad(+m[1]) + ':' + (m[2] || '00') : v; }), bad = all.find(t => !isTime(t));
      if (bad) { f[k].focus(); return fail(`Heure illisible : ${bad}. Écris par exemple 6h45, 7h45.`); }
      if (new Set(all).size > 4) { f[k].focus(); return fail('Quatre heures au plus par champ.'); }
      out[k] = [...new Set(all)].sort();
    }
    data.presets = out; save(); toast('Horaires habituels enregistrés');
  },
  plan(f, fail) {
    const days = DAYS.map((_, i) => parse(f['d' + i].value)), bad = days.findIndex(isNaN);
    if (bad >= 0) { f['d' + bad].focus(); return fail(`Durée illisible pour ${DAYS[bad]}. Écris par exemple 7h30.`); }
    const from = f.scope.value === 'all' ? EPOCH : monday(today());
    data.plans = [...data.plans.filter(p => p.from < from), { from, days }];
    save(); toast('Heures prévues enregistrées');
  }
};

/* ---------- Événements ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b) acts[b.dataset.act](b); else if (e.target === sheet) sheet.close();
});
document.addEventListener('submit', e => {
  e.preventDefault();
  const err = e.target.querySelector('.err'); err.textContent = '';
  forms[e.target.id](e.target.elements, t => { err.textContent = t; });
});
document.addEventListener('input', e => {
  if (e.target.type === 'time') press(e.target.form);
  preview(e.target.form);
  if (e.target.form?.id === 'bank') {
    e.target.form.querySelector('.err').textContent = '';
    const m = monday(day()), n = parse(e.target.value, overtime(m));
    $('#gain').textContent = isNaN(n) ? '' : `${amount(gainOf(m, n))} au compteur`;
  }
  if (e.target.form?.id !== 'plan') return;
  const n = DAYS.reduce((t, _, i) => t + parse(e.target.form.elements['d' + i].value), 0);
  $('#sum').textContent = isNaN(n) ? '–' : fmt(n);
});
document.addEventListener('change', async e => {
  if (e.target.id !== 'file' || !e.target.files[0]) return;
  let d = null;
  try { d = JSON.parse(await e.target.files[0].text()); } catch { /* traité juste après */ }
  e.target.value = '';
  const next = d?.app === 'heures' && clean(d);
  if (!next) return toast('Ce fichier n’est pas une sauvegarde de Planitaf');
  const old = data; data = next; save();
  toast(`${data.sessions.length} créneaux restaurés`, () => { data = old; save(); });
});
let shown = today();
function tick() { // nouveau jour : l'écran se met à jour, sauf pendant la saisie des réglages
  if (today() !== shown && page !== 'reglages' && !document.hidden) { shown = today(); render(); }
}
setInterval(tick, 1000);
document.addEventListener('visibilitychange', tick);
addEventListener('storage', e => { if (!e.key || e.key.startsWith('heures.')) { load(); if (page !== 'reglages') render(); } });
addEventListener('hashchange', route);
localStorage.removeItem('heures.timer'); localStorage.removeItem('heures.theme'); // restes de l'ancien pointage et du choix des couleurs
load(); route();
navigator.storage?.persist?.();
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  let stale = false; // nouvelle version prête : on recharge, mais jamais pendant une saisie
  const refresh = () => { if (stale && !sheet.open && !document.activeElement?.matches('input, select') && page !== 'reglages') location.reload(); };
  if (navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener('controllerchange', () => { stale = true; refresh(); });
  document.addEventListener('visibilitychange', refresh);
  addEventListener('hashchange', refresh);
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
}
}
