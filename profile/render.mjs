// Draws every card in light and dark into profile/cards/, and writes README.md.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import * as icons from 'simple-icons';
import subsetFont from 'subset-font';

const here = new URL('.', import.meta.url);
const root = new URL('../', here);
const require = createRequire(import.meta.url);
const cfg = JSON.parse(await readFile(new URL('config.json', here), 'utf8'));

// ---------- data ----------
let data, sample = false;
try {
  data = JSON.parse(await readFile(new URL('data/github.json', here), 'utf8'));
} catch {
  sample = true;
  const rand = rng(7), days = [];
  const start = new Date(); start.setUTCDate(start.getUTCDate() - 364 - start.getUTCDay());
  for (let d = start; d <= new Date(); d = new Date(d.getTime() + 864e5))
    days.push({ date: d.toISOString().slice(0, 10), count: rand() > 0.6 ? Math.ceil(rand() * 8) : 0 });
  data = { commits: 120, pullRequests: 14, issues: 6, stars: 9, repos: 8, languages: { JavaScript: 60, Python: 30, CSS: 10 },
    totalContributions: days.reduce((n, d) => n + d.count, 0), days };
}

// ---------- theme ----------
const themes = {
  dark: { card: '#140A0B', border: '#2E1A1C', text: '#FBF3EC', dim: '#A98F8B', accent: '#FF5A5E', sq: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'] },
  light: { card: '#FBF3EC', border: '#EAD3CC', text: '#1E0B0C', dim: '#7A5E5A', accent: '#C50F15', sq: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'] },
};

// The contribution graph keeps GitHub's green.
const greens = { dark: ['#1B1F1C', '#0E4429', '#006D32', '#26A641', '#39D353'], light: ['#E9E9E4', '#9BE9A8', '#40C463', '#30A14E', '#216E39'] };

// ---------- helpers ----------
function rng(seed) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const f1 = (n) => +n.toFixed(2);
const mix = (a, b, t) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');
const cw = (size) => size * 0.6; // JetBrains Mono advance width
const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0).toString(16).padStart(8, '0').slice(0, 7); };

function wrap(text, max) {
  const lines = ['']; 
  for (const w of text.split(' ')) (lines.at(-1) + ' ' + w).trim().length > max ? lines.push(w) : (lines[lines.length - 1] = (lines.at(-1) + ' ' + w).trim());
  return lines;
}

// Many same-coloured rounded squares as one path.
function squares(list, size, r, fill, attrs = '') {
  if (!list.length) return '';
  const s = f1(size - 2 * r);
  return `<path ${attrs} fill="${fill}" stroke="${fill}" stroke-width="${f1(2 * r)}" stroke-linejoin="round" d="${list.map(([x, y]) => `M${f1(x + r)} ${f1(y + r)}h${s}v${s}h-${s}z`).join('')}"/>`;
}

const fontFile = (w) => readFile(require.resolve(`@fontsource/jetbrains-mono/files/jetbrains-mono-latin-${w}-normal.woff2`));
const fonts = { 400: await fontFile(400), 700: await fontFile(700) };

// Each card loops: build, hold, clear. `delay` shifts one element inside the loop.
class Card {
  constructor(w, h, theme, label, loop = 13) { Object.assign(this, { w, h, t: themes[theme], label, loop, body: '', css: '', delays: new Set(), chars: { 400: new Set(), 700: new Set() } }); }
  add(s) { this.body += s; return this; }
  d(sec) { const k = Math.round(sec * 100); this.delays.add(k); return `d${k}`; }
  text(x, y, s, { size = 24, fill = this.t.text, bold = false, anchor = 'start', cls = '' } = {}) {
    for (const c of String(s)) this.chars[bold ? 700 : 400].add(c);
    return this.add(`<text x="${f1(x)}" y="${f1(y)}" font-size="${size}" fill="${fill}"${bold ? ' font-weight="700"' : ''}${anchor === 'start' ? '' : ` text-anchor="${anchor}"`}${cls ? ` class="${cls}"` : ''} xml:space="preserve">${esc(s)}</text>`);
  }
  // "name@github:~$ command", with a blinking cursor
  prompt(command, x = 32, y = 50, size = 24) {
    const a = cfg.prompt, b = ':~$ ';
    this.text(x, y, a, { size, fill: this.t.accent, bold: true });
    this.text(x + cw(size) * a.length, y, b, { size, fill: this.t.dim });
    this.text(x + cw(size) * (a.length + b.length), y, command, { size });
    const cx = x + cw(size) * (a.length + b.length + command.length) + 8;
    return this.add(`<rect class="cur" x="${f1(cx)}" y="${y - size * 0.82}" width="${f1(cw(size))}" height="${size}" fill="${this.t.sq[3]}"/>`);
  }
  sampleTag() { return sample ? this.text(this.w - 28, 46, 'Sample data', { size: 20, fill: this.t.dim, anchor: 'end' }) : this; }
  async svg() {
    let face = '';
    for (const w of [400, 700]) if (this.chars[w].size) {
      const b = await subsetFont(fonts[w], [...this.chars[w]].join(''), { targetFormat: 'woff2' });
      face += `@font-face{font-family:JBM;font-weight:${w};src:url(data:font/woff2;base64,${b.toString('base64')}) format("woff2")}`;
    }
    const L = this.loop;
    const css = `${face}text{font-family:JBM,ui-monospace,Menlo,Consolas,monospace}` +
      `@media (prefers-reduced-motion:no-preference){` +
      `.pop,.fade,.drop,.flip{animation:fade ${L}s linear infinite both}` +
      `.pop,.drop,.flip{transform-box:fill-box;transform-origin:center}` +
      `.pop{animation-name:pop}.drop{animation-name:drop}.flip{animation-name:flip}` +
      `.cur{animation:cur 1.1s steps(1) infinite}` +
      `@keyframes fade{0%{opacity:0}3%,88%{opacity:1}91%,100%{opacity:0}}` +
      `@keyframes pop{0%{opacity:0;transform:scale(.2)}2%{opacity:1;transform:scale(1.12)}3.5%,88%{opacity:1;transform:none}91%,100%{opacity:0;transform:scale(.2)}}` +
      `@keyframes drop{0%{opacity:0;transform:translateY(-90px)}3%{opacity:1;transform:none}88%{opacity:1;transform:none}91%,100%{opacity:0;transform:none}}` +
      `@keyframes flip{0%{opacity:0;transform:scaleX(0)}4%,88%{opacity:1;transform:none}91%,100%{opacity:0;transform:scaleX(0)}}` +
      `@keyframes cur{0%{opacity:1}50%{opacity:0}}` +
      [...this.delays].map((k) => `.d${k}{animation-delay:${k / 100}s}`).join('') + this.css + `}`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${this.w} ${this.h}" width="${this.w}" height="${this.h}" role="img" aria-label="${esc(this.label)}"><title>${esc(this.label)}</title><style>${css}</style>` +
      `<rect x="1" y="1" width="${this.w - 2}" height="${this.h - 2}" rx="14" fill="${this.t.card}" stroke="${this.t.border}" stroke-width="2"/>${this.body}</svg>\n`;
  }
}

// ---------- 5x7 pixel font ----------
const glyphs = {
  A: '01110100011000111111100011000110001', B: '11110100011000111110100011000111110', C: '01110100011000010000100001000101110', D: '11110100011000110001100011000111110',
  E: '11111100001000011110100001000011111', F: '11111100001000011110100001000010000', G: '01110100011000010111100011000101111', H: '10001100011000111111100011000110001',
  I: '01110001000010000100001000010001110', J: '00111000100001000010000101001001100', K: '10001100101010011000101001001010001', L: '10000100001000010000100001000011111',
  M: '10001110111010110101100011000110001', N: '10001100011100110101100111000110001', O: '01110100011000110001100011000101110', P: '11110100011000111110100001000010000',
  Q: '01110100011000110001101011001001101', R: '11110100011000111110101001001010001', S: '01111100001000001110000010000111110', T: '11111001000010000100001000010000100',
  U: '10001100011000110001100011000101110', V: '10001100011000110001100010101000100', W: '10001100011000110101101011010101010', X: '10001100010101000100010101000110001',
  Y: '10001100010101000100001000010000100', Z: '11111000010001000100010001000011111', 0: '01110100011001110101110011000101110', 1: '00100011000010000100001000010001110',
  2: '01110100010000100010001000100011111', 3: '11111000100010000010000011000101110', 4: '00010001100101010010111110001000010', 5: '11111100001111000001000011000101110',
  6: '00110010001000011110100011000101110', 7: '11111000010001000100010000100001000', 8: '01110100011000101110100011000101110', 9: '01110100011000101111000010001001100',
};

// The mask drawn by mask.py. Its colours are listed there.
const portrait = JSON.parse(await readFile(new URL('portrait.json', here), 'utf8')).map((row) => [...row].map(Number));
const maskColours = {
  dark: ['#4A0A0F', '#8C1017', '#D3141B', '#FF4A48', '#8A5312', '#DB9A27', '#FFD467', '#FFF3DC', '#050202'],
  light: ['#7A0C12', '#A90F16', '#DD171D', '#FF5A55', '#8A5312', '#D08E1C', '#F7C64F', '#FFFFFF', '#2A0709'],
};

// ---------- cards ----------
const cards = {
  header(theme) {
    const c = new Card(1280, 420, theme, `${cfg.headerName}. ${cfg.role}`, 14), { t } = c;
    const ramp = maskColours[theme];
    const g = portrait, N = g.length, P = 360 / N, D = P * 0.8, R = P * 0.17, ox = 32, oy = 30;
    const all = []; const buckets = new Map();
    g.forEach((row, y) => row.forEach((v, x) => { const p = [ox + x * P, oy + y * P]; all.push(p); if (!v) return;
      const k = `${Math.floor(((x + (N - 1 - y)) / N) * 26)}|${v}`; buckets.has(k) ? buckets.get(k).push(p) : buckets.set(k, [p]); }));
    c.add(squares(all, D, R, mix(t.sq[0], t.card, 0.35)));
    for (const [k, list] of buckets) { const [b, v] = k.split('|').map(Number); c.add(squares(list, D, R, ramp[v - 1], `class="fade ${c.d(b * 0.07)}"`)); }

    c.prompt('whoami', 432, 66, 26);
    const name = cfg.headerName.toUpperCase().slice(0, 8), cols = 45, rows = 11, Q = 18, nx = 432, ny = 94;
    const start = Math.floor((cols - (name.length * 6 - 1)) / 2), lit = new Set();
    [...name].forEach((ch, i) => [...(glyphs[ch] ?? '0'.repeat(35))].forEach((b, j) => b === '1' && lit.add(`${start + i * 6 + (j % 5)},${2 + Math.floor(j / 5)}`)));
    const rand = rng(3), base = [], faint = [], noise = { 1: [], 2: [], 3: [] }, colsLit = Array.from({ length: cols }, () => []);
    for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) {
      const p = [nx + x * Q, ny + y * Q], r = rand();
      (r > 0.9 && !lit.has(`${x},${y}`) ? faint : base).push(p);
      if (r > 0.45) noise[r > 0.88 ? 3 : r > 0.68 ? 2 : 1].push(p);
      if (lit.has(`${x},${y}`)) colsLit[x].push(p);
    }
    c.add(squares(base, 14, 3, t.sq[0])).add(squares(faint, 14, 3, mix(t.sq[0], t.sq[1], 0.5)));
    for (const l of [1, 2, 3]) c.add(squares(noise[l], 14, 3, t.sq[l], 'class="noise" opacity="0"'));
    colsLit.forEach((list, x) => c.add(squares(list, 14, 3, t.sq[theme === 'dark' ? 4 : 3], `class="pop ${c.d(1 + x * 0.045)}"`)));
    c.add(`<defs><linearGradient id="g"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".75"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><clipPath id="n"><path d="${colsLit.flat().map(([x, y]) => `M${x} ${y}h14v14h-14z`).join('')}"/></clipPath></defs>` +
      `<g clip-path="url(#n)"><rect class="sweep" x="${nx - 200}" y="${ny}" width="160" height="${rows * Q}" fill="url(#g)" opacity="0"/></g>`);
    c.css = `.noise{animation:noise 14s linear infinite both}@keyframes noise{0%{opacity:0}3%,9%{opacity:1}20%,100%{opacity:0}}` +
      `.sweep{animation:sweep 14s linear infinite both}@keyframes sweep{0%,32%{transform:none;opacity:1}46%{transform:translateX(1050px);opacity:1}47%,100%{transform:translateX(1050px);opacity:0}}`;
    c.text(432, 338, cfg.role, { size: 27, bold: true, cls: `fade ${c.d(2.4)}` });
    c.text(432, 378, [cfg.location, `github.com/${cfg.username}`].filter(Boolean).join('  ·  '), { size: 23, fill: t.dim, cls: `fade ${c.d(2.7)}` });
    return c;
  },

  about(theme) {
    const n = cfg.about.length, H = 58, c = new Card(1280, 100 + n * H, theme, 'About: ' + cfg.about.map((a) => `${a.message} (${a.date})`).join('; ')), { t } = c;
    c.prompt('git log --graph --oneline');
    const y0 = 108;
    c.add(`<path class="line" pathLength="1" d="M46 ${y0}V${y0 + (n - 1) * H}" stroke="${t.sq[2]}" stroke-width="4" fill="none"/>`);
    c.css = `.line{stroke-dasharray:1;animation:line 13s linear infinite both}@keyframes line{0%{stroke-dashoffset:1;opacity:1}14%,88%{stroke-dashoffset:0;opacity:1}91%{stroke-dashoffset:0;opacity:0}100%{stroke-dashoffset:1;opacity:0}}`;
    cfg.about.forEach((a, i) => {
      const y = y0 + i * H, d = c.d(0.15 + i * 0.5);
      c.add(squares([[36, y - 10]], 20, 5, t.sq[i ? 3 : 4], `class="pop ${d}"`)).add(`<g class="fade ${d}">`);
      let x = 80;
      c.text(x, y + 8, hash(a.message), { fill: t.accent }); x += cw(24) * 8;
      if (!i) { c.text(x, y + 8, '(HEAD -> main)', { bold: true, fill: t.accent }); x += cw(24) * 15; }
      c.text(x, y + 8, a.message);
      c.text(1248, y + 8, a.date, { size: 22, fill: t.dim, anchor: 'end' }).add('</g>');
    });
    return c;
  },

  stack(theme) {
    const items = cfg.stack.slice(0, 16), rows = Math.ceil(items.length / 8), S = 138, G = 16;
    const c = new Card(1280, 84 + rows * (S + G) + 14, theme, 'Stack: ' + items.map((s) => s.name).join(', ')), { t } = c;
    c.prompt('ls ./stack');
    items.forEach((s, i) => {
      const x = 32 + (i % 8) * (S + G), y = 82 + Math.floor(i / 8) * (S + G);
      const icon = icons['si' + s.icon[0].toUpperCase() + s.icon.slice(1)];
      c.add(`<g class="flip ${c.d(0.1 + i * 0.11)}"><rect x="${x}" y="${y}" width="${S}" height="${S}" rx="12" fill="${t.sq[0]}" stroke="${t.border}" stroke-width="2"/>`);
      c.add(icon ? `<path transform="translate(${x + S / 2 - 27} ${y + 24}) scale(2.25)" fill="${t.sq[3]}" d="${icon.path}"/>`
        : `<path transform="translate(${x + S / 2 - 27} ${y + 24}) scale(2.25)" fill="none" stroke="${t.sq[3]}" stroke-width="2" d="M8 6l-6 6 6 6M16 6l6 6-6 6"/>`);
      c.text(x + S / 2, y + 116, s.name, { size: s.name.length > 10 ? 17 : 19, anchor: 'middle' }).add('</g>');
    });
    return c;
  },

  stats(theme) {
    const vals = [['commits', data.commits], ['PRs', data.pullRequests], ['issues', data.issues], ['stars', data.stars], ['repos', data.repos]];
    const c = new Card(630, 400, theme, 'Stats: ' + vals.map(([k, v]) => `${v} ${k}`).join(', ')), { t } = c;
    c.prompt('gh stats').sampleTag();
    const top = Math.max(16, ...vals.map(([, v]) => v)); // log scale
    vals.forEach(([k, v], i) => {
      const n = v ? 1 + Math.round((8 * Math.log(v)) / Math.log(top)) : 0, w = 84, x = 36 + i * 118, bottom = 340;
      c.add(`<rect x="${x}" y="${bottom - 2}" width="${w}" height="4" rx="2" fill="${t.sq[1]}"/>`);
      for (let b = 0; b < n; b++) for (let q = 0; q < 3; q++)
        c.add(squares([[x + q * 29, bottom - 8 - (b + 1) * 25 + 4]], 25, 5, t.sq[b === n - 1 ? 4 : b >= n / 2 ? 3 : 2], `class="drop ${c.d(0.1 + i * 0.18 + b * 0.16 + q * 0.03)}"`).replace('stroke-width="10"', 'stroke-width="6"'));
      c.text(x + w / 2, bottom - 22 - n * 25, v.toLocaleString('en-US'), { size: 32, bold: true, anchor: 'middle', cls: `fade ${c.d(0.3 + i * 0.18 + n * 0.16)}` });
      c.text(x + w / 2, bottom + 32, k, { size: 20, fill: t.dim, anchor: 'middle' });
    });
    return c;
  },

  languages(theme) {
    const total = Object.values(data.languages).reduce((a, b) => a + b, 0) || 1;
    let list = Object.entries(data.languages).sort((a, b) => b[1] - a[1]).map(([name, v]) => ({ name, pct: (v / total) * 100 }));
    if (list.length > 5) list = [...list.slice(0, 4), { name: 'Other', pct: list.slice(4).reduce((n, l) => n + l.pct, 0) }];
    list.forEach((l) => { l.n = Math.floor(l.pct); });
    for (let left = 100 - list.reduce((n, l) => n + l.n, 0); left-- > 0 && list.length;) list.reduce((a, b) => (b.pct - b.n > a.pct - a.n ? b : a)).n++;
    const c = new Card(630, 400, theme, 'Languages: ' + list.map((l) => `${l.name} ${l.pct < 1 ? '<1' : Math.round(l.pct)}%`).join(', ')), { t } = c;
    const col = theme === 'dark' ? [t.sq[3], t.sq[2], '#FFD0CC', t.sq[1], t.dim] : [t.sq[3], t.sq[2], t.sq[4], t.sq[1], t.dim];
    c.prompt('cloc .').sampleTag();
    let i = 0;
    list.forEach((l, k) => { for (let q = 0; q < l.n; q++, i++) c.add(squares([[32 + (i % 10) * 29, 82 + Math.floor(i / 10) * 29]], 25, 4, col[k], `class="pop ${c.d(0.1 + i * 0.022)}"`)); });
    list.forEach((l, k) => {
      const y = 112 + k * 54, d = c.d(0.3 + k * 0.35);
      c.add(`<g class="fade ${d}">`).add(squares([[352, y - 17]], 20, 4, col[k])).text(384, y, l.name, { size: 23 });
      c.text(600, y, l.pct < 1 ? '<1%' : `${Math.round(l.pct)}%`, { size: 23, bold: true, anchor: 'end' }).add('</g>');
    });
    return c;
  },

  streak(theme) {
    const days = data.days, c0 = days.map((d) => d.count);
    let best = { n: 0, s: 0, e: 0 }, run = 0;
    c0.forEach((v, i) => { run = v ? run + 1 : 0; if (run > best.n) best = { n: run, s: i - run + 1, e: i }; });
    let end = days.length - 1; if (!c0[end]) end--; // today isn't over yet
    let cur = 0; while (end - cur >= 0 && c0[end - cur]) cur++;
    const fmt = (i, y) => new Date(days[i].date + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(y ? { year: 'numeric' } : {}), timeZone: 'UTC' });
    const plural = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;
    const c = new Card(1280, 300, theme, `${data.totalContributions} contributions in the last year. Current streak ${plural(cur)}. Longest streak ${plural(best.n)}`), { t } = c;
    const sq = greens[theme];
    c.prompt('git streak --year').sampleTag();
    const P = 17, ox = 32, oy = 112, off = new Date(days[0].date + 'T00:00:00Z').getUTCDay(), max = Math.max(...c0, 1);
    const pos = (i) => [ox + Math.floor((i + off) / 7) * P, oy + ((i + off) % 7) * P];
    c.add(squares(days.map((_, i) => pos(i)), 14, 3, sq[0]));
    let lastX = -99;
    days.forEach((d, i) => { if (d.date.endsWith('-01')) { const x = pos(i)[0]; if (x - lastX > 40 && x < ox + 51 * P) { c.text(x, 98, fmt(i).slice(0, 3), { size: 18, fill: t.dim }); lastX = x; } } });
    days.forEach((d, i) => { if (!d.count) return; const lv = Math.min(4, Math.ceil((d.count / max) * 4)); c.add(squares([pos(i)], 14, 3, sq[lv], `class="pop ${c.d(0.1 + Math.floor(i / 7) * 0.035)}"`)); });
    const step = Math.min(0.35, 3 / Math.max(1, best.n));
    for (let k = 0; k < best.n; k++) { const [x, y] = pos(best.s + k); c.add(`<rect class="pop ${c.d(2.3 + k * step)}" x="${x - 1.5}" y="${y - 1.5}" width="17" height="17" rx="4.5" fill="none" stroke="${t.text}" stroke-width="2.5"/>`); }
    const info = [[data.totalContributions.toLocaleString('en-US'), 'contributions', 'last 12 months'], [plural(cur), 'current streak', cur ? `since ${fmt(end - cur + 1)}` : 'next commit starts one'],
      [plural(best.n), 'longest streak', best.n ? (best.s === best.e ? fmt(best.s, 1) : `${fmt(best.s)} to ${fmt(best.e)}`) : '']];
    info.forEach(([big, lab, sub], i) => { const y = 98 + i * 68, d = `fade ${c.d(0.5 + i * 0.5)}`;
      c.text(976, y, big, { size: 28, bold: true, fill: t.accent, cls: d }).text(976 + cw(28) * (big.length + 0.6), y, lab, { size: 20, cls: d }).text(976, y + 25, sub, { size: 18, fill: t.dim, cls: d }); });
    const ly = 262; c.text(ox, ly + 13, 'Less', { size: 18, fill: t.dim });
    sq.forEach((s, i) => c.add(squares([[ox + 54 + i * P, ly]], 14, 3, s))); c.text(ox + 60 + 5 * P, ly + 13, 'More', { size: 18, fill: t.dim });
    return c;
  },

  projects(theme) { return new Card(1280, 80, theme, 'Projects').prompt('ls ~/projects'); },

  footer(theme) {
    const c = new Card(1280, 176, theme, 'git push origin main. Everything up-to-date'), { t } = c, n = 60;
    c.prompt('git push origin main');
    for (let i = 0; i < n; i++) { const p = [[32 + i * 20.3, 80]]; c.add(squares(p, 17, 3.5, t.sq[0])).add(squares(p, 17, 3.5, mix(t.sq[2], t.sq[4], i / (n - 1)), `class="pop ${c.d(0.2 + i * 0.045)}"`)); }
    return c.text(32, 144, 'Everything up-to-date', { bold: true, fill: t.accent, cls: `fade ${c.d(3.2)}` });
  },
};
cfg.projects.forEach((p, i) => { cards[`project-${i + 1}`] = (theme) => {
  const c = new Card(630, 236, theme, `${p.name}: ${p.description}`), { t } = c;
  c.add(squares([[32, 33]], 20, 5, t.sq[3], `class="pop ${c.d(0.1 + i * 0.2)}"`)).text(66, 52, p.name, { size: 28, bold: true });
  wrap(p.description, 39).slice(0, 3).forEach((l, k) => c.text(32, 98 + k * 32, l, { size: 23, fill: t.dim, cls: `fade ${c.d(0.3 + i * 0.2 + k * 0.15)}` }));
  let x = 32;
  if (p.language) { c.add(`<circle cx="${x + 8}" cy="198" r="8" fill="${t.sq[4]}"/>`).text(x + 26, 205, p.language, { size: 20 }); x += 26 + cw(20) * p.language.length + 26; }
  p.tags.forEach((g, k) => { const w = cw(18) * g.length + 24; c.add(`<g class="pop ${c.d(0.7 + i * 0.2 + k * 0.12)}"><rect x="${f1(x)}" y="181" width="${f1(w)}" height="34" rx="8" fill="${t.sq[0]}" stroke="${t.border}" stroke-width="2"/>`).text(x + 12, 204, g, { size: 18 }).add('</g>'); x += w + 10; });
  return c;
}; });
cfg.links.forEach((l, i) => { cards[`link-${i + 1}`] = (theme) => {
  const c = new Card(300, 84, theme, l.name), { t } = c, icon = icons['si' + l.icon[0].toUpperCase() + l.icon.slice(1)];
  const paths = { linkedin: 'M2 9h4v13H2zM4 2a2 2 0 110 5 2 2 0 010-5zM9 9h4v2c1-3 9-4 9 3v8h-4v-7c0-4-5-3-5 0v7H9z', email: 'M1 4h22v2L12 13 1 6zM1 9l11 7 11-7v11H1z' };
  c.add(`<path class="pop ${c.d(0.1 + i * 0.15)}" transform="translate(28 26) scale(1.35)" fill="${t.sq[3]}" d="${icon?.path ?? paths[l.icon] ?? paths.email}"/>`);
  return c.text(80, 51, l.name, { size: 25, bold: true });
}; });

// ---------- write ----------
const out = new URL('cards/', here);
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const alt = {};
for (const [name, draw] of Object.entries(cards)) for (const theme of ['light', 'dark']) {
  const c = draw(theme); alt[name] = c.label;
  await writeFile(new URL(`${name}-${theme}.svg`, out), await c.svg());
}
const pic = (name, width) => `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><img src="profile/cards/${name}-light.svg" width="${width}" alt="${esc(alt[name])}"></picture>`;
const pair = (list) => { const r = []; for (let i = 0; i < list.length; i += 2) r.push(list.slice(i, i + 2).join('\n')); return r.join('\n'); };
await writeFile(new URL('README.md', root), `<!-- Made by profile/render.mjs. Edit profile/config.json instead of this file. -->
<div align="center">

${pic('header', '100%')}
${pic('about', '100%')}
${pic('stack', '100%')}
${pic('stats', '49%')}
${pic('languages', '49%')}
${pic('streak', '100%')}
${pic('projects', '100%')}
${pair(cfg.projects.map((p, i) => `<a href="${esc(p.url)}">${pic(`project-${i + 1}`, '49%')}</a>`))}
${cfg.links.map((l, i) => `<a href="${esc(l.url)}">${pic(`link-${i + 1}`, '23%')}</a>`).join('\n')}
${pic('footer', '100%')}

</div>
`.replace(/\n\n(?=<picture><source[^\n]*footer)/, '\n'));
console.log(`Drew ${Object.keys(cards).length} cards in light and dark${sample ? ' (sample data)' : ''}.`);
