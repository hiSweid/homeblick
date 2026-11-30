import { tx } from './i18n.js';
// conf.faces = angezeigte Faces in der Reihenfolge des Displays (frei, in der Live-Bearbeitung der Einstellungsseite änderbar), conf.off = ausgeblendete mit ihrer Konfiguration (bleibt erhalten).
// Jedes Face hat eine eindeutige id (Typ, bei weiteren desselben Typs mit Zähler: grid, grid2, …).
// Fehlende, doppelte oder unbrauchbare ids (Import, Handarbeit; sie dienen als Adresse: #id, Befehl face) bekommen eine freie; taken = schon vergebene
const ids = (list, taken = new Set()) => { for (const f of list) { if (!/^[\w-]{1,40}$/.test(typeof f.id === 'string' ? f.id : '') || taken.has(f.id)) { let n = 1; while (taken.has(n > 1 ? f.type + n : f.type)) n++; f.id = n > 1 ? f.type + n : f.type; } taken.add(f.id); } };
// Neue eindeutige id für ein Face dieses Typs (über angezeigte und ausgeblendete)
export function faceId(conf, type) {
  const used = new Set([...conf.faces, ...(conf.off || [])].map(f => f.id));
  let n = 1; while (used.has(n > 1 ? type + n : type)) n++;
  return n > 1 ? type + n : type;
}

// Uhr (Watchface), Kalender und Datum gibt es je Display nur einmal; bei der Uhr wählt man Design (Typ + Stil) und Farbe am Face.
// Uhr: bigclock = digital, analog = analog, info = Info; Kalender und Datum sind je ein eigenes Face.
export const GROUP = { bigclock: 'clock', analog: 'clock', info: 'clock', calendar: 'calendar', date: 'date' };
export const siblings = t => Object.keys(GROUP).filter(k => GROUP[k] === GROUP[t] && k !== t);
const dedupe = (list, seen) => { for (let i = 0; i < list.length; i++) { const g = GROUP[list[i].type]; if (!g) continue; if (seen.has(g)) list.splice(i--, 1); else seen.add(g); } };

// Struktur prüfen: eine kaputte gespeicherte Konfig würde sonst bei jedem Start renderAll sprengen
export const FACE_TYPES = ['grid', 'music', 'bigclock', 'analog', 'calendar', 'date', 'weather', 'energy', 'cams', 'people', 'todo', 'check', 'photos', 'info'];   // = Schlüssel von FACE (index.html)
// Kachelfelder mit falschem Typ verwerfen (kindOf/iconOf rufen String-Methoden); night rekursiv
const obj = x => x && typeof x === 'object' && !Array.isArray(x);
const cleanTile = t => { for (const k of ['e', 'title', 'sub', 'icon', 'kind', 'cs', 'k', 'dom']) if (typeof t[k] !== 'string') delete t[k];
  for (const k of ['e', 'dom']) if (t[k]?.split('.')[0] in Object.prototype) delete t[k];   // Domain „__proto__“/„constructor“ träfe Tabellen wie ON[d] und ICON[dom] als geerbtes Objekt
  for (const k of ['w', 'h']) if (!(Number.isInteger(t[k]) && t[k] >= 1 && t[k] <= 4)) delete t[k];
  for (const k of ['tap', 'hold']) if (!obj(t[k])) delete t[k]; else if (t[k].data !== undefined && !obj(t[k].data)) delete t[k].data;   // data wird in den Service-Call gespreizt
  if (Array.isArray(t.ents)) t.ents = t.ents.filter(x => typeof x === 'string' && !(x.split('.')[0] in Object.prototype)).slice(0, 100); else delete t.ents; if (obj(t.night)) cleanTile(t.night); else delete t.night; return t; };
// Kacheln haben „Smart Home“ und „Energie“; Energie ohne gespeicherte Kacheln startet mit den bisherigen acht (ENERGY_TILES), ein leeres Feld bleibt leer
export const hasTiles = f => f.type === 'grid' || f.type === 'energy';
export const ENERGY_TILES = [{ kind: 'en', k: 'pv', w: 2 }, { kind: 'en', k: 'aut' }, { kind: 'en', k: 'use' }, { kind: 'en', k: 'bat' }, { kind: 'en', k: 'car' }, { kind: 'en', k: 'day' }, { kind: 'en', k: 'tmr' }, { kind: 'clock' }];
export const EN_NAMES = { pv: tx('Solar jetzt'), aut: tx('Autarkie'), use: tx('Verbrauch'), bat: tx('Akku'), car: tx('Auto'), day: tx('Heute'), tmr: tx('Morgen') };   // kind 'en': k = Schlüssel; title überschreibt den Namen
export const enSizes = k => k === 'pv' ? ['2x1', '2x2'] : k === 'aut' ? ['1x1', '2x2'] : ['1x1', '2x1', '2x2'];   // Ring (autark) und Solarkurve sind nur für diese Maße gezeichnet
const goodTile = t => t && typeof t === 'object' && (t.kind !== 'en' || t.k in EN_NAMES);
const cleanFaces = l => (Array.isArray(l) ? l : []).filter(f => f && FACE_TYPES.includes(f.type)).map(f => { if (hasTiles(f)) f.tiles = Array.isArray(f.tiles) ? f.tiles.filter(t => goodTile(t) && (t.kind !== 'en' || f.type === 'energy')).map(cleanTile) : f.type === 'energy' ? structuredClone(ENERGY_TILES) : []; return f; });
export function cleanConf(conf) { conf.faces = cleanFaces(conf.faces); if (conf.off) conf.off = cleanFaces(conf.off); return conf; }

// Alte Konfiguration (ohne id/off) übernehmen, fehlende Standard-Faces als ausgeschaltet ergänzen, Uhr/Kalender nur einmal; true = geändert
export function normFaces(conf, defs = []) {
  const before = JSON.stringify([conf.faces, conf.off]);
  cleanConf(conf);
  ids(conf.faces);
  conf.off = (conf.off || []).filter(f => !conf.faces.some(a => a.id === f.id)); ids(conf.off, new Set(conf.faces.map(f => f.id)));
  const seen = new Set(); dedupe(conf.faces, seen); dedupe(conf.off, seen);
  const d = cleanFaces(structuredClone(defs)); ids(d);
  for (const f of d) if (![...conf.faces, ...conf.off].some(x => x.id === f.id) && !seen.has(GROUP[f.type])) { conf.off.push(f); if (GROUP[f.type]) seen.add(GROUP[f.type]); }
  return JSON.stringify([conf.faces, conf.off]) !== before;
}

// Raster packen (Standard 3 Spalten, Display passt Spalten/Zeilen an): jede Kachel an die erste freie Stelle von oben links (wie iOS-Widgets); null = passt nicht mehr
export const rows = (f, R = 3) => f.greet ? R - 1 : R;
export function pack(tiles, n, cols = 3) {
  const used = new Set();
  return tiles.map(t => {
    const w = t.w || 1, h = t.h || 1;
    for (let r = 0; r + h <= n; r++) for (let c = 0; c + w <= cols; c++) {
      const cells = [];
      for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) cells.push(y * cols + x);
      if (cells.every(k => !used.has(k))) { cells.forEach(k => used.add(k)); return [r, c]; }
    }
    return null;
  });
}

// Kachel j so einsortieren, dass sie auf Rasterzelle (r, c) landet; sonst die nächstliegende mögliche Stelle
export function moveTo(tiles, j, [r, c], n, cols = 3) {
  const t = tiles[j], rest = tiles.filter((_, k) => k !== j);
  let best = j, bd = Infinity;
  for (let k = 0; k <= rest.length; k++) {
    const p = pack([...rest.slice(0, k), t, ...rest.slice(k)], n, cols)[k];
    if (!p) continue;
    const d = (p[0] - r) ** 2 + (p[1] - c) ** 2;
    if (d < bd || (d === bd && Math.abs(k - j) < Math.abs(best - j))) { bd = d; best = k; }
  }
  return [...rest.slice(0, best), t, ...rest.slice(best)];
}

// Standard-Symbol je Domain (Kachel)
export const ICON = { light: 'bulb', lock: 'lock', cover: 'garage', camera: 'video', climate: 'thermo', scene: 'sun', script: 'sun', media_player: 'play', fan: 'fan', timer: 'timer', switch: 'power', input_boolean: 'power', button: 'power', input_button: 'power' };
