// Aufgaben-Face: Glasliste einer todo.*-Entität (Einkaufsliste, Lokale Aufgaben, Google Tasks …), Farbe je Liste und Abhaken wie Apple Erinnerungen (Vorlage y-MO 2,33 s: farbige Listen, runde Haken).
// Animationen: Ring füllt sich mit der Listenfarbe, Haken wird gezeichnet, Funken, Text wird durchgestrichen, danach gleitet die Zeile (FLIP) zu „Erledigt"; neue Zeilen federn ein, entfernte klappen zu.
// Tippen hakt ab (Feder, sofort sichtbar, bei Fehler zurück), „+“ öffnet die Eingabe, „Entfernen“ löscht die Erledigten. Die Liste kommt live per todo/item/subscribe
// (HA schickt bei jeder Änderung die ganze Liste, auch wenn Handy oder Assist etwas ändern). Ohne f.todo gilt die erste Liste, bei mehreren wählt man per Chip.
// Funktionsumfang laut supported_features der Entität: 1 anlegen, 2 löschen, 4 ändern.
import { tx } from './i18n.js';
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const CREATE = 1, DELETE = 2, UPDATE = 4;
const lists = new Map();   // Entität → { items: Server-Stand, pend: { uid: Status } (lokal, bis zur nächsten Meldung), tmp: [] (neu angelegt), un: Promise | null, err }
let api;                   // { conn, live, ents, down } aus index.html
let faces = new Set();

// Demo (ohne ?live): zwei Listen im Speicher; die Dienste verändern sie wie HA
const DEMO = { 'todo.einkaufsliste': [tx('Milch'), tx('Brot'), tx('Äpfel'), tx('Waschmittel'), [tx('Nudeln'), 1]], 'todo.aufgaben': [tx('Reifen wechseln'), tx('Steuererklärung'), [tx('Paket abholen'), 1]] };
const demoItems = id => (DEMO[id] || []).map((x, i) => ({ uid: id + i, summary: [].concat(x)[0], status: [].concat(x)[1] ? 'completed' : 'needs_action' }));

export function todoInit(o) { api = o; }

const shop = i => /einkauf|shopping/i.test(i);   // die Einkaufsliste ist die Standardliste
const sorted = () => Object.keys(api.ents()).filter(i => i.startsWith('todo.')).sort((a, b) => shop(b) - shop(a) || (a < b ? -1 : 1));
const pick = el => { const a = sorted(), f = el.dataset.todo; return (f && a.includes(f) ? f : a.includes(el._sel) ? el._sel : a[0]) || ''; };
const feat = id => +api.ents()[id]?.attributes.supported_features || 0;

function items(id) {   // Anzeige = Server-Stand mit lokalen Änderungen; offene zuerst, Reihenfolge der Liste bleibt. Eine eben abgehakte Zeile bleibt kurz in ihrer Gruppe (settle), damit man den Haken sieht, bevor sie wandert
  const L = lists.get(id); if (!L) return [];
  const all = [...L.items.map(x => (x.uid in L.pend ? { ...x, status: L.pend[x.uid] } : x)), ...L.tmp].map(x => ({ ...x, key: L.alias[x.uid] || x.uid, grp: (L.settle.get(x.uid)?.g ?? x.status) === 'completed' }));
  return [...all.filter(x => !x.grp), ...all.filter(x => x.grp)];
}
// Neu angelegte Zeile bekommt vom Server eine echte uid: gleiche Schlüssel behalten, damit sie nicht aus- und wieder einblendet
function adopt(L, prev, next) {
  const had = new Set(prev.map(x => x.uid)), used = new Set();
  for (const t of L.tmp) { const m = next.find(x => !had.has(x.uid) && !used.has(x.uid) && x.summary === t.summary); if (m) { used.add(m.uid); L.alias[m.uid] = t.uid; } }
}
const settle = (L, x, ms) => { clearTimeout(L.settle.get(x.uid)?.t); L.settle.set(x.uid, { g: L.settle.get(x.uid)?.g ?? x.status, t: setTimeout(() => { L.settle.delete(x.uid); paintAll(L); }, ms) }); };
const paintAll = L => { for (const [id, l] of lists) if (l === L) paint(id); };

function subscribe(id) {
  if (lists.has(id)) return;
  const L = { items: [], pend: {}, tmp: [], settle: new Map(), alias: {}, un: null, err: false, got: false }; lists.set(id, L);
  const got = it => { it ||= []; adopt(L, L.items, it); L.items = it; L.pend = {}; L.tmp = []; L.got = true; L.err = false; paint(id); };
  if (!api.live) return got(demoItems(id));
  L.un = api.conn().subscribeMessage(m => got(m.items), { type: 'todo/item/subscribe', entity_id: id });
  L.un.catch(e => { console.warn('Aufgaben', id, e); L.err = true; paint(id); });
}

// Aus index.html bei jedem render(): neue Listen abonnieren, nicht mehr gezeigte beenden, Kopf und Chips auffrischen
export function todoSync(els) {
  faces = new Set(els);
  const want = new Set([...faces].map(pick).filter(Boolean));
  for (const id of want) subscribe(id);
  for (const [id, L] of lists) if (!want.has(id)) { L.un?.then(f => f()).catch(() => 0); lists.delete(id); }
  for (const el of faces) paintFace(el);
}

const svc = (id, service, data) => api.live
  ? api.down() ? Promise.reject(new Error('offline')) : api.conn().sendMessagePromise({ type: 'call_service', domain: 'todo', service, service_data: { entity_id: id, ...data } })
  : demo(id, service, data);
function demo(id, service, data) {
  const L = lists.get(id); let it = L.items.slice();
  if (service === 'update_item') it = it.map(x => x.uid === data.item ? { ...x, status: data.status } : x);
  else if (service === 'add_item') it.push({ uid: id + Date.now(), summary: data.item, status: 'needs_action' });
  else if (service === 'remove_completed_items') it = it.filter(x => x.status !== 'completed');
  adopt(L, L.items, it); L.items = it; setTimeout(() => { L.pend = {}; L.tmp = []; paint(id); }, 250);   // „Antwort“ des Servers verzögert, damit man das Abhaken sofort und dann bestätigt sieht
  return Promise.resolve();
}

function paint(id) { for (const el of faces) if (pick(el) === id) paintFace(el); }
const PAL = ['#0a84ff', '#ff9f0a', '#af52de', '#ff453a', '#32ade6', '#ff375f'];
const lcolor = id => shop(id) ? '#34c759' : PAL[[...id].reduce((n, c) => n + c.charCodeAt(0), 0) % PAL.length];   // Einkaufsliste grün wie „Groceries“ bei Apple, andere Listen reihum
export const EASE = 'cubic-bezier(.22,1.2,.36,1)';
export const calm = el => el.closest('.perf') || matchMedia('(prefers-reduced-motion:reduce)').matches;
// Zeile erscheint: sie steigt mit leichter Drehung auf und federt, der Ring dreht sich aus dem Nichts ein, der Text gleitet von links nach (Endwerte offen, damit erledigte Zeilen bei ihrer Deckkraft bleiben)
export const appear = (e, delay = 0) => {
  e.animate([{ opacity: 0, translate: '0 5cqmin', scale: .92, rotate: '-1.4deg' }, { opacity: 1, translate: '0 0', scale: 1, rotate: '0deg' }], { duration: 640, delay, easing: EASE, fill: 'backwards' });
  e.querySelector('.tck')?.animate([{ scale: 0, rotate: '-120deg' }, { scale: 1, rotate: '0deg' }], { duration: 600, delay: delay + 170, easing: EASE, fill: 'backwards' });
  e.querySelector('span')?.animate([{ opacity: 0, translate: '-4cqmin 0' }, { translate: '0 0' }], { duration: 560, delay: delay + 110, easing: EASE, fill: 'backwards' });
};
const enter = (e, i = 0) => calm(e) || appear(e, Math.min(i, 12) * 45);
function puff(e) {   // sieben Staubwölkchen steigen von der gelöschten Zeile auf
  const b = e.parentNode, y = e.offsetTop + e.offsetHeight / 2, w = e.offsetWidth;
  for (let i = 0; i < 7; i++) {
    const d = document.createElement('b'), z = 3 + Math.random() * 3, x = w * (.15 + Math.random() * .7);
    d.className = 'tpuff'; d.style.cssText = `left:${x}px;top:${y}px;width:${z}cqmin;height:${z}cqmin;margin:${-z / 2}cqmin 0 0 ${-z / 2}cqmin`; b.append(d);
    d.animate([{ opacity: 0, scale: .3, translate: '0 0' }, { opacity: .55, scale: 1, offset: .3 }, { opacity: 0, scale: 1.8, translate: `${(Math.random() - .5) * 8}cqmin ${-4 - Math.random() * 5}cqmin` }], { duration: 700 + Math.random() * 300, delay: 120 + Math.random() * 120, easing: 'ease-out' }).onfinish = () => d.remove();
  }
}
function leave(e, i = 0, sweep = false) {   // Zeile klappt zu (Höhe, Abstand, Deckkraft), dann weg; beim „Entfernen“ wischt sie erst nach rechts weg; Schlüssel sofort frei, damit sie wiederkommen kann
  delete e.dataset.k; e.style.pointerEvents = 'none';
  if (calm(e) || e.classList.contains('tnone')) return void (calm(e) ? e.remove() : e.animate({ opacity: [1, 0] }, { duration: 160 }).onfinish = () => e.remove());
  const c = getComputedStyle(e), gap = parseFloat(getComputedStyle(e.parentNode).rowGap) || 0, h = e.offsetHeight + 'px';
  e.style.overflow = sweep ? '' : 'hidden';
  const k0 = { opacity: 1, height: h, minHeight: h, paddingTop: c.paddingTop, paddingBottom: c.paddingBottom, marginBottom: '0px', scale: 1 };
  const k1 = { opacity: 0, height: '0px', minHeight: '0px', paddingTop: '0px', paddingBottom: '0px', marginBottom: -gap + 'px', scale: .96 };
  const wipe = sweep ? { translate: '35cqmin 0', rotate: '4deg' } : { translate: '-16cqmin 0', rotate: '-3deg' };   // gelöscht: Zeile kippt nach links weg und zerstäubt, „Entfernen“: wischt nach rechts
  if (!sweep && !e.matches('.tsep,h4,.cfoot')) puff(e);
  e.animate([k0, { ...k0, ...wipe, opacity: 0, scale: .92, offset: sweep ? .55 : .5 }, { ...k1, ...wipe }], { duration: sweep ? 800 : 640, delay: Math.min(i, 8) * (sweep ? 70 : 40), easing: 'ease-in-out', fill: 'forwards' }).onfinish = () => e.remove();
}
// Abgleich nach Schlüssel: vorhandene Elemente bleiben (Animationen laufen weiter), neue federn ein, fehlende klappen zu, verschobene gleiten (FLIP)
export function sync(body, specs) {
  const old = new Map([...body.children].filter(e => e.dataset.k).map(e => [e.dataset.k, e])), first = new Map([...old].map(([k, e]) => [k, e.getBoundingClientRect().top]));
  const fresh = !old.size, keep = new Set(), made = [];
  let prev = null;
  specs.forEach((sp, i) => {
    let e = old.get(sp.key);
    if (!e) { e = sp.make(); e.dataset.k = sp.key; made.push([e, i]); }
    sp.upd(e); keep.add(sp.key);
    if ((prev ? prev.nextElementSibling : body.firstElementChild) !== e) body.insertBefore(e, prev ? prev.nextSibling : body.firstChild);
    prev = e;
  });
  let n = 0; for (const [k, e] of old) if (!keep.has(k)) leave(e, n++, body._sw);
  if (n) body._sw = 0;
  for (const [e, i] of made) enter(e, fresh ? i : 0);
  if (!calm(body)) for (const [k, e] of old) if (keep.has(k)) { const dy = first.get(k) - e.getBoundingClientRect().top; if (Math.abs(dy) > 1) e.animate([{ translate: `0 ${dy}px` }, { translate: '0 0' }], { duration: 560, easing: EASE }); }
}
const rowMake = () => { const b = document.createElement('button'); b.className = 'trow'; b.innerHTML = '<b class="tsh"></b><i class="tck"><svg viewBox="0 0 24 24"><path pathLength="1" d="M6.8 12.6l3.4 3.4 7-7.6"/></svg></i><span><em></em></span>'; return b; };
function burst(row) {   // Abhaken: Ring federt, Haken poppt, Welle läuft vom Ring aus, zehn Funken (Listenfarbe und weiß) fliegen heraus, Glanz streift über die Zeile, Rand leuchtet kurz
  const tck = row.querySelector('.tck'); if (calm(tck)) return;
  tck.animate([{ scale: 1 }, { scale: 1.3, offset: .3 }, { scale: .92, offset: .6 }, { scale: 1 }], { duration: 560, easing: EASE });
  tck.querySelector('svg').animate([{ scale: .3 }, { scale: 1.3, offset: .6 }, { scale: 1 }], { duration: 480, delay: 140, easing: EASE, fill: 'backwards' });
  const w = document.createElement('b'); w.className = 'tdot tpulse'; tck.append(w);
  w.animate([{ scale: 1, opacity: .75 }, { scale: 2.6, opacity: 0 }], { duration: 640, easing: 'ease-out' }).onfinish = () => w.remove();
  for (let i = 0; i < 10; i++) {
    const a = (i + Math.random() * .6) * Math.PI / 5, r = 4.2 + Math.random() * 2.6, z = .8 + Math.random() * .9, d = document.createElement('b'); d.className = 'tdot'; tck.append(d);
    d.style.cssText = `width:${z}cqmin;height:${z}cqmin;margin:${-z / 2}cqmin 0 0 ${-z / 2}cqmin` + (i % 2 ? ';background:#fff' : '');
    d.animate([{ translate: '0 0', scale: 1, opacity: 1 }, { translate: `${Math.cos(a) * r}cqmin ${Math.sin(a) * r}cqmin`, scale: 0, opacity: 0 }], { duration: 520 + Math.random() * 240, delay: 90 + i * 12, easing: 'cubic-bezier(.1,.8,.3,1)', fill: 'backwards' }).onfinish = () => d.remove();
  }
  row.querySelector('.tsh').animate({ backgroundPosition: ['100% 0', '0% 0'] }, { duration: 780, delay: 120, easing: 'ease-in-out' });
  row.animate([{ boxShadow: 'inset 0 0 0 .25cqmin #ffffff47' }, { boxShadow: 'inset 0 0 0 .4cqmin color-mix(in srgb,var(--lc) 85%,transparent)', offset: .3 }, { boxShadow: 'inset 0 0 0 .25cqmin #ffffff47' }], { duration: 900, easing: 'ease-out' });
}
const popChips = tc => tc.querySelectorAll('.tchip').forEach((c, i) => c.animate([{ opacity: 0, scale: .5, translate: '0 2cqmin' }, { opacity: 1, scale: 1, translate: '0 0' }], { duration: 520, delay: 60 + i * 55, easing: EASE, fill: 'backwards' }));
function placePill(el, tc, id) {   // eine farbige Kapsel gleitet federnd zum aktiven Chip (bleibt außerhalb der neu gebauten Chips)
  const on = [...tc.querySelectorAll('.tchip')].find(c => c.dataset.list === id), pill = tc.querySelector('.tpill');
  tc.querySelectorAll('.tchip').forEach(c => c.classList.toggle('on', c === on));
  if (!on || !on.offsetWidth) return;
  const jump = !el._pw;   // erste Platzierung ohne Gleiten
  pill.style.transition = jump ? 'none' : ''; pill.style.width = on.offsetWidth + 'px'; pill.style.translate = on.offsetLeft + 'px 0'; pill.style.setProperty('--lc', lcolor(id)); el._pw = 1;
  if (jump) { pill.offsetWidth; pill.style.transition = ''; }
  const x = on.offsetLeft - (tc.clientWidth - on.offsetWidth) / 2; if (tc.scrollWidth > tc.clientWidth) tc.scrollTo({ left: Math.max(0, x), behavior: calm(el) || jump ? 'auto' : 'smooth' });   // aktiver Chip rückt in die Mitte
  if (!jump && !calm(el)) on.animate([{ scale: 1 }, { scale: 1.12, offset: .4 }, { scale: 1 }], { duration: 480, easing: EASE });
}
const CONF = [...PAL, '#34c759', '#ffd60a', '#fff'];
export function confetti(el) {   // Letzter Eintrag abgehakt: Konfetti fällt aus dem Kopf über die Liste
  const box = document.createElement('div'); box.className = 'tconf'; el.append(box);
  for (let i = 0; i < 30; i++) {
    const p = document.createElement('i'), x = (Math.random() - .5) * 80, w = 1.1 + Math.random() * 1.3;
    p.style.cssText = `left:50%;top:20cqmin;width:${w}cqmin;height:${w * 1.7}cqmin;background:${CONF[i % CONF.length]}`; box.append(p);
    p.animate([{ translate: '0 0', rotate: '0deg', opacity: 1 }, { translate: `${x}cqmin ${-4 - Math.random() * 12}cqmin`, rotate: `${Math.random() * 300}deg`, opacity: 1, offset: .25 }, { translate: `${x * 1.25}cqmin ${55 + Math.random() * 30}cqmin`, rotate: `${300 + Math.random() * 500}deg`, opacity: 0 }],
      { duration: 1500 + Math.random() * 900, delay: Math.random() * 160, easing: 'cubic-bezier(.2,.6,.4,1)' }).onfinish = () => p.remove();
  }
  setTimeout(() => box.remove(), 2800);
}
function paintFace(el) {
  const id = pick(el), L = lists.get(id), a = api.ents()[id]?.attributes, sf = feat(id), all = sorted(), body = el.querySelector('.tbody');
  if (el._id !== id) { body.replaceChildren(); el._id = id; }   // andere Liste: nicht abgleichen, sondern neu aufbauen
  el.style.setProperty('--lc', lcolor(id));
  el.classList.toggle('multi', all.length > 1 && !el.dataset.todo);
  el.querySelector('.tplus').hidden = !(sf & CREATE) || !id;
  if (!(sf & CREATE)) el.classList.remove('adding');
  const tn = el.querySelector('.tn'), name = id ? a?.friendly_name || id : tx('Aufgaben');
  if (tn.textContent !== name) { const was = tn.textContent; tn.textContent = name; if (was && !calm(el)) tn.animate([{ translate: '0 40%', opacity: 0, letterSpacing: '.06em' }, { translate: '0 0', opacity: 1, letterSpacing: '-.03em' }], { duration: 560, easing: EASE }); }   // Listenname rollt von unten ein und zieht sich zusammen
  const list = items(id), open = list.filter(x => x.status !== 'completed').length, ts = el.querySelector('.ts');
  const sub = !id || !L?.got ? '' : open ? tx('{n} offen', { n: open }) : list.length ? tx('Alles erledigt') : tx('Leer');
  if (ts.textContent !== sub) { const was = ts.textContent; ts.textContent = sub; if (was && sub && !calm(el)) ts.animate([{ translate: '0 45%', opacity: 0 }, { translate: '0 0', opacity: 1 }], { duration: 420, easing: EASE }); }   // Zähler rollt von unten ein
  const pr = list.length ? (list.length - open) / list.length * 100 + '%' : '0';
  if (el._p !== pr) { if (el._p !== undefined && el._id === el._pid && !calm(el)) el.querySelector('.tprog').animate([{ scale: '1 1' }, { scale: '1 2.4', offset: .3 }, { scale: '1 1' }], { duration: 620, easing: EASE }); el._p = pr; el._pid = el._id; }   // Balken wippt, wenn sich der Stand ändert (nicht beim Listenwechsel)
  el.querySelector('.tprog i').style.width = pr;
  const chips = all.length > 1 && !el.dataset.todo ? all.map(i => `<button class="tchip" data-list="${esc(i)}" style="--lc:${lcolor(i)}">${esc(api.ents()[i].attributes.friendly_name || i)}</button>`).join('') : '';
  const tc = el.querySelector('.tchips');
  if (el._ch !== chips) { const fresh = !el._ch; el._ch = chips; tc.querySelectorAll('.tchip').forEach(c => c.remove()); tc.insertAdjacentHTML('beforeend', chips); if (chips && !fresh && !calm(el)) popChips(tc); }
  placePill(el, tc, id);
  if (el._oid === id && el._open > 0 && !open && list.length && L?.got && !calm(el)) setTimeout(() => confetti(el), 550);   // nach dem Haken
  el._oid = id; el._open = open;
  el.classList.toggle('alldone', !!list.length && !open && !!L?.got);   // Untertitel wird zur Listenfarbe, wenn alles erledigt ist
  const msg = !id ? `${tx('Keine Liste in Home Assistant')}<small>${tx('Füge die Integration „Einkaufsliste“ oder „Lokale Aufgaben“ hinzu')}</small>`
    : L?.err ? `${tx('Liste nicht lesbar')}<small>${tx('Home Assistant hat das Abonnement abgelehnt')}</small>`
    : !L?.got ? '<i class="tsk"></i><i class="tsk"></i><i class="tsk"></i>'
    : !list.length ? `<svg class="tbig" viewBox="0 0 48 48"><circle cx="24" cy="24" r="21" pathLength="1"/><path pathLength="1" d="M14.5 25l6.5 6.5 12.5-14"/></svg>${tx('Nichts auf der Liste')}<small>${tx('Mit + etwas hinzufügen')}</small>` : '';
  const specs = msg ? [{ key: 'msg', make: () => Object.assign(document.createElement('p'), { className: 'tnone' }), upd: e => { if (e._h !== msg) { e._h = msg; e.innerHTML = msg; } } }]
    : list.flatMap((x, i) => {
      const sep = x.grp && (i === 0 || !list[i - 1].grp) ? [{ key: 'sep', make: () => Object.assign(document.createElement('div'), { className: 'tsep' }), upd: e => { const h = `<span>${tx('Erledigt')}</span>${sf & DELETE ? `<button data-clear>${tx('Entfernen')}</button>` : ''}`; if (e._h !== h) { e._h = h; e.innerHTML = h; } } }] : [];
      return [...sep, { key: 'r:' + x.key, make: rowMake, upd: e => { e.dataset.u = x.uid; e.classList.toggle('done', x.status === 'completed'); e.disabled = !(sf & UPDATE); const t = e.lastChild.firstChild; if (t.textContent !== x.summary) t.textContent = x.summary; } }];
    });
  sync(body, specs);
}

export function todoFace(el, f) {
  if (f.todo) el.dataset.todo = f.todo;
  el.innerHTML = `<header><b class="tn">${tx('Aufgaben')}</b><small class="ts"></small></header><button class="tplus" aria-label="${tx('Hinzufügen')}" hidden><svg class="i" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>
<div class="tprog"><i></i></div><div class="tchips"><i class="tpill"></i></div><div class="tbody"></div>
<form class="tadd"><input maxlength="255" placeholder="${tx('Neuer Eintrag')}" autocomplete="off" enterkeyhint="done"><button aria-label="${tx('Hinzufügen')}"><svg class="i" viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg></button></form>`;
  const inp = el.querySelector('input');
  new MutationObserver(m => {   // Ansicht kommt ins Bild (.act): Kopf und Zeilen federn nacheinander ein
    if (!m.some(r => r.oldValue?.split(' ').includes('act') === false && el.classList.contains('act')) || calm(el)) return;
    el.querySelectorAll('header,.trow,.tsep').forEach((e, i) => appear(e, Math.min(i, 12) * 45));
    el.querySelector('.tn').animate([{ letterSpacing: '.08em' }, { letterSpacing: '-.03em' }], { duration: 900, easing: EASE });
    popChips(el.querySelector('.tchips'));
    el.querySelector('.tplus').animate([{ scale: 0, rotate: '-180deg' }, { scale: 1, rotate: '0deg' }], { duration: 700, delay: 150, easing: EASE, fill: 'backwards' });
    el.querySelector('.tprog i').animate([{ scale: '0 1' }, { scale: '1 1' }], { duration: 800, delay: 100, easing: 'ease-out', fill: 'backwards' });
  }).observe(el, { attributes: true, attributeFilter: ['class'], attributeOldValue: true });
  el.addEventListener('click', e => {
    const id = pick(el), L = lists.get(id), t = e.target;
    if (t.closest('.tplus')) {
      const on = el.classList.toggle('adding'), f = el.querySelector('.tadd');
      if (on) inp.focus(); else { inp.blur(); if (!calm(el)) { f.style.display = 'flex'; f.animate([{ opacity: 1, translate: '0 0', scale: 1 }, { opacity: 0, translate: '0 6cqmin', scale: .92 }], { duration: 300, easing: 'ease-in' }).onfinish = () => f.style.removeProperty('display'); } }
      if (!calm(el)) t.closest('.tplus').animate([{ scale: 1 }, { scale: .8, offset: .3 }, { scale: 1.12, offset: .65 }, { scale: 1 }], { duration: 480, easing: EASE });
      return;
    }
    const chip = t.closest('.tchip'); if (chip) { el._sel = chip.dataset.list; subscribe(el._sel); todoSync(faces); return; }
    if (!L) return;
    if (t.closest('[data-clear]')) {
      const body = el.querySelector('.tbody'); if (!calm(el)) { t.closest('[data-clear]').animate([{ scale: 1 }, { scale: .85, offset: .3 }, { scale: 1.08, offset: .65 }, { scale: 1 }], { duration: 480, easing: EASE }); body._sw = 1; clearTimeout(body._swt); body._swt = setTimeout(() => body._sw = 0, 4000); }   // erledigte Zeilen wischen nacheinander weg
      return void svc(id, 'remove_completed_items').catch(e => { body._sw = 0; fail(el, e); });
    }
    const row = t.closest('.trow'); if (!row || row.disabled) return;
    const x = items(id).find(y => y.uid === row.dataset.u); if (!x) return;
    const status = x.status === 'completed' ? 'needs_action' : 'completed';
    L.pend[x.uid] = status; settle(L, x, status === 'completed' ? 950 : 380); paint(id);   // Zeile bleibt kurz stehen: Haken und Durchstreichen sind zu sehen, dann gleitet sie
    if (status === 'completed') burst(row);
    else if (!calm(row)) row.querySelector('.tck').animate([{ scale: 1 }, { scale: .8, offset: .35 }, { scale: 1.1, offset: .7 }, { scale: 1 }], { duration: 420, easing: EASE });   // wieder öffnen: Ring wackelt kurz
    svc(id, 'update_item', { item: x.uid, status }).catch(e => { delete L.pend[x.uid]; clearTimeout(L.settle.get(x.uid)?.t); L.settle.delete(x.uid); paint(id); fail(el, e); });   // Erfolg: die nächste Meldung von HA ersetzt den lokalen Stand
  });
  inp.addEventListener('input', () => el.querySelector('.tadd').classList.toggle('ready', !!inp.value.trim()));   // Senden-Knopf erwacht, sobald etwas getippt ist
  el.querySelector('.tadd').addEventListener('submit', e => {
    e.preventDefault();
    const id = pick(el), L = lists.get(id), text = inp.value.trim(); if (!L || !text) return;
    inp.value = ''; el.querySelector('.tadd').classList.remove('ready');
    if (!calm(el)) { const b = el.querySelector('.tadd button'); b.animate([{ scale: 1 }, { scale: .85, offset: .25 }, { scale: 1 }], { duration: 420, easing: EASE }); b.firstChild.animate([{ translate: '0 0', opacity: 1 }, { translate: '0 -160%', opacity: 0, offset: .45 }, { translate: '0 160%', opacity: 0, offset: .46 }, { translate: '0 0', opacity: 1 }], { duration: 560, easing: 'ease-in-out' }); }
    const tmp = { uid: 'neu' + Date.now(), summary: text, status: 'needs_action' }; L.tmp.push(tmp); paint(id);
    const body = el.querySelector('.tbody'), r = body.querySelector(`[data-k="r:${tmp.uid}"]`);   // neue Zeile ins Bild scrollen (nur der Listenbehälter, nicht die Ansichten)
    if (r) { const need = r.offsetTop + r.offsetHeight - body.clientHeight + 12 + parseFloat(getComputedStyle(body).paddingBottom); if (need > body.scrollTop) body.scrollTo({ top: need, behavior: calm(el) ? 'auto' : 'smooth' }); }
    svc(id, 'add_item', { item: text }).catch(e => { L.tmp = L.tmp.filter(x => x !== tmp); paint(id); inp.value = text; el.querySelector('.tadd').classList.add('ready'); fail(el, e); });
  });
}
const fail = (el, e) => { console.warn('Aufgaben', e); el.animate([{ translate: '0' }, { translate: '-1.2cqmin' }, { translate: '1.2cqmin' }, { translate: '0' }], { duration: 280 }); };

if (typeof document !== 'undefined') document.head.insertAdjacentHTML('beforeend', `<style>
.f-todo{padding:0;overflow:hidden}
.f-todo header{position:absolute;left:7cqmin;right:22cqmin;top:8cqmin}
.f-todo header b{display:block;font-size:7cqmin;font-weight:600;letter-spacing:-.03em;line-height:1.1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.f-todo header small{display:block;font-size:3.6cqmin;opacity:.7;margin-top:.8cqmin;min-height:4cqmin}
.tplus{position:absolute;right:6cqmin;top:8.5cqmin;width:10cqmin;height:10cqmin;border-radius:50%;display:grid;place-items:center;color:inherit;background:var(--glass,linear-gradient(165deg,#ffffff3d,#ffffff29 50%,#ffffff1f));box-shadow:inset 0 0 0 .25cqmin #ffffff47;transition:scale .25s,rotate var(--sd) var(--spring),background .3s}
.f-todo.adding .tplus{background:var(--lc,#34c759)}
.tplus:active{scale:.9;transition:scale .12s ease-out}
.f-todo.adding .tplus{rotate:45deg}
.tplus svg{width:5cqmin;height:5cqmin;stroke-width:2.2}
.tchips{position:absolute;left:5cqmin;right:5cqmin;top:24.4cqmin;display:none;gap:2cqmin;overflow-x:auto;scrollbar-width:none;touch-action:pan-x}
.tchips::-webkit-scrollbar{display:none}
.f-todo.multi .tchips{display:flex}
.tchip{position:relative;flex:none;height:7.4cqmin;padding:0 3.4cqmin;border-radius:9cqmin;font-size:3.5cqmin;font-weight:600;color:inherit;background:#ffffff26;white-space:nowrap;transition:background .4s,color .3s,scale .2s}
.tchip:active{scale:.92}
.tchip.on{background:transparent;color:#fff}
.tpill{position:absolute;left:0;top:0;height:7.4cqmin;width:0;border-radius:9cqmin;background:var(--lc,#fff);pointer-events:none;transition:translate .55s var(--spring,cubic-bezier(.22,1.2,.36,1)),width .55s var(--spring,cubic-bezier(.22,1.2,.36,1)),background .4s}
.tchip{z-index:1}
.f-todo header small{transition:color .5s,opacity .5s}
.f-todo.alldone header small{color:var(--lc);opacity:1;font-weight:600}
.tprog{position:absolute;left:7cqmin;right:7cqmin;top:22.2cqmin;height:.9cqmin;border-radius:1cqmin;background:#ffffff26;overflow:hidden}
.tprog i{display:block;height:100%;width:0;border-radius:inherit;background:var(--lc,#fff);transition:width .7s var(--spring)}
.tbody{position:absolute;left:5cqmin;right:5cqmin;top:25cqmin;bottom:4cqmin;padding-bottom:4cqmin;mask-image:linear-gradient(#000 calc(100% - 4cqmin),#0000);display:flex;flex-direction:column;gap:2cqmin;overflow-y:auto;overflow-x:hidden;scrollbar-width:none;touch-action:pan-y}
.tbody::-webkit-scrollbar{display:none}
.f-todo.multi .tbody{top:33cqmin}
.f-todo.adding .tbody{bottom:19cqmin}
.tbody{transition:bottom .5s var(--spring,cubic-bezier(.22,1.2,.36,1))}
.trow{position:relative;flex:none;display:flex;align-items:center;gap:3.4cqmin;min-height:12.5cqmin;padding:2cqmin 4cqmin;border-radius:4.3cqmin;corner-shape:squircle;text-align:left;color:inherit;font-size:4.2cqmin;font-weight:500;
  background:var(--glass,linear-gradient(165deg,#ffffff3d,#ffffff29 50%,#ffffff1f));box-shadow:inset 0 0 0 .25cqmin #ffffff47;transition:scale .25s}
.trow:active{scale:.97;transition:scale .12s ease-out}
.trow span{flex:1;min-width:0;line-height:1.3;overflow-wrap:anywhere;transition:opacity .45s .1s}
.trow em{font-style:normal;background:linear-gradient(currentColor,currentColor) 0 62%/0 .3cqmin no-repeat;-webkit-box-decoration-break:clone;box-decoration-break:clone;transition:background-size .4s ease .12s}
.tck{flex:none;position:relative;width:6.4cqmin;height:6.4cqmin;border-radius:50%;box-shadow:inset 0 0 0 .5cqmin var(--tring,#ffffffb3);transition:box-shadow .3s,scale .2s}
.trow:active .tck{scale:.86}
.tsh{position:absolute;inset:0;border-radius:inherit;pointer-events:none;background:linear-gradient(105deg,transparent 38%,#ffffff6b 50%,transparent 62%) 100% 0/250% 100% no-repeat}
.tdot.tpulse{inset:0;width:100%;height:100%;margin:0;background:none;box-shadow:inset 0 0 0 .4cqmin var(--tfill,var(--lc,#34c759))}
.tck::before{content:"";position:absolute;inset:0;border-radius:50%;background:var(--tfill,var(--lc,#34c759));scale:0;transition:scale .45s var(--spring)}
.tck svg{position:absolute;inset:0;width:100%;height:100%;fill:none;stroke:var(--tchk,#fff);stroke-width:2.7;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:1;stroke-dashoffset:1;transition:stroke-dashoffset .3s ease-out}
.tdot{position:absolute;left:50%;top:50%;width:1.2cqmin;height:1.2cqmin;margin:-.6cqmin 0 0 -.6cqmin;border-radius:50%;background:var(--tfill,var(--lc,#34c759));pointer-events:none}
.trow.done span{opacity:.5}.trow.done em{background-size:100% .3cqmin}
.trow.done .tck{box-shadow:inset 0 0 0 .5cqmin var(--tfill,var(--lc,#34c759))}.trow.done .tck::before{scale:1}.trow.done .tck svg{stroke-dashoffset:0;transition-delay:.14s}
.tsep{flex:none;display:flex;align-items:center;justify-content:space-between;padding:2cqmin 2cqmin 0 3cqmin;font-size:3.4cqmin;font-weight:600;opacity:.75;text-transform:uppercase;letter-spacing:.06em}
.tsep button{color:inherit;font-size:3.4cqmin;font-weight:600;letter-spacing:0;text-transform:none;padding:1.4cqmin 3cqmin;border-radius:9cqmin;background:#ffffff26}
.tbig{display:block;margin:0 auto 3cqmin;width:16cqmin;height:16cqmin;fill:none;stroke:var(--lc,#fff);stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round;opacity:.85}
.tbig :is(circle,path){stroke-dasharray:1;stroke-dashoffset:1;animation:tdraw 1s ease-out .1s forwards}.tbig path{animation-delay:.55s}
@keyframes tdraw{to{stroke-dashoffset:0}}
.perf .tbig :is(circle,path){stroke-dashoffset:0}
.tnone:has(.tsk){top:25cqmin;left:5cqmin;right:5cqmin;opacity:1}.f-todo.multi .tnone:has(.tsk){top:33cqmin}
.tpuff{position:absolute;border-radius:50%;background:radial-gradient(#ffffffb3,#ffffff00 70%);pointer-events:none}
.tsk{display:block;height:12.5cqmin;margin-bottom:2cqmin;border-radius:4.3cqmin;corner-shape:squircle;background:linear-gradient(100deg,#ffffff1f 30%,#ffffff45 50%,#ffffff1f 70%) 100% 0/250% 100% no-repeat;animation:tshim 1.4s ease-in-out infinite}
.tsk:nth-child(2){animation-delay:.15s;opacity:.75}.tsk:nth-child(3){animation-delay:.3s;opacity:.5}
@keyframes tshim{to{background-position:0 0}}
.perf .tsk{animation:none}
.tbig{animation:tbigpop .9s var(--spring,cubic-bezier(.22,1.2,.36,1)) backwards}
@keyframes tbigpop{from{scale:.3;rotate:-25deg;opacity:0}}
.tnone small{animation:trise .6s .7s ease-out backwards}
@keyframes trise{from{opacity:0;translate:0 2cqmin}}
.perf .tbig,.perf .tnone small{animation:none}
@media (prefers-reduced-motion:reduce){.tbig,.tnone small,.tsk{animation:none}}
.tconf{position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:5}
.tconf i{position:absolute;border-radius:.4cqmin}
.tsep button{transition:scale .2s}.tsep button:active{scale:.9}
.tnone{position:absolute;left:0;right:0;top:28cqmin;text-align:center;opacity:.6;font-size:4cqmin}
.tnone small{display:block;margin:1.6cqmin 8cqmin 0;font-size:3.2cqmin;line-height:1.35}
.tadd{position:absolute;left:5cqmin;right:5cqmin;bottom:4cqmin;display:none;gap:2cqmin}
.f-todo.adding .tadd{display:flex;animation:tadin .62s var(--spring,cubic-bezier(.22,1.2,.36,1)) backwards}
.f-todo.adding .tadd button{animation:tbpop .6s var(--spring,cubic-bezier(.22,1.2,.36,1)) .16s backwards}
@keyframes tadin{from{opacity:0;translate:0 8cqmin;scale:.9}}
@keyframes tbpop{from{scale:0;rotate:-90deg}}
.perf .tadd,.perf .tadd button{animation:none!important}
@media (prefers-reduced-motion:reduce){.tadd,.tadd button{animation:none!important}}
.tadd input{transition:box-shadow .3s;flex:1;min-width:0;height:11cqmin;padding:0 4.5cqmin;border:0;border-radius:9cqmin;background:#ffffffd9;color:#1c1c1e;font:inherit;font-size:max(16px,4cqmin)}
.tadd input:focus{outline:0;box-shadow:0 0 0 .8cqmin color-mix(in srgb,var(--lc,#007aff) 55%,transparent)}
.tadd button{flex:none;width:11cqmin;height:11cqmin;border-radius:50%;display:grid;place-items:center;background:var(--lc,#007aff);color:#fff;opacity:.5;transition:scale .25s,opacity .3s}
.tadd.ready button{opacity:1}
.tadd button:active{scale:.9;transition:scale .12s ease-out}
.tadd svg{width:5.4cqmin;height:5.4cqmin;stroke-width:2.4}
</style>`);
