/* 수족관 관리자(PC 앱) v1 — 2026-12-07
 * 화면은 데모 ui_mockup/pc-app-v1(사용자 1차 마무리) 그대로, 연결·전송은 실제(Web Serial + link.js, spec/theme/PC_LINK.md).
 * 보관함: 수족관 파일(.aqua)을 이 브라우저(IndexedDB)에 둔다. 기본 수족관 3개는 base/*.aqua(앱과 같이 있음).
 * 소프트웨어 업데이트는 다음 단계(THEME_PACKAGE.md 0.6의 7번)라 여기서는 버전만 보여 준다.
 */
import { Link, LinkError, parseAqua, verifyAqua, AquaError, toB64 } from './link.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MB = 1048576;
const mb = b => `${(Math.round(b / MB * 10) / 10).toFixed(1)}MB`;
// 조사: q('수초 수조', '을/를') → ‘수초 수조’를
function q(word, pair) {
  const c = word.charCodeAt(word.length - 1) - 0xac00, jong = c >= 0 && c < 11172 ? c % 28 : 0;
  const [a, b] = pair.split('/');
  const p = pair === '으로/로' ? (jong === 0 || jong === 8 ? b : a) : (jong ? a : b);
  return `‘${esc(word)}’${p}`;
}

const ICON = {
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.9 12.5h9.2L17.5 7M10.2 11v5M13.8 11v5"/>',
  play: '<path d="M8 5.8v12.4c0 .8.9 1.3 1.6.8l9.4-6.2c.6-.4.6-1.2 0-1.6L9.6 5c-.7-.5-1.6 0-1.6.8z" fill="currentColor" stroke="none"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  checkc: '<circle cx="12" cy="12" r="9"/><path d="M8 12.3l2.8 2.8L16.2 9.6"/>',
  x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  xc: '<circle cx="12" cy="12" r="9"/><path d="M9.2 9.2l5.6 5.6M14.8 9.2l-5.6 5.6"/>',
  alert: '<path d="M10.3 4.2L2.6 17.6A2 2 0 0 0 4.3 20.6h15.4a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z"/><path d="M12 9.5v4.2M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.8h.01"/>',
  usb: '<path d="M12 21V8M12 3l-2.5 3.5h5zM12 16l-4.5-2.5V10M12 13.5l4.5-2V9"/><circle cx="7.5" cy="9" r="1.3"/><rect x="15.3" y="7.2" width="2.4" height="2.4" rx=".4"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  chip: '<rect x="6.5" y="6.5" width="11" height="11" rx="2"/><path d="M9.5 3.5v3M14.5 3.5v3M9.5 17.5v3M14.5 17.5v3M3.5 9.5h3M3.5 14.5h3M17.5 9.5h3M17.5 14.5h3"/>',
  box: '<path d="M4 8l8-4.5L20 8v8l-8 4.5L4 16z"/><path d="M4 8l8 4.5L20 8M12 12.5v8"/>',
  down: '<path d="M12 4v11M7 10l5 5 5-5M5 19.5h14"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  unplug: '<path d="M8.5 3.5v4M15.5 3.5v4M6 7.5h12v3.5a6 6 0 0 1-12 0zM12 17v4"/>',
};
const ic = (n, c = '') => `<svg class="ic ${c}" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;

/* ── 규칙 ─────────────────────────────────────────────── */
const BASE_IDS = ['planted', 'reef', 'koi', 'clear'];   // 처음 열면 보관함에 넣는 수족관(2026-12-08: 버섯도)
/*
 * 기본 수족관 새 판(2026-12-11): 보관함은 기본 수족관을 처음 열 때 한 번만 받아 두므로, 켤 때마다 base/index.json(판 표,
 * tools/base_notes.json)을 읽어 보관함의 것이 예전 판이면 새로 받는다. 판이 없는 예전 기록은 처음 배포 판(BASE_REV0)으로 본다.
 * '새로워짐' + 바뀐 것 한 줄 = 단말기 것보다 새 판(사용자 2026-12-11):
 *   - 연결 전: 새로 받은 뒤 아직 단말기와 맞춰 보지 않은 것(PREF baseNew).
 *   - 연결되면 단말기 정보를 읽을 때 맞춰 봄(baseNew를 비움): 단말기에 있는 것이 보관함과 크기가 다르면(기기 dir_bytes와 같은 셈)
 *     '새로워짐' + '단말기에 예전 판' + '새 판으로 바꾸기'(지우고 보냄), 같으면 표시 없음. 그 뒤 실행에서는 예전 판 단말기가 연결될 때만 나옴.
 */
const BASE_REV0 = '2026-12-08';
const MAX_SLOTS = 4;
const THEME_RULE = 3 * MB;          // 한 수족관 3MB까지(THEME_PACKAGE.md 0.4). 기본 수족관은 예외(수초 수조 3.5MB, 줄일 예정)
const THEME_HARD = 6 * MB;          // 단말기가 받는 최대
const BLOCK = 4096, RESERVE = 128 * 1024;
const VIEW_OF = { planted: 'side', reef: 'side', koi: 'top', clear: 'side' };
const VIEW = { side: '옆에서 본 수조', top: '위에서 본 연못' };
// 엔진마다 모든 수족관에 있는 볼거리(데모와 같은 말)
const COMMON = {
  planted: { feed: '큰 물고기가 먼저 와서 먹음', hour: '물고기 한 바퀴 + 부드러운 종', bubble: '바닥 돌 틈에서 올라와 수면에서 터짐', motion: '빛줄기 · 입자 · 스쳐 지나감' },
  reef: { feed: '탱이 먼저 와서 먹음', hour: '물고기 한 바퀴 + 부드러운 종', bubble: '바위 뒤에서 올라와 수면에서 터짐', motion: '빛줄기 · 입자 · 스쳐 지나감' },
  koi: { feed: '가까운 잉어가 수면으로 올라와 먹음', hour: '잉어가 뛰어올라 찰랑', bubble: '수면에서 물결 고리', motion: '구름 그림자 · 햇살 반짝임 · 꽃잎' },
  clear: { feed: '가까운 물고기들이 몰려와 먹음', hour: '부드러운 종', bubble: '버섯 오두막 굴뚝에서 기포 줄기 · 가끔 큰 기포', motion: '수초 흔들림 · 모래 물결 빛 · 입자' },
};
const COLORS = { planted: '#3f9b6e', reef: '#3b82c4', koi: '#cf6a3c', clear: '#d0564a' };
const PALETTE = ['#d0564a', '#5560b4', '#8a6bd0', '#c48a2c', '#2a9d8f', '#b4557c'];
const colorOf = id => COLORS[id] || PALETTE[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % PALETTE.length];
const vnum = v => { const m = /V\.(\d{6})-(\d+)/.exec(v || ''); return m ? +m[1] * 100 + +m[2] : 0; };
const bytesOf = pkg => pkg.files.reduce((a, f) => a + f.size, 0);
// 단말기가 begin에서 셈하는 필요 자리(pc_link_core.c와 같게)
const needOf = t => Math.ceil(t.bytes / BLOCK) * BLOCK + t.nfiles * BLOCK + 2 * BLOCK + RESERVE;

const S = {
  dark: false,
  conn: 'off',                       // off | connecting | on | reboot
  lib: new Map(),                    // id → { id, name, desc, engine, bytes, nfiles, min_fw, file, added, base, img, card, pkg }
  dev: null,                         // { fw, engines, themes:[...], cur, free, settings }
  devImg: new Map(),                 // 단말기에만 있는 수족관의 카드 그림
  job: null,                         // { kind:'theme'|'del'|'switch', id, stage, pct, err }
  sort: 'recent', q: '',
  time: null,                        // 시간 맞추기: { busy, at(Date), diff(초), old(단말기가 명령을 모름) }
};
const on = () => S.conn === 'on' && !!S.dev;
const busy = () => !!S.job && S.job.stage !== 'error';
const slots = () => (S.dev ? S.dev.themes.map(t => t.theme) : []);
const devTheme = id => S.dev && S.dev.themes.find(t => t.theme === id);
const nameOf = id => (S.lib.get(id) || devTheme(id) || { name: id }).name;
const imgOf = id => (S.lib.get(id) || {}).img || (S.lib.get(id) || {}).card || S.devImg.get(id) || '';

/* ── 보관함 저장(IndexedDB) ─────────────────────────────── */
const DB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('aquarium-manager', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('lib', { keyPath: 'id' });
      r.onsuccess = () => { this.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  tx(mode, fn) {
    return new Promise((res, rej) => {
      const t = this.db.transaction('lib', mode), st = t.objectStore('lib'), out = fn(st);
      t.oncomplete = () => res(out && out.result); t.onerror = () => rej(t.error);
    });
  },
  all() { return this.tx('readonly', st => st.getAll()); },
  put(rec) { return this.tx('readwrite', st => st.put(rec)); },
  del(id) { return this.tx('readwrite', st => st.delete(id)); },
};
const PREF = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 저장 못 해도 됨 */ } },
};

// 카드 그림(card.argb.z: zlib ARGB8888, B G R A 순서)을 그림 주소로
async function cardUrl(z, w = 186, h = 112) {
  try {
    const raw = new Uint8Array(await new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
    if (raw.length < w * h * 4) return '';
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'), im = g.createImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      im.data[i * 4] = raw[i * 4 + 2]; im.data[i * 4 + 1] = raw[i * 4 + 1]; im.data[i * 4 + 2] = raw[i * 4]; im.data[i * 4 + 3] = raw[i * 4 + 3];
    }
    g.putImageData(im, 0, 0);
    return c.toDataURL('image/png');
  } catch (e) { return ''; }
}
async function entryOf(rec) {
  const pkg = parseAqua(rec.data);
  const t = pkg.theme, cardFile = pkg.files.find(f => f.path === (t.card || 'card.argb.z'));
  return {
    id: pkg.id, name: t.name, desc: t.desc || '', engine: t.engine, min_fw: t.min_fw || '', bytes: bytesOf(pkg), nfiles: pkg.files.length,
    file: rec.file, added: rec.added, base: pkg.base, pkg, rev: rec.rev || BASE_REV0,
    img: pkg.preview ? URL.createObjectURL(new Blob([pkg.preview], { type: 'image/jpeg' })) : '',
    card: cardFile ? await cardUrl(cardFile.data) : '',
  };
}
async function loadLib() {
  const recs = await DB.all();
  for (const r of recs) {
    try { S.lib.set(r.id, await entryOf(r)); } catch (e) { console.warn('library file unreadable', r.id, e); }
  }
  // 처음 연 때: 기본 수족관 4개를 넣는다(사용자가 뺀 것은 넣지 않음)
  if (!PREF.get('baseInit', false)) {
    const ok = await addBase(BASE_IDS, true);
    if (ok) PREF.set('baseInit', true);
  }
}
// 기본 수족관 판 표(없거나 못 읽으면 null: 오프라인이면 새 판 확인을 건너뜀)
async function baseIndex() {
  try {
    const r = await fetch('base/index.json', { cache: 'no-store' });
    S.baseIdx = r.ok ? (await r.json()).items || null : null;
  } catch (e) { S.baseIdx = null; }
  return S.baseIdx;
}
async function addBase(ids, quiet) {
  let n = 0;
  const idx = await baseIndex();
  for (const id of ids) {
    if (S.lib.has(id)) continue;
    try {
      const r = await fetch(`base/${id}.aqua`);
      if (!r.ok) throw new Error(r.status);
      const rec = { id, file: `${id}.aqua`, added: Date.now() - 1000 * (BASE_IDS.length - BASE_IDS.indexOf(id)), rev: idx?.[id]?.rev || BASE_REV0,
        data: await r.arrayBuffer() };
      S.lib.set(id, await entryOf(rec)); await DB.put(rec); n++;
    } catch (e) {
      if (!quiet) toast('기본 수족관 파일을 불러오지 못했습니다. 인터넷 연결을 확인하고 https://allfwjob.github.io/aquarium/ 에서 열어 주세요.', 'err');
      return false;
    }
  }
  PREF.set('removedBase', PREF.get('removedBase', []).filter(x => !ids.includes(x)));
  return n >= 0;
}

// 보관함의 기본 수족관이 예전 판이면 새로 받는다(넣은 날·자리는 그대로). 바뀐 수 돌려줌
async function updateBase() {
  const idx = await baseIndex();
  if (!idx) return 0;
  const news = PREF.get('baseNew', {});
  let n = 0;
  for (const id of BASE_IDS) {
    const t = S.lib.get(id), nr = idx[id];
    if (!t || !t.base || !nr || !(nr.rev > t.rev)) continue;
    try {
      const r = await fetch(`base/${id}.aqua`, { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      const rec = { id, file: t.file, added: t.added, rev: nr.rev, data: await r.arrayBuffer() };
      const e = await entryOf(rec);
      if (e.id !== id) throw new Error('id');
      S.lib.set(id, e); await DB.put(rec);
      news[id] = { rev: nr.rev, note: nr.note || '', at: Date.now() };
      n++;
    } catch (e) { console.warn('base update failed', id, e); }
  }
  if (n) PREF.set('baseNew', news);
  return n;
}
// '새로워짐' 표시: 연결되어 있으면 단말기에 예전 판이 있을 때만, 아니면 새로 받은 뒤 아직 단말기와 맞춰 보지 않은 것
function newOf(id) {
  const t = S.lib.get(id);
  if (!t || !t.base) return null;
  const m = PREF.get('baseNew', {})[id], ix = S.baseIdx && S.baseIdx[id];
  const note = ix && ix.rev === t.rev ? ix.note || '' : m ? m.note : '';
  if (on()) return devOld(id) ? { rev: t.rev, note } : null;
  return m ? { rev: t.rev, note } : null;
}
function clearNew(id) {
  const m = PREF.get('baseNew', {});
  if (m[id]) { delete m[id]; PREF.set('baseNew', m); }
}
const revDay = rev => { const d = rev.split('-'); return `${+d[1]}월 ${+d[2]}일`; };
// 단말기가 세는 수족관 크기(pc_link_core.c dir_bytes: 폴더 한 블록 + 파일마다 블록 단위)
const devBytesOf = t => BLOCK + t.pkg.files.reduce((a, f) => a + Math.ceil(f.size / BLOCK) * BLOCK, 0);
// 단말기에 있는 것이 보관함의 기본 수족관과 다른 판(보관함은 늘 새 판으로 맞춰 둠)
function devOld(id) {
  const t = S.lib.get(id), d = devTheme(id);
  return !!(on() && t && t.base && d && d.bytes !== devBytesOf(t));
}

/* ── 단말기 화면 흉내(1024x600 그대로 만들고 줄임) ───────── */
const lcds = new Set();
const TOP_IC = {   // 기기와 같은 선 아이콘(tools/build_settings_v2_assets.py)
  thermo: '<svg viewBox="0 0 24 24"><path d="M10 14.6V5.2a2 2 0 0 1 4 0v9.4a4 4 0 1 1-4 0z"/><path d="M12 10v6.2"/></svg>',
  drop: '<svg viewBox="0 0 24 24"><path d="M12 3.6c3 3.7 5.6 7 5.6 10.1a5.6 5.6 0 0 1-11.2 0c0-3.1 2.6-6.4 5.6-10.1z"/></svg>',
  bell: '<svg viewBox="0 0 24 24"><path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 2h-14z"/><path d="M10 20.6a2.1 2.1 0 0 0 4 0"/></svg>',
  pc: '<svg viewBox="0 0 24 24"><rect x="4.5" y="5.5" width="15" height="10" rx="1.6"/><path d="M2.5 18.5h19"/></svg>',   // PC와 연결됨(기기 v2_ic_top_pc)
  sound: '<svg viewBox="0 0 24 24"><path d="M4 9.5h3.2L12 5.6v12.8l-4.8-3.9H4z"/><path d="M15.4 9.3a3.9 3.9 0 0 1 0 5.4"/><path d="M17.9 6.8a7.4 7.4 0 0 1 0 10.4"/></svg>',
};
function makeLcd(host, id) {
  host.innerHTML = `<div class="lcd"><img class="lcd-img" alt=""><canvas class="lcd-fx" width="512" height="300"></canvas>
    <div class="lcd-top">
      <div class="clk"><span class="ap"></span><span class="t"><span class="hh"></span><span class="colon">:</span><span class="mm"></span></span></div>
      <div class="date"><div class="d1"></div><div class="d2"></div></div>
      <div class="stat"><div class="r1"><span class="i">${TOP_IC.thermo}24°</span><span class="i">${TOP_IC.drop}<span class="hum">48<small>%</small></span></span></div>
        <div class="r2"><span class="i">${TOP_IC.bell}오전 7:00</span><span class="i">${TOP_IC.sound}5</span><span class="i pc">${TOP_IC.pc}</span></div></div>
    </div>
    <div class="lcd-ov"></div></div>`;
  const L = { host, el: $('.lcd', host), img: $('.lcd-img', host), cv: $('.lcd-fx', host), ov: $('.lcd-ov', host), top: $('.lcd-top', host), id: null, parts: [] };
  let lastW = -1;
  const fit = () => { const w = host.clientWidth; if (w === lastW) return; lastW = w; const k = w / 1024; L.el.style.transform = `scale(${k})`; host.style.height = `${600 * k}px`; };
  new ResizeObserver(fit).observe(host); fit();
  L.set = tid => { L.id = tid; const src = tid ? imgOf(tid) : ''; if (src) L.img.src = src; else L.img.removeAttribute('src'); L.parts = []; };
  L.set(id);
  lcds.add(L);
  return L;
}
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
function tickClock() {
  const d = new Date(), hour = d.getHours(), h = hour % 12 || 12;
  const d1 = `${d.getMonth() + 1}월 ${d.getDate()}일 ${WEEK[d.getDay()]}요일`, d2 = `${d.getFullYear()}년`;
  const breathe = hour >= 6 && hour < 21;
  for (const L of lcds) {
    $('.ap', L.el).textContent = hour >= 12 ? '오후' : '오전';
    $('.hh', L.el).textContent = h; $('.mm', L.el).textContent = String(d.getMinutes()).padStart(2, '0');
    $('.colon', L.el).classList.toggle('breathe', breathe);
    $('.d1', L.el).textContent = d1; $('.d2', L.el).textContent = d2;
  }
}
let lastFx = 0;
function fxLoop(t) {
  requestAnimationFrame(fxLoop);
  if (t - lastFx < 50) return; const dt = Math.min(0.1, (t - lastFx) / 1000); lastFx = t;
  for (const L of lcds) {
    if (!L.host.isConnected) { lcds.delete(L); continue; }
    const c = L.cv.getContext('2d'); c.clearRect(0, 0, 512, 300);
    if (!L.id) continue;
    const e = (S.lib.get(L.id) || devTheme(L.id) || {}).engine, top = VIEW_OF[e] === 'top';
    if (Math.random() < (top ? 0.03 : 0.12)) {
      L.parts.push(top ? { k: 'ring', x: 60 + Math.random() * 400, y: 100 + Math.random() * 180, a: 0 }
        : { k: 'b', x: 80 + Math.random() * 360, y: 300, r: 1 + Math.random() * 2.2, v: 24 + Math.random() * 26, w: Math.random() * 6 });
    }
    while (L.parts.length < 26) L.parts.push({ k: 'p', x: Math.random() * 512, y: 80 + Math.random() * 220, r: .6 + Math.random(), v: 2 + Math.random() * 4, w: Math.random() * 6 });
    L.parts = L.parts.filter(p => {
      if (p.k === 'b') {
        p.y -= p.v * dt; p.w += dt * 3; const x = p.x + Math.sin(p.w) * 2;
        c.beginPath(); c.arc(x, p.y, p.r, 0, 6.3); c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = .7; c.stroke();
        c.fillStyle = 'rgba(255,255,255,.12)'; c.fill();
        return p.y > 70;
      }
      if (p.k === 'ring') {
        p.a += dt * 0.5; const r = 4 + p.a * 30;
        c.beginPath(); c.ellipse(p.x, p.y, r, r * .62, 0, 0, 6.3); c.strokeStyle = `rgba(255,255,255,${.35 * (1 - p.a)})`; c.lineWidth = 1; c.stroke();
        return p.a < 1;
      }
      p.y -= p.v * dt * .3; p.w += dt; p.x += Math.sin(p.w) * .08;
      if (p.y < 75) { p.y = 300; p.x = Math.random() * 512; }
      c.fillStyle = 'rgba(255,255,255,.22)'; c.fillRect(p.x, p.y, p.r, p.r);
      return true;
    });
  }
}
// 단말기 화면 덮개: 받는 중(단말기 화면 아래 알약과 같게) / 수족관 바꾸기 / 다시 시작 / 꺼짐
let devLcd;
function lcdOverlay(kind, a = {}) {
  devLcd.el.classList.toggle('linked', on());     // 위쪽 알람·볼륨 줄 끝 PC 아이콘
  const ov = devLcd.ov; devLcd.top.style.opacity = (kind === 'boot' || kind === 'off') ? 0 : '';
  if (kind === 'rx') {
    // 기기 pc_link_ui.c와 같게: 도는 고리(계속 돎) + 받는 수족관 이름 + "받는 중 N%"(폭 고정·왼쪽 정렬), 짙은 청록 바탕
    const p = a.pct ?? 0;
    if (p >= 100 || a.verify) { lcdOverlay(on() ? 'link' : 'none'); return; }   // 다 받으면 바로 '연결됨'으로(기기와 같게)
    let el = $('.rx:not(.lk)', ov);
    if (!el) { ov.innerHTML = `<div class="rx"><svg class="spin" viewBox="0 0 40 40"><circle cx="20" cy="20" r="18" fill="none" stroke="rgba(255,255,255,.27)" stroke-width="4"/><circle cx="20" cy="20" r="18" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-dasharray="${(2 * Math.PI * 18 * 220 / 360).toFixed(1)} 200"/></svg><b></b><span class="tx"><span class="st"></span> <span class="n"></span>%</span></div>`; el = $('.rx:not(.lk)', ov); }
    const nm = a.name || '';
    $('b', el).textContent = nm; $('b', el).hidden = !nm;
    // 받는 중 / 숫자(세 자리 폭, 오른쪽 맞춤) / % — 숫자가 바뀌어도 %는 같은 자리(기기와 같게)
    $('.st', el).textContent = `${nm ? '' : '수족관 '}받는 중`;
    $('.n', el).textContent = Math.floor(p);
  } else if (kind === 'link') {
    // PC와 연결된 동안 계속(기기 pc_link_ui.c, 데모 link-indicator-v1 B)
    if (!$('.rx.lk', ov)) ov.innerHTML = `<div class="rx lk">${TOP_IC.pc}<span>PC와 연결됨</span></div>`;
  } else if (kind === 'boot') {
    ov.innerHTML = `<div class="boot"><b>HANNA</b><span>AQUARIUM CLOCK</span></div>`;
  } else if (kind === 'switch') {
    ov.innerHTML = `<div class="dim show"></div><div class="center"><div class="bigring"></div><div class="t">${esc(a.name)}</div></div>`;
  } else if (kind === 'off') {
    ov.innerHTML = `<div class="off"><svg viewBox="0 0 24 24">${ICON.unplug}</svg></div>`;
  } else ov.innerHTML = '';
}

/* ── 머리: 연결 상태 ─────────────────────────────────── */
function renderConn() {
  const el = $('#conn');
  // 시간 맞추기 단추(2026-12-14): 연결 단추 왼쪽, 연결된 동안만 누를 수 있음
  const t = S.time || {};
  const tTitle = !on() ? '단말기를 연결하면 단말기 시간을 이 PC 시간으로 맞출 수 있습니다'
    : t.old ? '단말기 소프트웨어를 업데이트하면 쓸 수 있습니다'
    : t.at ? `단말기 시간을 이 PC 시간으로 맞춥니다 (마지막: ${clockText(t.at)})` : '단말기 시간을 이 PC 시간으로 맞춥니다';
  const tb = `<button class="btn sm ghost timebtn" data-act="synctime" title="${tTitle}"${on() && !t.busy && !t.old ? '' : ' disabled'}>${t.busy ? '<span class="spin"></span>' : ic('clock')}시간 맞추기</button>`;
  el.innerHTML = tb;
  if (on()) el.innerHTML += `<span class="connpill"><span class="dot"></span><b>단말기 연결됨</b></span>`;
  else if (S.conn === 'connecting') el.innerHTML += `<span class="connpill"><span class="spin"></span>단말기 정보 읽는 중…</span>`;
  else if (S.conn === 'reboot') el.innerHTML += `<span class="connpill"><span class="spin"></span>단말기 다시 연결 중…</span>`;
  else el.innerHTML += `<button class="btn primary" data-act="connect">${ic('usb')}단말기 연결</button>`;
}
const clockText = d => d.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit', second: '2-digit' });
function diffText(s) {
  const a = Math.abs(s), h = Math.floor(a / 3600), m = Math.floor(a % 3600 / 60), sec = a % 60;
  const t = h ? `${h}시간${m ? ` ${m}분` : ''}` : m ? `${m}분${sec ? ` ${sec}초` : ''}` : `${sec}초`;
  return `단말기가 ${t} ${s > 0 ? '빨랐음' : '늦었음'}`;
}
/*
 * 시간 맞추기(2026-12-14 사용자): 연결되면 저절로(auto), 머리의 '시간 맞추기' 단추로 다시.
 * PC 시각을 초가 바뀌는 순간에 보내 1초 안으로 맞춘다. 저절로 맞출 때는 2초 넘게 달랐을 때만 알린다.
 */
async function syncTime(auto) {
  if (!on() || !link || (S.time && S.time.busy)) return;
  if (busy()) { if (!auto) toast('주고받는 중입니다. 끝난 뒤 다시 눌러 주세요.', 'info'); return; }
  const l = link;
  S.time = { ...(S.time || {}), busy: true }; renderConn();
  try {
    await new Promise(r => setTimeout(r, 1000 - (Date.now() % 1000)));
    if (link !== l) return;
    const d = new Date();
    const r = await l.setTime({ y: d.getFullYear(), mo: d.getMonth() + 1, d: d.getDate(), h: d.getHours(), mi: d.getMinutes(), s: d.getSeconds() });
    S.time = { at: d, diff: r.diff };
    const off = typeof r.diff === 'number' ? Math.abs(r.diff) : 0;
    if (!auto) toast(`단말기 시간을 PC 시간(${clockText(d)})으로 맞췄습니다.${off >= 1 ? ` ${diffText(r.diff)}.` : ''}`);
    else if (off >= 2) toast(`단말기 시간을 PC 시간에 맞췄습니다. ${diffText(r.diff)}.`, 'info');
  } catch (e) {
    if (e.code === 'unknown_cmd') {
      S.time = { old: true };
      if (!auto) toast('이 단말기 소프트웨어는 시간 맞추기를 하지 못합니다. 단말기 소프트웨어를 업데이트해 주세요.', 'err');
    } else {
      S.time = { ...(S.time || {}), busy: false };
      if (e.code !== 'disconnected') toast(`단말기 시간을 맞추지 못했습니다. ${e.code === 'bad_time' ? 'PC의 날짜·시간 설정을 확인해 주세요' : errText(e)}`, 'err', ['다시 맞추기', () => syncTime(false)]);
    }
  } finally {
    if (S.time) S.time.busy = false;
    renderConn();
  }
}

/* ── 보관함 ─────────────────────────────────────────── */
// 보내는 중인 수족관이 쓸 자리·칸도 미리 뺀다(다른 카드의 '넣을 수 있음'이 잠깐 틀리지 않게)
const sending = () => S.job && S.job.kind === 'theme' && ['send', 'verify'].includes(S.job.stage) && S.lib.get(S.job.id);
function devFree() { return S.dev ? S.dev.free - (sending() ? needOf(S.lib.get(S.job.id)) - RESERVE : 0) : 0; }
function fitOf(id) {
  const t = S.lib.get(id), full = slots().length + (sending() ? 1 : 0) >= MAX_SLOTS, need = needOf(t) - devFree();
  return { full, need, ok: !full && need <= 0 };
}
function fwShort(id) {
  const t = S.lib.get(id);
  return on() && (vnum(t.min_fw) > vnum(S.dev.fw) || !S.dev.engines.includes(t.engine));
}
function cardStatus(id) {
  const j = S.job;
  if (j && j.id === id && j.kind === 'theme') {
    if (j.stage === 'error') return `<span class="badge err">${ic('alert')}보내지 못함</span>`;
    return `<span class="badge prog"><span class="spin"></span><span data-jtext>${jobText()}</span></span>`;
  }
  if (!on()) return '';
  if (devOld(id)) return `<span class="badge warn">${ic('refresh')}단말기에 예전 판</span>`;
  if (slots().includes(id)) return `<span class="badge on">${ic('check')}단말기에 있음${S.dev.cur === id ? ' · 지금 화면' : ''}</span>`;
  const f = fitOf(id), fw = fwShort(id) ? `<span class="badge warn">업데이트 필요</span>` : '';
  if (f.ok) return `<span class="badge can">${ic('up')}단말기에 넣을 수 있음</span>${fw}`;
  return `<span class="badge mute">${f.full ? `칸이 다 참(${MAX_SLOTS}/${MAX_SLOTS})` : `자리 부족 · ${mb(f.need)} 더 필요`}</span>${fw}`;
}
function cardAction(id) {
  if (!on() || (S.job && S.job.id === id)) return '';
  if (devOld(id)) return `<button class="btn sm glass" data-act="update" data-id="${id}">${ic('refresh')}새 판으로 바꾸기</button>`;
  if (slots().includes(id)) return S.dev.cur === id ? '' : `<button class="btn sm glass" data-act="view" data-id="${id}">${ic('play')}지금 보기</button>`;
  return `<button class="btn sm glass" data-act="send" data-id="${id}">${ic('up')}단말기로 보내기</button>`;
}
function renderLib() {
  const all = [...S.lib.values()];
  const miss = BASE_IDS.filter(k => !S.lib.has(k));
  const can = on() ? all.filter(t => !slots().includes(t.id) && fitOf(t.id).ok && !fwShort(t.id)).length : -1;
  $('#libSum').textContent = `수족관 ${all.length}개 · ${mb(all.reduce((a, t) => a + t.bytes, 0))} · 이 PC에 보관` +
    (can >= 0 ? ` · 지금 단말기에 넣을 수 있는 것 ${can}개` : '');
  let list = all.filter(t => !S.q || t.name.includes(S.q.trim()));
  if (S.sort === 'recent') list.sort((a, b) => b.added - a.added);
  if (S.sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  if (S.sort === 'size') list.sort((a, b) => b.bytes - a.bytes);
  $('#grid').innerHTML = list.map(t => { const nw = newOf(t.id); return `<article class="card" draggable="true" data-id="${t.id}" tabindex="0">
      <div class="thumb">${t.img || t.card ? `<img src="${t.img || t.card}" alt="" draggable="false">` : ''}${nw ? '<span class="newpill">새로워짐</span>' : ''}<div class="thumb-act">${cardAction(t.id)}</div></div>
      <div class="cbody"><div class="cname">${esc(t.name)}${t.base ? '<span class="tag base">기본</span>' : ''}</div>
      <div class="cmeta num">${mb(t.bytes)} · ${VIEW[VIEW_OF[t.engine]] || ''}</div>
      ${nw && nw.note ? `<div class="cnote" title="${esc(nw.note)}"><b>${revDay(nw.rev)}</b>${esc(nw.note)}</div>` : ''}
      <div class="cstat">${cardStatus(t.id)}</div></div></article>`; }).join('') +
    (S.q && !list.length ? `<div class="empty-note">‘${esc(S.q)}’ 이름의 수족관이 없습니다.</div>` : '') +
    `<div class="addtile" data-act="add">${ic('down')}<b>수족관 파일을 여기에 놓기</b><span>.aqua 파일을 끌어다 놓거나 눌러서 고르세요</span></div>` +
    (miss.length ? `<div class="addtile" data-act="restore">${ic('refresh')}<b>기본 수족관 되살리기</b><span>${miss.map(k => ({ planted: '수초 수조', reef: '산호초 바다', koi: '비단잉어 연못', clear: '맑은 수초 수조' })[k]).join(' · ')}</span></div>` : '');
}

/* ── 단말기 패널 ─────────────────────────────────────── */
function jobText() {
  const j = S.job; if (!j) return '';
  const p = Math.floor(j.pct || 0);
  switch (j.stage) {
    case 'del': return '지우는 중…';
    case 'switch': return '화면 바꾸는 중…';
    case 'reboot': return '단말기 다시 시작 중…';
    case 'send': {
      const left = j.rate > 0 ? Math.max(1, Math.ceil((j.total - j.sent) / j.rate)) : 0;
      return `보내는 중 ${p}%${left ? ` · 약 ${left}초` : ''}`;
    }
    case 'verify': return '단말기에서 확인 중…';
    case 'error': return j.err || '보내지 못했습니다';
    default: return '준비 중…';
  }
}
function storageBar() {
  const j = S.job, area = S.dev.free + S.dev.themes.reduce((a, t) => a + t.bytes, 0);
  let segs = '', leg = '';
  for (const t of S.dev.themes) {
    const out = j && j.kind === 'del' && j.id === t.theme;
    segs += `<i class="${out ? 'out' : ''}" style="width:${t.bytes / area * 100}%;background:${colorOf(t.theme)}" title="${esc(t.name)} ${mb(t.bytes)}"></i>`;
    leg += `<span><i style="background:${colorOf(t.theme)}"></i>${esc(t.name)} <span class="num">${mb(t.bytes)}</span></span>`;
  }
  if (j && j.kind === 'theme' && ['send', 'verify'].includes(j.stage)) {
    const w = (j.total || 0) * (j.stage === 'verify' ? 100 : j.pct) / 100 / area * 100;
    segs += `<i class="in" data-jbar-seg style="width:${w}%;background-color:${colorOf(j.id)}"></i>`;
  }
  leg += `<span><i class="fr"></i>남은 자리</span>`;
  return { segs, leg, area };
}
function slotHtml(t, i) {
  const id = t.theme, cur = S.dev.cur === id, j = S.job;
  const del = j && j.kind === 'del' && j.id === id;
  const last = S.dev.themes.length <= 1, img = imgOf(id);
  return `<div class="slot ${cur ? 'cur' : ''} ${del ? 'job leaving' : ''}" data-slot="${id}">
    <div class="sthumb">${img ? `<img src="${img}" alt="">` : ''}${del ? '<div class="ring"><span class="spin"></span></div>' : ''}</div>
    <div class="sinfo"><div class="sname">${esc(t.name)}${cur ? '<span class="tag cur">지금 화면</span>' : ''}</div>
    <div class="smeta num">${del ? '지우는 중…' : `${mb(t.bytes)} · ${i + 1}번 칸`}</div></div>
    <div class="sact">
      ${cur ? '' : `<button class="iconbtn" data-act="view" data-id="${id}" title="단말기에서 지금 보기" ${busy() ? 'disabled' : ''}>${ic('play')}</button>`}
      <button class="iconbtn del" data-act="del" data-id="${id}" title="${last ? '마지막 수족관은 지울 수 없습니다' : '단말기에서 지우기'}" ${last || busy() ? 'disabled' : ''}>${ic('trash')}</button>
    </div></div>`;
}
function jobSlotHtml() {
  const j = S.job, img = imgOf(j.id);
  return `<div class="slot job ${j.stage === 'error' ? 'err' : ''}">
    <div class="sthumb">${img ? `<img src="${img}" alt="">` : ''}<div class="ring">${j.stage === 'error' ? '' : '<span class="spin"></span>'}</div><div class="sprog"><i data-jbar style="width:${j.pct || 0}%"></i></div></div>
    <div class="sinfo"><div class="sname">${esc(nameOf(j.id))}</div><div class="smeta" data-jtext>${jobText()}</div></div>
    <div class="sact">${j.stage === 'error'
      ? `<button class="btn sm" data-act="retry">다시 보내기</button><button class="iconbtn" data-act="dismiss" title="닫기">${ic('x')}</button>`
      : ''}</div></div>`;
}
function renderDev() {
  $('#devTitle').innerHTML = `<div><div class="eyebrow">단말기</div><div class="dname">HANNA 수족관 시계</div></div>
    ${on() ? `<button class="btn ghost sm" data-act="disconnect">연결 끊기</button>` : ''}`;
  if (!on()) {
    if (S.conn === 'off') lcdOverlay('off');
    const noSerial = !('serial' in navigator) && !BRIDGE;
    $('#devHead').innerHTML = S.conn === 'off' ? `<div class="offcard">
      <h3>단말기가 연결되지 않았습니다</h3>
      <p>${noSerial ? '이 브라우저는 단말기 연결을 지원하지 않습니다.<br>Chrome이나 Edge로 열어 주세요.' : '단말기를 USB 케이블로 PC에 연결한 뒤<br>아래 단추를 눌러 주세요.'}</p>
      ${noSerial ? '' : `<button class="btn primary" data-act="connect">${ic('usb')}단말기 연결</button>`}
      <div class="fine">Chrome이나 Edge에서 열어 주세요 · 따로 설치할 것 없음</div></div>`
      : `<div class="offcard"><span class="spin"></span><p>${S.conn === 'reboot' ? '단말기가 다시 시작하는 중입니다' : '단말기 정보 읽는 중…'}</p></div>`;
    $('#devBody').innerHTML = '';
    return;
  }
  const { segs, leg, area } = storageBar();
  // 보내는 동안 단말기 화면 바로 아래에 진한 색 진행 막대(2026-12-08 사용자: 옅은 색은 잘 안 보였다)
  const sj = S.job && S.job.kind === 'theme' && ['send', 'verify'].includes(S.job.stage) ? S.job : null;
  const sendCard = sj ? `<div class="sendcard"><div class="sc-top"><span class="spin"></span><b>${esc(nameOf(sj.id))}</b><span class="sc-t num" data-jtext>${jobText()}</span></div>
    <div class="sc-bar"><i data-jbar style="width:${sj.stage === 'verify' ? 100 : sj.pct || 0}%"></i></div></div>` : '';
  $('#devHead').innerHTML = `${sendCard}<div class="group">
    <div class="row"><span class="k">소프트웨어</span><span class="v num">${esc(S.dev.fw)}</span></div>
    <div class="row col"><div class="rowtop"><span class="k">저장 공간</span><span class="v num"><b>${mb(Math.max(0, devFree() - RESERVE))}</b> 남음 / ${mb(area)}</span></div>
      <div class="sbar" id="sbar">${segs}</div><div class="legend">${leg}</div></div>
  </div>`;
  const n = S.dev.themes.length;
  let html = S.dev.themes.map(slotHtml).join('');
  let shown = n;
  if (S.job && S.job.kind === 'theme' && !slots().includes(S.job.id)) { html += jobSlotHtml(); shown++; }
  for (let i = shown; i < MAX_SLOTS; i++) html += `<div class="slot empty">빈 칸 · 보관함에서 끌어다 놓기</div>`;
  $('#devBody').innerHTML = `<div class="slots-head"><b>들어 있는 수족관</b><span class="num">${n} / ${MAX_SLOTS}칸</span></div>
    <div class="slots">${html}</div>${S.dev.settings ? `<div class="fine" style="margin-top:10px">단말기에서 설정 창이 열려 있으면 지우기·바꾸기를 할 수 없습니다.</div>` : ''}`;
  if (devLcd.id !== S.dev.cur && !(S.job && S.job.stage === 'switch')) devLcd.set(S.dev.cur);
  if (!S.job || !['send', 'verify', 'reboot', 'switch'].includes(S.job.stage)) lcdOverlay('link');
}
function renderAll() { renderConn(); renderLib(); renderDev(); }
function renderProg() {
  const j = S.job; if (!j) return;
  $$('[data-jtext]').forEach(e => { e.textContent = jobText(); });
  $$('[data-jbar]').forEach(e => { e.style.width = `${j.pct}%`; });
  const seg = $('[data-jbar-seg]');
  if (seg && S.dev) seg.style.width = `${(j.total || 0) * j.pct / 100 / storageBar().area * 100}%`;
  if (j.stage === 'send') lcdOverlay('rx', { pct: j.pct, name: S.lib.get(j.id)?.name });
}

/* ── 창 ─────────────────────────────────────────────── */
let sheetLock = false;
function openSheet(html, cls = '', lock = false) {
  sheetLock = lock;
  $('#layer').innerHTML = `<div class="scrim"><div class="sheet ${cls}" role="dialog" aria-modal="true" style="position:relative">${html}</div></div>`;
  $('.scrim').addEventListener('mousedown', e => { if (e.target.classList.contains('scrim') && !sheetLock) closeSheet(); });
  return $('.sheet');
}
function closeSheet() {
  const s = $('.scrim'); if (!s) return; sheetLock = false;
  s.classList.add('closing'); setTimeout(() => { if (s.isConnected) s.remove(); }, 160);
}
function toast(msg, kind = 'ok', action) {
  const el = document.createElement('div'); el.className = `toast ${kind}`;
  el.innerHTML = `${ic(kind === 'err' ? 'alert' : kind === 'info' ? 'info' : 'checkc')}<span>${msg}</span>${action ? `<button>${action[0]}</button>` : ''}`;
  if (action) $('button', el).onclick = () => { action[1](); el.remove(); };
  $('#toasts').append(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 200); }, action ? 6000 : 3800);
}
// 단말기가 돌려준 문제를 쉬운 말로
function errText(e) {
  const c = e && e.code;
  return {
    space: '단말기에 자리가 모자랍니다',
    full: `단말기의 ${MAX_SLOTS}칸이 모두 찼습니다`,
    exists: '이미 단말기에 있습니다',
    crc: '보관함의 파일이 상했습니다. 수족관 파일을 다시 넣어 주세요',
    invalid: '단말기가 이 수족관 파일을 읽지 못했습니다',
    missing: '수족관 파일에 빠진 그림이 있습니다',
    current: '지금 화면에 나오는 수족관입니다',
    last: '마지막 수족관은 지울 수 없습니다',
    settings: '단말기에서 설정 창을 닫아 주세요',
    not_found: '단말기에 없는 수족관입니다',
    timeout: '단말기가 답하지 않습니다',
    disconnected: '연결이 끊겼습니다',
    io: '단말기 저장 공간에 쓰지 못했습니다',
  }[c] || `문제가 생겼습니다(${esc(c || e)})`;
}

/* 자세히 */
function openDetail(id) {
  const t = S.lib.get(id); if (!t) return;
  const o = on(), inDev = o && slots().includes(id), needFw = fwShort(id);
  const c = COMMON[t.engine] || COMMON.planted;
  let act;
  if (!o) act = `<button class="btn" data-act="connect">${ic('usb')}단말기 연결</button>`;
  else if (devOld(id)) act = `<span class="badge warn">${ic('refresh')}단말기에 예전 판</span><button class="btn primary" data-act="update" data-id="${id}">${ic('refresh')}새 판으로 바꾸기</button>`;
  else if (inDev) act = S.dev.cur === id ? `<span class="badge on">${ic('check')}단말기에 있음 · 지금 화면</span>`
    : `<span class="badge on">${ic('check')}단말기에 있음</span><button class="btn primary" data-act="view" data-id="${id}">${ic('play')}지금 보기</button>`;
  else act = `<button class="btn primary" data-act="send" data-id="${id}">${ic('up')}단말기로 보내기</button>`;
  const added = new Date(t.added), nw = newOf(id);
  openSheet(`
    <div class="dt-prev"><div class="lcdbox" id="dtLcd"></div></div>
    <div class="dt-title"><div><h2>${esc(t.name)}</h2><p>${esc(t.desc)}</p>${nw && nw.note ? `<p class="dt-new"><span class="newpill in">새로워짐</span><b>${revDay(nw.rev)}</b>${esc(nw.note)}</p>` : ''}</div><div class="dt-actions">${act}<button class="iconbtn" data-act="close" title="닫기">${ic('x')}</button></div></div>
    <div class="dt-main">
      <div>
        <div class="dt-sec"><h3>모든 수족관에 있는 볼거리</h3>
          <div class="fx"><div class="fk">먹이 주기</div><div>${esc(c.feed)}</div>
          <div class="fk">정각</div><div>${esc(c.hour)}</div>
          <div class="fk">기포 볼거리</div><div>${esc(c.bubble)} · 1~3분마다</div>
          <div class="fk">배경 움직임</div><div>${esc(c.motion)}</div>
          <div class="fk">낮과 밤</div><div>방이 어두워지면 밤 수족관 · 밤에는 기포·정각 소리 쉼</div></div></div>
      </div>
      <div>
        <div class="facts">
          <div><span class="fk">크기</span><span class="fv">${mb(t.bytes)}</span></div>
          <div><span class="fk">보는 방향</span><span class="fv">${VIEW[VIEW_OF[t.engine]] || '-'}</span></div>
          <div><span class="fk">단말기 소프트웨어</span><span class="fv ${needFw ? 'warn' : ''}">${needFw ? '업데이트 필요' : o ? '지금 그대로 쓸 수 있음' : `${esc(t.min_fw || '-')} 이상`}</span></div>
          <div><span class="fk">보관함에 넣은 날</span><span class="fv">${added.getMonth() + 1}월 ${added.getDate()}일</span></div>
          <div><span class="fk">구분</span><span class="fv">${t.base ? '기본 수족관' : '추가한 수족관'}</span></div>
          <div><span class="fk">파일 이름</span><span class="fv">${esc(t.file)}</span></div>
        </div>
      </div>
    </div>
    <div class="dt-foot"><span class="fine">미리보기의 움직임은 흉내입니다. 실제 움직임은 단말기에서 보세요.</span>
      <button class="btn ghost sm danger-text" data-act="unlib" data-id="${id}" ${inDev || (S.job && S.job.id === id) ? 'disabled title="단말기에 있는 동안은 뺄 수 없습니다"' : ''}>보관함에서 빼기</button></div>`, 'wide');
  makeLcd($('#dtLcd'), id); tickClock();
}

/* ── 보내기 ─────────────────────────────────────────── */
function askSend(id) {
  if (!on()) { connectFlow(); return; }
  if (busy()) { toast('지금 단말기와 주고받는 중입니다. 끝난 뒤에 다시 눌러 주세요.', 'info'); return; }
  if (S.job && S.job.stage === 'error') S.job = null;
  const t = S.lib.get(id);
  if (slots().includes(id)) { toast(`${q(t.name, '은/는')} 이미 단말기에 있습니다.`, 'info'); return; }
  if (fwShort(id)) {
    openSheet(`<div class="sh-head"><span class="sh-icon">${ic('chip')}</span>
      <div><h2>단말기 소프트웨어 업데이트가 필요합니다</h2>
      <p>${q(t.name, '은/는')} 소프트웨어 ${esc(t.min_fw)} 이상에서 움직입니다. 지금 단말기는 ${esc(S.dev.fw)}입니다.
      소프트웨어 업데이트는 곧 이 앱에서 할 수 있게 됩니다.</p></div></div>
      <div class="sh-foot"><button class="btn primary" data-act="close">확인</button></div>`, 'mid');
    return;
  }
  const full = slots().length >= MAX_SLOTS, short = needOf(t) > devFree();
  if (!full && !short) { openConfirm(id); return; }
  openPrep(id, full, short);
}
// 자리가 모자라면 지울 수족관을 사용자가 직접 고른다(미리 체크하지 않음, 모자란 양만 알림)
// replace(새 판으로 바꾸기): 그 수족관의 예전 판은 늘 지우고(고르기에서 빠짐), 그만큼 자리를 더해 센다
function openPrep(id, full, short, replace) {
  const t = S.lib.get(id), sel = new Set(), own = replace ? devTheme(id).bytes : 0;
  const why = full ? `단말기의 ${MAX_SLOTS}칸이 모두 찼습니다`
    : `${mb(needOf(t) - RESERVE)}가 필요한데 ${replace ? '예전 판을 지워도 ' : ''}${mb(Math.max(0, devFree() + own - RESERVE))}만 남습니다`;
  const sh = openSheet(`
    <div class="sh-head"><span class="sh-icon warn">${ic('alert')}</span>
      <div><h2>${full ? '단말기 칸이 다 찼습니다' : '단말기에 자리가 모자랍니다'}</h2>
      <p>${q(t.name, '을/를')} ${replace ? '새 판으로 바꾸려면' : '보내려면'}: ${why}.</p></div></div>
    <div class="sh-body"><div class="box"><h4>${ic('trash')}단말기에서 지울 수족관</h4>
        <p>지울 것을 골라 주세요. 보관함에 있는 수족관은 언제든 다시 보낼 수 있습니다.</p>
        <div class="pick" id="pick"></div><div class="minibar" id="pmini"></div><div class="tally" id="tally"></div></div></div>
    <div class="sh-foot"><button class="btn" data-act="close">취소</button><button class="btn primary" id="go"></button></div>`, 'mid');
  const area = storageBar().area;
  const draw = () => {
    const themes = S.dev.themes.filter(d => !replace || d.theme !== id);
    $('#pick', sh).innerHTML = themes.map(d => `<label class="${sel.has(d.theme) ? 'on' : ''}">
      <input type="checkbox" value="${d.theme}" ${sel.has(d.theme) ? 'checked' : ''}>
      ${imgOf(d.theme) ? `<img src="${imgOf(d.theme)}" alt="">` : '<span class="pimg"></span>'}<span class="pn">${esc(d.name)}${S.dev.cur === d.theme ? '<span class="tag cur">지금 화면</span>' : ''}${S.lib.has(d.theme) ? '' : '<span class="tag">보관함에 없음</span>'}</span>
      <span class="ps">${mb(d.bytes)}</span></label>`).join('');
    const gain = themes.filter(d => sel.has(d.theme)).reduce((a, d) => a + d.bytes, 0), after = devFree() + own + gain;
    const slotsOk = replace || themes.length - sel.size < MAX_SLOTS, spaceOk = after >= needOf(t), keepOne = sel.size < themes.length;
    const ok = slotsOk && spaceOk && keepOne;
    $('#pmini', sh).innerHTML = themes.filter(d => !sel.has(d.theme)).map(d => `<i style="width:${d.bytes / area * 100}%;background:${colorOf(d.theme)}"></i>`).join('') +
      `<i style="width:${Math.min(t.bytes, after) / area * 100}%;background:${colorOf(id)};opacity:${ok ? 1 : .35}"></i>`;
    const alt = themes.find(d => !sel.has(d.theme));
    $('#tally', sh).innerHTML = `<span>지우면 <b class="num">${mb(Math.max(0, after - RESERVE))}</b> 남음 · 필요 <b class="num">${mb(needOf(t) - RESERVE)}</b></span>` +
      (ok ? `<span class="okc">${ic('check')}보낼 수 있음</span>` : `<span class="noc">${!keepOne ? '하나는 남겨야 합니다' : !slotsOk ? '칸을 하나 비워야 합니다' : `${mb(needOf(t) - after)} 더 비워야 합니다`}</span>`) +
      (sel.has(S.dev.cur) && alt ? `<div style="flex-basis:100%;margin-top:8px;font-size:12px;color:var(--sub)">지금 화면의 수족관을 지우면 먼저 ${q(alt.name, '으로/로')} 바꾼 뒤 지웁니다.</div>` : '');
    $('#go', sh).disabled = !ok;
    $('#go', sh).textContent = !sel.size ? '지울 수족관을 골라 주세요' : `${sel.size}개 지우고 ${replace ? '새 판으로 바꾸기' : '보내기'}`;
  };
  draw();
  sh.addEventListener('change', e => { if (e.target.type === 'checkbox') { e.target.checked ? sel.add(e.target.value) : sel.delete(e.target.value); draw(); } });
  $('#go', sh).onclick = () => { closeSheet(); replace ? runReplace(id, [...sel]) : runSend(id, [...sel]); };
}
// 문제가 없어도 보내기 전에 한 번 확인(2026-12-07 사용자)
function openConfirm(id) {
  const t = S.lib.get(id), slot = slots().length + 1, secs = Math.ceil(t.bytes / (300 * 1024)) + 2;
  const sh = openSheet(`
    <div class="sh-head"><span class="sh-icon">${ic('up')}</span>
      <div><h2>${q(t.name, '을/를')} 단말기로 보낼까요?</h2>
      <p>보내는 동안에도 단말기의 수족관은 그대로 움직입니다. 다 받으면 단말기가 확인한 뒤 목록에 넣습니다.</p></div></div>
    <div class="sh-body"><div class="cf">
      ${t.img || t.card ? `<img src="${t.img || t.card}" alt="">` : ''}
      <div class="facts">
        <div><span class="fk">크기</span><span class="fv">${mb(t.bytes)}</span></div>
        <div><span class="fk">들어갈 칸</span><span class="fv">${slot}번 칸 (${slot} / ${MAX_SLOTS})</span></div>
        <div><span class="fk">보낸 뒤 남는 자리</span><span class="fv">${mb(Math.max(0, devFree() - needOf(t)))}</span></div>
        <div><span class="fk">소프트웨어</span><span class="fv">${esc(S.dev.fw)} · 맞음</span></div>
        <div><span class="fk">걸리는 시간</span><span class="fv">약 ${secs}초</span></div>
      </div></div></div>
    <div class="sh-foot"><button class="btn" data-act="close">취소</button><button class="btn primary" id="go">${ic('up')}보내기</button></div>`, 'mid');
  $('#go', sh).onclick = () => { closeSheet(); runSend(id, []); };
}
async function refreshDev() {
  const info = await link.info();
  S.dev.themes = info.themes.filter(t => t.shown !== false);
  S.dev.cur = info.current; S.dev.free = info.fs_free; S.dev.settings = info.settings;
  if (Object.keys(PREF.get('baseNew', {})).length) PREF.set('baseNew', {});    // 단말기와 맞춰 봄: 이제 '새로워짐'은 단말기 판으로만
  for (const t of S.dev.themes) {
    if (!S.lib.has(t.theme) && !S.devImg.has(t.theme)) {
      try { const c = await link.card(t.theme); S.devImg.set(t.theme, await cardUrl(c.data, c.w, c.h)); } catch (e) { S.devImg.set(t.theme, ''); }
    }
  }
}
// 단말기에서 그 수족관으로 바꾸고(어두워지기 → 이름 → 떠오르기, 약 3초) 화면 흉내도 같이
async function switchTo(id) {
  lcdOverlay('switch', { name: nameOf(id) });
  await link.show(id);
  S.dev.cur = id;
  await sleep(1300);
  devLcd.set(id);
  await sleep(300);
  $$('*', devLcd.ov).forEach(e => { e.style.opacity = 0; });
  await sleep(500);
  lcdOverlay(on() ? 'link' : 'none');
}
async function runDelete(id, quiet) {
  S.job = { kind: 'del', id, stage: 'del', pct: 0 }; renderAll();
  try {
    if (S.dev.cur === id) {
      const other = S.dev.themes.find(t => t.theme !== id && !(S.pendingDel || []).includes(t.theme)) || S.dev.themes.find(t => t.theme !== id);
      S.job.stage = 'switch'; renderAll();
      await switchTo(other.theme);
      S.job.stage = 'del'; renderAll();
    }
    await link.remove(id);
    await refreshDev();
    S.job = null; renderAll();
    if (!quiet) toast(`${q(nameOf(id), '을/를')} 단말기에서 지웠습니다.${S.lib.has(id) ? ' 보관함에는 남아 있습니다.' : ''}`);
    return true;
  } catch (e) {
    S.job = null; renderAll();
    toast(`지우지 못했습니다: ${errText(e)}`, 'err');
    return false;
  }
}
async function runSend(id, deletes, quiet) {
  const t = S.lib.get(id);
  S.pendingDel = deletes;
  for (const d of deletes) { if (!await runDelete(d, true)) { S.pendingDel = null; return false; } }
  S.pendingDel = null;
  const total = t.bytes;
  S.job = { kind: 'theme', id, stage: 'send', pct: 0, total, sent: 0, rate: 0 }; renderAll(); renderProg();
  const j = S.job, t0 = performance.now();
  let lastDraw = 0;
  try {
    const label = await nameLabel(t.name);
    const hist = [];      // 최근 4초 속도로 남은 시간을 센다(처음부터의 평균은 느려지는 것을 늦게 따라갔다, 2026-12-08)
    await link.sendTheme(t.pkg, (sent) => {
      j.sent = sent; j.pct = sent / total * 100;
      const now = performance.now(); hist.push([now, sent]);
      while (hist.length > 2 && now - hist[0][0] > 4000) hist.shift();
      if (now - t0 > 1500 && now - hist[0][0] > 500) j.rate = (sent - hist[0][1]) / ((now - hist[0][0]) / 1000);
      if (performance.now() - lastDraw > 120 || sent === total) { lastDraw = performance.now(); renderProg(); }
      if (sent === total) { j.stage = 'verify'; renderAll(); lcdOverlay('link'); }
    }, label);
    await refreshDev();
    S.job = null; clearNew(id); renderAll();
    if (!quiet) toast(`${q(t.name, '이/가')} 단말기에 들어갔습니다.`, 'ok', ['지금 보기', () => askView(id)]);
    return true;
  } catch (e) {
    console.warn('send failed', e);
    j.stage = 'error'; j.err = e.code === 'disconnected' || e.code === 'timeout' ? '연결이 끊겨 보내지 못했습니다. 받던 파일은 단말기가 버립니다.' : errText(e);
    renderAll();
    if (on()) { lcdOverlay('link'); try { await refreshDev(); renderAll(); } catch (e2) { /* 끊김 */ } }
    toast(`보내지 못했습니다: ${errText(e)}. ${deletes.includes(id) ? '예전 판은 지워졌으니 다시 보내 주세요.' : '단말기에 있던 수족관은 그대로입니다.'}`, 'err');
    return false;
  }
}

/*
 * 새 판으로 바꾸기(2026-12-11): 단말기는 같은 이름의 수족관을 덮어쓰지 않으므로 예전 판을 지우고(지금 화면이면 다른 것으로 바꾼 뒤) 새 판을 보낸다.
 * 지금 화면이었으면 다 받은 뒤 다시 그 수족관으로.
 */
function askUpdate(id) {
  if (!on()) { connectFlow(); return; }
  if (busy()) { toast('지금 단말기와 주고받는 중입니다. 끝난 뒤에 다시 눌러 주세요.', 'info'); return; }
  if (S.job && S.job.stage === 'error') S.job = null;
  const t = S.lib.get(id), d = devTheme(id);
  if (!t || !d) return;
  if (fwShort(id)) { askSend(id); return; }        // 소프트웨어 업데이트 안내(보내기와 같은 창)
  if (S.dev.themes.length < 2) {
    toast('단말기에 수족관이 이것 하나라 바꿀 수 없습니다. 다른 수족관을 먼저 넣은 뒤 다시 눌러 주세요.', 'info'); return;
  }
  if (needOf(t) > devFree() + d.bytes) { openPrep(id, false, true, true); return; }
  const nw = newOf(id), cur = S.dev.cur === id, secs = Math.ceil(t.bytes / (300 * 1024)) + 4;
  const sh = openSheet(`
    <div class="sh-head"><span class="sh-icon">${ic('refresh')}</span>
      <div><h2>${q(t.name, '을/를')} 새 판으로 바꿀까요?</h2>
      <p>단말기의 예전 판을 지우고 새 판을 보냅니다.${cur ? ' 지금 화면이라 잠깐 다른 수족관으로 바꿨다가, 다 받으면 다시 돌아옵니다.' : ''}</p></div></div>
    <div class="sh-body"><div class="cf">
      ${t.img || t.card ? `<img src="${t.img || t.card}" alt="">` : ''}
      <div class="facts">
        ${nw && nw.note ? `<div><span class="fk">바뀐 것</span><span class="fv">${esc(nw.note)}</span></div>` : ''}
        <div><span class="fk">크기</span><span class="fv">${mb(d.bytes)} → ${mb(t.bytes)}</span></div>
        <div><span class="fk">걸리는 시간</span><span class="fv">약 ${secs}초</span></div>
      </div></div></div>
    <div class="sh-foot"><button class="btn" data-act="close">취소</button><button class="btn primary" id="go">${ic('refresh')}바꾸기</button></div>`, 'mid');
  $('#go', sh).onclick = () => { closeSheet(); runReplace(id, []); };
}
// others: 자리가 모자라 같이 지울 다른 수족관
async function runReplace(id, others) {
  const t = S.lib.get(id), cur = S.dev.cur === id;
  if (!await runSend(id, [...others, id], true)) return;
  if (cur) await askView(id);
  toast(`${q(t.name, '이/가')} 새 판으로 바뀌었습니다.`, 'ok', cur ? null : ['지금 보기', () => askView(id)]);
}
/*
 * 받는 수족관 이름 그림(단말기 화면 아래 알약용, 2026-12-08): 흰 글자 투명도(A8) → zlib → base64.
 * 기기 글꼴(ui_link28s)에는 몇 글자만 있어 이름은 PC가 같은 글꼴(프리텐다드 SemiBold 28)로 그려 보낸다.
 * 높이 34, 기준선 27 = 기기 글자 줄(26, 기준선 아래 3)을 가운데 맞춘 것과 같은 자리.
 */
async function nameLabel(name) {
  try {
    const font = '600 28px Pretendard, "Malgun Gothic", sans-serif';
    await document.fonts.load(font, name);
    const c = document.createElement('canvas'), g = c.getContext('2d');
    g.font = font;
    let text = name;
    while (text.length > 1 && g.measureText(text).width > 440) text = text.slice(0, -1);
    if (text !== name) text = `${text.slice(0, -1)}…`;
    const w = Math.min(480, Math.ceil(g.measureText(text).width) + 4), h = 34;
    c.width = w; c.height = h;
    g.font = font; g.fillStyle = '#fff'; g.textBaseline = 'alphabetic'; g.fillText(text, 2, 27);
    const px = g.getImageData(0, 0, w, h).data, a8 = new Uint8Array(w * h);
    for (let i = 0; i < a8.length; i++) a8[i] = px[i * 4 + 3];
    const z = new Uint8Array(await new Response(new Blob([a8]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
    return z.length <= 5000 ? { w, h, d: toB64(z) } : null;     // 한 줄 8KB 안에
  } catch (e) { console.warn('name label', e); return null; }
}
async function askView(id) {
  if (!on() || busy() || S.dev.cur === id || !slots().includes(id)) return;
  closeSheet();
  S.job = { kind: 'switch', id, stage: 'switch', pct: 0 }; renderAll();
  try { await switchTo(id); } catch (e) { lcdOverlay(on() ? 'link' : 'none'); toast(`바꾸지 못했습니다: ${errText(e)}`, 'err'); }
  S.job = null;
  try { await refreshDev(); } catch (e) { /* 끊김 */ }
  renderAll();
}

/* ── 삭제 ───────────────────────────────────────────── */
function askDelete(id) {
  if (busy()) return;
  const d = devTheme(id), cur = S.dev.cur === id, others = S.dev.themes.filter(t => t.theme !== id);
  if (!others.length) { toast('마지막 수족관은 지울 수 없습니다.', 'info'); return; }
  if (S.dev.settings) { toast('단말기에서 설정 창을 닫은 뒤에 지울 수 있습니다.', 'info'); return; }
  const after = devFree() + d.bytes;
  const newly = [...S.lib.values()].filter(t => t.id !== id && !slots().includes(t.id) && !fitOf(t.id).ok && !fwShort(t.id) && needOf(t) <= after);
  const sh = openSheet(`
    <div class="sh-head"><span class="sh-icon danger">${ic('trash')}</span>
      <div><h2>${q(d.name, '을/를')} 단말기에서 지울까요?</h2>
      <p>${S.lib.has(id) ? '보관함에는 남아 있어 언제든 다시 보낼 수 있습니다.' : '이 수족관은 보관함에 없습니다. 지우면 다시 넣으려면 수족관 파일이 필요합니다.'} 지우면 <b class="num">${mb(Math.max(0, after - RESERVE))}</b>가 남습니다.</p>
      ${newly.length ? `<p>지우면 보관함의 ${newly.map(n => `‘${esc(n.name)}’`).join(', ')}도 단말기에 넣을 수 있게 됩니다.</p>` : ''}</div></div>
    ${cur ? `<div class="sh-body"><div class="box"><h4>${ic('info')}지금 화면에 나오는 수족관입니다</h4>
      <p>지우기 전에 이 수족관으로 바꿉니다.</p>
      <select class="sel" id="alt" style="margin-top:10px;width:100%">${others.map(s => `<option value="${s.theme}">${esc(s.name)}</option>`).join('')}</select></div></div>` : ''}
    <div class="sh-foot"><button class="btn" data-act="close">취소</button><button class="btn danger" id="go">${cur ? '바꾸고 지우기' : '지우기'}</button></div>`);
  $('#go', sh).onclick = async () => {
    const alt = cur ? $('#alt', sh).value : null; closeSheet();
    if (alt) {
      S.job = { kind: 'switch', id: alt, stage: 'switch' }; renderAll();
      try { await switchTo(alt); } catch (e) { S.job = null; renderAll(); toast(`바꾸지 못했습니다: ${errText(e)}`, 'err'); return; }
      S.job = null;
    }
    runDelete(id);
  };
}

/* ── 보관함에서 빼기 / 기본 수족관 되살리기 ─────────── */
function askUnlib(id) {
  const t = S.lib.get(id);
  const sh = openSheet(`
    <div class="sh-head"><span class="sh-icon danger">${ic('trash')}</span>
      <div><h2>${q(t.name, '을/를')} 보관함에서 뺄까요?</h2>
      <p>${t.base ? '기본 수족관이라 빼도 [기본 수족관 되살리기]로 언제든 다시 넣을 수 있습니다.'
        : `다시 넣으려면 수족관 파일이 필요합니다. 처음 넣은 원래 파일(${esc(t.file)})은 PC에 그대로 있습니다.`}</p></div></div>
    <div class="sh-foot"><button class="btn" data-act="close">취소</button><button class="btn danger" id="go">빼기</button></div>`);
  $('#go', sh).onclick = async () => {
    closeSheet();
    await DB.del(id); S.lib.delete(id);
    if (t.base) PREF.set('removedBase', [...new Set([...PREF.get('removedBase', []), id])]);
    renderLib();
    toast(`${q(t.name, '을/를')} 보관함에서 뺐습니다.`);
  };
}
async function restoreBase() {
  const miss = BASE_IDS.filter(k => !S.lib.has(k)); if (!miss.length) return;
  if (await addBase(miss, false)) {
    renderLib();
    miss.forEach(k => $(`.card[data-id="${k}"]`)?.classList.add('flash'));
    toast(`기본 수족관 ${miss.length}개를 되살렸습니다.`);
  }
}

/* ── 보관함에 넣기(검사) ────────────────────────────── */
async function checkFile(file) {
  const rows = [], add = (a, b, r = 'ok') => rows.push([a, b, r]);
  let pkg = null, rec = null;
  try {
    const data = await file.arrayBuffer();
    pkg = parseAqua(data);
    rec = { id: pkg.id, file: file.name, added: Date.now(), data };
    add('파일 열기', `파일 ${pkg.files.length}개${pkg.preview ? ' · 미리보기 그림' : ''}`);
  } catch (e) {
    add('파일 열기', e instanceof AquaError ? '수족관 파일 형식이 아닙니다.' : '파일을 읽지 못했습니다.', 'no');
    return { rows, pkg: null };
  }
  const t = pkg.theme, size = bytesOf(pkg);
  if (size > THEME_HARD || (!pkg.base && size > THEME_RULE)) add('크기', `${mb(size)} — 한 수족관은 3MB까지입니다.`, 'no');
  else add('크기', `${mb(size)} (한 수족관은 3MB까지)`);
  add('수족관 이름', t.name || '(이름 없음)', t.name ? 'ok' : 'no');
  const known = ['planted', 'reef', 'koi', 'clear'];
  if (!known.includes(t.engine) && !(on() && S.dev.engines.includes(t.engine))) add('움직임', '이 앱이 모르는 종류입니다. 앱을 새로 고쳐 주세요.', 'wa');
  else add('움직임', VIEW[VIEW_OF[t.engine]] || t.engine);
  if (!pkg.files.some(f => f.path === 'theme.json') || !pkg.files.some(f => f.path === (t.card || 'card.argb.z'))) add('그림', '설정 화면 카드 그림이 없습니다.', 'no');
  else add('그림', '설정 화면 카드 그림이 있습니다');
  const bad = verifyAqua(pkg);
  add('파일 손상', bad.length ? `${bad.length}개 파일이 상했습니다.` : '이상 없습니다', bad.length ? 'no' : 'ok');
  if (on()) {
    const need = vnum(t.min_fw) > vnum(S.dev.fw) || !S.dev.engines.includes(t.engine);
    add('단말기 소프트웨어', need ? '업데이트한 뒤에 쓸 수 있습니다' : '지금 그대로 쓸 수 있습니다', need ? 'wa' : 'ok');
  }
  else add('단말기 소프트웨어', `${t.min_fw || '-'} 이상`);
  return { rows, pkg, rec };
}
async function runCheck(file) {
  const sh = openSheet(`
    <div class="sh-head"><span class="sh-icon">${ic('box')}</span>
      <div><h2>${esc(file.name)}</h2><p>보관함에 넣기 전에 파일을 확인합니다.</p></div></div>
    <div class="sh-body"><ul class="checks" id="cl"><li class="run"><span class="st"><span class="spin"></span></span><div><div class="ct">확인 중</div><div class="cd"></div></div></li></ul><div id="res"></div></div>
    <div class="sh-foot" id="cf"><button class="btn" data-act="close">취소</button></div>`, 'mid');
  const { rows, pkg, rec } = await checkFile(file);
  if (!sh.isConnected) return;
  $('#cl', sh).innerHTML = rows.map(([a, b, r]) => `<li class="done ${r}"><span class="st ${r}">${ic(r === 'no' ? 'xc' : r === 'wa' ? 'alert' : 'checkc')}</span><div><div class="ct">${a}</div><div class="cd">${esc(b)}</div></div></li>`).join('');
  const bad = rows.filter(x => x[2] === 'no').length;
  if (bad || !pkg) {
    $('#res', sh).innerHTML = `<div class="result no">${ic('xc')}<div>보관함에 넣지 않았습니다<span>문제 ${bad}개. 수족관을 만든 곳에서 고친 파일을 받아 다시 넣어 주세요.</span></div></div>`;
    $('#cf', sh).innerHTML = `<button class="btn primary" data-act="close">확인</button>`;
    return;
  }
  if (S.lib.has(pkg.id)) {
    $('#res', sh).innerHTML = `<div class="result ok">${ic('info')}<div>이미 보관함에 있습니다<span>같은 ${q(pkg.theme.name, '이/가')} 이미 있어 새로 넣지 않았습니다.</span></div></div>`;
    $('#cf', sh).innerHTML = `<button class="btn primary" data-act="close">확인</button>`;
    return;
  }
  await DB.put(rec); S.lib.set(pkg.id, await entryOf(rec)); renderLib();
  $('#res', sh).innerHTML = `<div class="result ok">${ic('checkc')}<div>보관함에 넣었습니다<span>단말기로 보내려면 카드의 ‘단말기로 보내기’를 누르거나 단말기 칸에 끌어다 놓으세요.</span></div></div>`;
  $('#cf', sh).innerHTML = `<button class="btn" data-act="close">닫기</button>${on() ? `<button class="btn primary" data-act="send" data-id="${pkg.id}">${ic('up')}단말기로 보내기</button>` : ''}`;
  $(`.card[data-id="${pkg.id}"]`)?.classList.add('flash');
}
async function handleFiles(files) {
  for (const f of [...(files || [])]) {
    if (!/\.aqua$/i.test(f.name)) { toast(`${q(f.name, '은/는')} 수족관 파일(.aqua)이 아닙니다.`, 'err'); continue; }
    await runCheck(f);
    if (files.length > 1) await new Promise(r => { const t = setInterval(() => { if (!$('.scrim')) { clearInterval(t); r(); } }, 200); });
  }
}

/* ── 연결(Web Serial) ───────────────────────────────── */
const ESP_VID = 0x303a;
let port = null, link = null, reader = null, writer = null, wantRestart = false;
let readTask = null, closing = Promise.resolve(), lastOpenErr = '';     // 닫기가 끝나기 전에 다시 열지 않게, 마지막 열기 오류(실패 창 '자세히')
// PC 시험(tools/link_host/bridge.mjs): ?bridge=1 이면 단말기 대신 PC 시험 프로그램과 HTTP로 말한다
const BRIDGE = new URLSearchParams(location.search).has('bridge');
async function openBridge() {
  S.conn = 'connecting'; renderAll();
  const es = new EventSource('/rx');
  let chain = Promise.resolve();
  const l = new Link({ write: text => (chain = chain.then(() => fetch('/tx', { method: 'POST', body: text }))), close: async () => es.close() });
  es.onmessage = ev => l.feed(ev.data);
  es.onerror = () => { if (link === l) { es.close(); lostLink(); } };
  link = l; port = null;
  await new Promise(r => { es.onopen = r; });
  try {
    await link.open();
    S.dev = { fw: link.hello.fw, engines: link.hello.engines || [], themes: [], cur: '', free: 0, settings: false };
    await refreshDev();
    S.conn = 'on'; S.time = null; renderAll();
    syncTime(true);
  } catch (e) { S.conn = 'off'; renderAll(); toast(`시험 연결 실패: ${errText(e)}`, 'err'); }
}
/*
 * 단말기 연결(2026-12-08 다시 만듦). 브라우저의 단말기 고르는 창은 모양·자리를 바꿀 수 없어(주소창 아래 왼쪽에 붙음)
 * 앱 가운데에 안내 창을 먼저 띄우고, 고르는 창은 처음 한 번만 쓴다. 한 번 허락한 단말기는 꽂혀 있으면 창 없이 바로 연결.
 */
const grantedPorts = async () => ('serial' in navigator ? (await navigator.serial.getPorts()).filter(p => (p.getInfo().usbVendorId || 0) === ESP_VID) : []);
async function connectFlow() {
  if (BRIDGE) { if (S.conn === 'off') { closeSheet(); await openBridge(); } return; }
  if (S.conn !== 'off') return;
  if (!('serial' in navigator)) { connectSheet('nosupport'); return; }
  const known = await grantedPorts();
  if (known.length) {
    connectSheet('connecting');
    const r = await openPort(known[0]);
    if (r === 'ok') { closeSheet(); toast('단말기에 연결했습니다.'); } else connectSheet(r);
    return;
  }
  connectSheet('guide');
}
const CONNECT_ERR = {
  busy: ['단말기를 열지 못했습니다', '수족관 관리자가 다른 창(탭)이나 다른 브라우저(Chrome·Edge)에도 열려 있거나, 시리얼 모니터 같은 프로그램이 단말기를 쓰고 있습니다. 그 창이나 프로그램을 모두 닫고 다시 연결해 주세요. 그래도 안 되면 케이블을 뺐다가 다시 꽂아 주세요.'],
  nohello: ['단말기가 답하지 않습니다', '단말기가 평소처럼 켜져 있는지(USB 메모리 업데이트 화면이 아닌지) 보고, 케이블을 뺐다가 다시 꽂아 주세요.'],
  notfound: ['단말기를 고르지 않았습니다', '목록이 비어 있었다면 케이블이 충전 전용이 아닌지, 단말기가 켜져 있는지 보고 다시 찾아 주세요.'],
};
function connectSheet(state) {
  const steps = `<ol class="cn-steps">
      <li><i>1</i><div><b>단말기를 켠 채로 USB 케이블을 PC에 꽂습니다</b><span>단말기 뒤쪽 USB 단자를 씁니다. 충전 전용 케이블은 안 됩니다.</span></div></li>
      <li><i>2</i><div><b>‘단말기 찾기’를 누릅니다</b><span>브라우저 위쪽에 작은 창이 열립니다.</span></div></li>
      <li><i>3</i><div><b>‘HANNA Aquarium Clock’을 고르고 ‘연결’을 누릅니다</b><span>처음 한 번만 고르면, 다음부터는 케이블만 꽂아도 저절로 이어집니다.</span></div></li>
    </ol>`;
  const art = `<div class="cn-art" aria-hidden="true"><svg viewBox="0 0 300 92">
      <rect x="18" y="14" width="96" height="62" rx="9" class="a-dev"/><rect x="25" y="21" width="82" height="44" rx="4" class="a-scr"/>
      <path d="M38 50c5-6 13-8 20-4l7-4v14l-7-4c-7 4-15 2-20-4z" class="a-fish"/>
      <path d="M114 45h40c12 0 12 0 24 0h34" class="a-cable"/><circle cx="160" cy="45" r="5" class="a-dot"/>
      <rect x="212" y="18" width="70" height="46" rx="5" class="a-pc"/><path d="M200 70h94l-6 8h-82z" class="a-pc"/>
    </svg></div>`;
  let head, body = '', foot;
  if (state === 'nosupport') {
    head = ['alert', 'warn', '이 브라우저로는 단말기에 연결할 수 없습니다', 'USB 연결은 Chrome이나 Edge에서만 됩니다. 이 주소를 Chrome이나 Edge로 열어 주세요.'];
    foot = `<button class="btn primary" data-act="close">확인</button>`;
  } else if (state === 'guide' || CONNECT_ERR[state]) {
    head = ['usb', '', '단말기 연결', 'USB 케이블로 단말기와 PC를 이어 주세요.'];
    const er = CONNECT_ERR[state];
    body = `${art}${steps}${er ? `<div class="result no">${ic('alert')}<div>${er[0]}<span>${er[1]}</span>${lastOpenErr ? `<small class="cn-detail">자세히: ${esc(lastOpenErr)}</small>` : ''}</div></div>` : ''}`;
    foot = `<button class="btn" data-act="close">취소</button><button class="btn primary" id="cnFind">${ic('usb')}${er ? '다시 찾기' : '단말기 찾기'}</button>`;
  } else if (state === 'picking') {
    head = ['usb', '', '브라우저 위쪽 창에서 단말기를 고르세요', '‘HANNA Aquarium Clock’을 고르고 ‘연결’을 누르면 됩니다.'];
    body = `${art}<div class="cn-wait"><span class="spin"></span>고르기를 기다리는 중…</div>`;
    foot = `<button class="btn" data-act="close">취소</button>`;
  } else {      // connecting
    head = ['usb', '', '단말기에 연결하는 중', '단말기 정보를 읽고 있습니다. 잠시만 기다려 주세요.'];
    body = `${art.replace('class="cn-art"', 'class="cn-art live"')}<div class="cn-wait"><span class="spin"></span>단말기 정보 읽는 중…</div>`;
    foot = '';
  }
  const html = `<div class="sh-head"><span class="sh-icon ${head[1]}">${ic(head[0])}</span><div><h2>${head[2]}</h2><p>${head[3]}</p></div></div>
    <div class="sh-body">${body}</div>${foot ? `<div class="sh-foot">${foot}</div>` : '<div style="height:18px"></div>'}`;
  const cur = $('.sheet.connect');
  const sh = cur && !$('.scrim').classList.contains('closing') ? cur : openSheet('', 'mid connect');
  sh.innerHTML = html;
  sheetLock = state === 'connecting' || state === 'picking';
  $('.pickhint')?.remove();
  if (state === 'picking') {
    // 브라우저의 고르는 창은 주소창 아래 왼쪽에 열린다: 그 옆에 화살표 안내
    document.body.insertAdjacentHTML('beforeend', `<div class="pickhint">${ic('up')}<span>이 위의 창에서 <b>HANNA Aquarium Clock</b>을 고르고 <b>연결</b></span></div>`);
  }
  const f = $('#cnFind', sh);
  if (f) f.onclick = pickPort;
}
async function pickPort() {
  connectSheet('picking');
  let p;
  try { p = await navigator.serial.requestPort({ filters: [{ usbVendorId: ESP_VID }] }); } catch (e) { $('.pickhint')?.remove(); connectSheet('notfound'); return; }
  $('.pickhint')?.remove();
  connectSheet('connecting');
  const r = await openPort(p);
  if (r === 'ok') { closeSheet(); toast('단말기에 연결했습니다. 다음부터는 케이블만 꽂으면 저절로 이어집니다.'); } else connectSheet(r);
}
// 결과: 'ok' | 'busy'(다른 창·프로그램이 쓰는 중) | 'nohello'(답 없음)
async function openPort(p) {
  S.conn = 'connecting'; renderAll();
  await closing;            // 앞의 연결을 닫는 중이면 다 닫힌 뒤에
  lastOpenErr = '';
  let opened = false;
  // 앞의 창을 막 닫았으면 Windows가 COM 포트를 놓기까지 잠깐 걸린다: 몇 번 다시 해 본다
  for (let i = 0; i < 6 && !opened; i++) {
    try { await p.open({ baudRate: 115200, bufferSize: 65536 }); opened = true; }   // 가상 COM 포트(USB)는 속도를 무시한다
    catch (e) {
      lastOpenErr = `${e.name}: ${e.message}`; console.warn('serial open', i, lastOpenErr);
      // 이 창이 이미 열어 둔 채(앞의 닫기가 안 됨): 닫고 다시
      if (e.name === 'InvalidStateError') { try { await p.close(); } catch (e2) { console.warn('serial close', e2.name, e2.message); } }
      await new Promise(r => setTimeout(r, 400 + i * 150));
    }
  }
  if (!opened) { S.conn = 'off'; renderAll(); return 'busy'; }
  port = p;
  const wr = writer = p.writable.getWriter();
  const enc = new TextEncoder();
  let chain = Promise.resolve();
  link = new Link({ write: text => (chain = chain.then(() => wr.write(enc.encode(text)))), close: async () => {} });
  readTask = readLoop(p, link);
  try {
    // 단말기에 남은 반 줄(앞의 연결이 보내다 끊김)을 끝내고, 그 답(bad_json)은 흘려보낸 뒤 hello. 답이 없으면 한 번 더(2026-12-14)
    await link.t.write('\n');
    await new Promise(r => setTimeout(r, 150));
    try { await link.open(); } catch (e) { if (e.code !== 'timeout' && e.code !== 'bad_json') throw e; console.warn('hello again', e.code); await link.open(); }
    S.dev = { fw: link.hello.fw, engines: link.hello.engines || [], themes: [], cur: '', free: 0, settings: false };
    await refreshDev();
    S.conn = 'on'; wantRestart = false; S.time = null;
    PREF.set('lastPort', true);
    renderAll();
    syncTime(true);         // 연결되면 늘 PC 시간을 단말기에(2026-12-14)
    return 'ok';
  } catch (e) {
    console.warn('hello failed', e);
    lastOpenErr = `hello: ${e.code || e.name}${e.detail ? ` ${e.detail}` : ''}`;
    await closePort();
    S.conn = 'off'; renderAll();
    return 'nohello';
  }
}
async function readLoop(p, l) {
  const dec = new TextDecoder();
  let buf = '';
  while (p.readable && l === link) {
    let rd = null;      // 이 고리의 것으로 풀기(closePort가 전역 reader를 비워도 잠금이 남지 않게)
    try {
      rd = reader = p.readable.getReader();
      for (;;) {
        const { value, done } = await rd.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) { l.feed(buf.slice(0, i)); buf = buf.slice(i + 1); }
      }
    } catch (e) { /* 케이블 빠짐 등 */ break; } finally { try { rd?.releaseLock(); } catch (e) { /* 이미 */ } }
  }
  if (l === link) lostLink();
}
// 포트는 읽기·쓰기 잠금이 다 풀린 뒤에만 닫힌다(잠긴 채 close()는 거절되고 포트가 열린 채 남아 다음 연결이 늘 실패, 2026-12-14)
function closePort() {
  const p = port; port = null;
  const l = link; link = null;
  const rd = reader, wr = writer, task = readTask;
  reader = null; writer = null; readTask = null;
  closing = (async () => {
    if (l) { l.lost(); try { await l.t.close(); } catch (e) { /* 없음 */ } }
    try { await rd?.cancel(); } catch (e) { /* 없음 */ }
    if (task) await Promise.race([task, new Promise(r => setTimeout(r, 1000))]);
    try { wr?.releaseLock(); } catch (e) { /* 없음 */ }
    for (let i = 0; p && i < 3; i++) {
      try { await p.close(); break; } catch (e) {
        if (e.name === 'InvalidStateError' && !p.readable && !p.writable) break;      // 이미 닫힘
        console.warn('serial close', i, e.name, e.message);
        await new Promise(r => setTimeout(r, 200));
      }
    }
  })();
  return closing;
}
async function lostLink() {
  await closePort();
  const wasJob = busy();
  S.conn = wantRestart ? 'reboot' : 'off'; S.dev = wantRestart ? S.dev : null;
  if (!wantRestart) {
    if (S.job && S.job.kind === 'theme' && S.job.stage !== 'error') { S.job.stage = 'error'; S.job.err = '연결이 끊겨 보내지 못했습니다. 받던 파일은 단말기가 버립니다.'; }
    else if (!wasJob) S.job = null;
    lcdOverlay('off');
    toast('단말기 연결이 끊겼습니다. 케이블을 다시 꽂으면 자동으로 이어집니다.', 'info');
  }
  renderAll();
}
async function disconnect() {
  if (busy()) { toast('주고받는 중에는 끊을 수 없습니다.', 'info'); return; }
  S.job = null; wantRestart = false;
  await closePort();
  try { await port?.forget?.(); } catch (e) { /* 없음 */ }
  S.conn = 'off'; S.dev = null; renderAll();
}
// 케이블을 다시 꽂거나 단말기가 다시 켜지면(이미 허락한 포트) 자동으로 연결
async function autoConnect() {
  if (BRIDGE || !('serial' in navigator) || resting) return;
  const ports = await grantedPorts();
  if (!ports.length || S.conn === 'on' || S.conn === 'connecting') return;
  const was = S.conn;
  const r = await openPort(ports[0]);
  if (r !== 'ok' && was !== 'reboot') toast(`${CONNECT_ERR[r][0]}. ${CONNECT_ERR[r][1]}`, 'err', ['다시 연결', connectFlow]);
}
if ('serial' in navigator) {
  navigator.serial.addEventListener('connect', () => { setTimeout(autoConnect, 500); });
  navigator.serial.addEventListener('disconnect', e => { if (e.target === port) lostLink(); });
}
/*
 * 창(탭) 하나만 단말기를 쓴다(2026-12-08 사용자: 앱을 다시 열면 앞의 창이 단말기를 잡고 있어 연결이 안 됐다).
 * 새 창이 열리면 앞의 창은 단말기를 놓고 쉰다(보내는 중이면 놓지 않고 새 창에 알린다). 쉬는 창은 '이 창에서 다시 쓰기'로 되찾는다.
 */
const BC = 'BroadcastChannel' in window && !BRIDGE ? new BroadcastChannel('aquarium-manager') : null;
const ME = Math.random().toString(36).slice(2);
let resting = false, onReleased = null;
if (BC) BC.onmessage = async ({ data: m }) => {
  if (m.from === ME) return;
  if (m.t === 'hello') {
    if (busy()) { BC.postMessage({ t: 'busy', to: m.from, from: ME }); return; }
    await rest();
    BC.postMessage({ t: 'released', to: m.from, from: ME });
  } else if (m.to === ME && m.t === 'busy') {
    onReleased?.(); toast('다른 창에서 단말기와 주고받는 중입니다. 그 창이 끝난 뒤 ‘단말기 연결’을 눌러 주세요.', 'info');
  } else if (m.to === ME && m.t === 'released') onReleased?.();
};
async function rest() {
  resting = true;
  closeSheet(); $('.pickhint')?.remove();
  await closePort();
  S.conn = 'off'; S.dev = null; S.job = null; renderAll(); lcdOverlay('off');
  if (!$('#rest')) {
    document.body.insertAdjacentHTML('beforeend', `<div id="rest" class="rest"><div class="rest-card"><span class="sh-icon">${ic('dev')}</span>
      <h2>다른 창에서 수족관 관리자를 열었습니다</h2><p>단말기는 한 창에서만 쓸 수 있어 이 창은 쉬고 있습니다. 이 창은 닫아도 됩니다.</p>
      <button class="btn primary" id="restBack">이 창에서 다시 쓰기</button></div></div>`);
    $('#restBack').onclick = async () => { $('#rest').remove(); resting = false; await claim(); await autoConnect(); };
  }
}
// 다른 창에 단말기를 놓아 달라고 하고, 놓을 때까지(없으면 0.6초) 기다린다
async function claim() {
  if (!BC) return;
  await new Promise(r => { const t = setTimeout(r, 600); onReleased = () => { clearTimeout(t); setTimeout(r, 300); }; BC.postMessage({ t: 'hello', from: ME }); });
  onReleased = null;
}

/* ── 이벤트 ─────────────────────────────────────────── */
function setDark(v, save) {
  S.dark = v; document.documentElement.dataset.theme = v ? 'dark' : 'light';
  const b = $('#themeBtn'); if (b) { b.innerHTML = ic(v ? 'sun' : 'moon'); b.title = v ? '밝게 보기' : '어둡게 보기'; }
  if (save) PREF.set('aquaTheme', v ? 'dark' : 'light');
}
document.addEventListener('click', e => {
  const a = e.target.closest('[data-act]');
  if (a) {
    e.stopPropagation();
    const id = a.dataset.id;
    switch (a.dataset.act) {
      case 'connect': connectFlow(); break;
      case 'synctime': syncTime(false); break;
      case 'disconnect': disconnect(); break;
      case 'send': closeSheet(); askSend(id); break;
      case 'view': askView(id); break;
      case 'update': closeSheet(); askUpdate(id); break;
      case 'del': askDelete(id); break;
      case 'close': closeSheet(); break;
      case 'add': $('#file').click(); break;
      case 'retry': { const jid = S.job.id; S.job = null; askSend(jid); break; }
      case 'dismiss': S.job = null; renderAll(); break;
      case 'unlib': askUnlib(id); break;
      case 'restore': restoreBase(); break;
    }
    return;
  }
  const card = e.target.closest('.card');
  if (card) openDetail(card.dataset.id);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !sheetLock) closeSheet();
  if (e.key === 'Enter' && e.target.classList?.contains('card')) openDetail(e.target.dataset.id);
});
$('#addBtn').onclick = () => $('#file').click();
$('#file').onchange = e => { handleFiles(e.target.files); e.target.value = ''; };
$('#q').oninput = e => { S.q = e.target.value; renderLib(); };
$('#sort').onclick = e => {
  const b = e.target.closest('[data-sort]'); if (!b) return;
  S.sort = b.dataset.sort; $$('#sort button').forEach(x => x.classList.toggle('on', x === b)); renderLib();
};
// 카드 → 단말기 끌어다 놓기(끌기 중 화면 아래 '놓는 곳', 2026-12-07 사용자) / 파일 → 창 아무 곳
let dragId = null, fileDepth = 0;
function showDock(id) {
  const d = $('#dock'), t = S.lib.get(id);
  d.innerHTML = `${t.img || t.card ? `<img src="${t.img || t.card}" alt="">` : ''}<div><b>여기에 놓으면 단말기로 보냅니다</b><span>${esc(t.name)} · ${mb(t.bytes)}${on() ? '' : ' · 먼저 단말기를 연결합니다'}</span></div>${ic('up')}`;
  d.classList.add('show');
}
document.addEventListener('dragstart', e => {
  const c = e.target.closest?.('.card'); if (!c) return;
  dragId = c.dataset.id; c.classList.add('dragging'); e.dataTransfer.setData('text/plain', dragId); e.dataTransfer.effectAllowed = 'copy';
  const id = dragId; setTimeout(() => { if (dragId === id) showDock(id); }, 0);
});
document.addEventListener('dragend', e => {
  e.target.closest?.('.card')?.classList.remove('dragging'); dragId = null;
  $('#dev').classList.remove('dropping'); $('#dock').classList.remove('show', 'over');
});
const dock = $('#dock');
dock.addEventListener('dragover', e => { if (dragId) { e.preventDefault(); dock.classList.add('over'); } });
dock.addEventListener('dragleave', e => { if (!dock.contains(e.relatedTarget)) dock.classList.remove('over'); });
dock.addEventListener('drop', e => { if (!dragId) return; e.preventDefault(); const id = dragId; dock.classList.remove('show', 'over'); askSend(id); });
const devEl = $('#dev');
devEl.addEventListener('dragover', e => { if (dragId) { e.preventDefault(); devEl.classList.add('dropping'); } });
devEl.addEventListener('dragleave', e => { if (!devEl.contains(e.relatedTarget)) devEl.classList.remove('dropping'); });
devEl.addEventListener('drop', e => { if (!dragId) return; e.preventDefault(); devEl.classList.remove('dropping'); askSend(dragId); });
const isFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
window.addEventListener('dragenter', e => { if (isFiles(e)) { fileDepth++; $('#dropov').classList.add('show'); } });
window.addEventListener('dragleave', e => { if (isFiles(e) && --fileDepth <= 0) { fileDepth = 0; $('#dropov').classList.remove('show'); } });
window.addEventListener('dragover', e => { if (isFiles(e)) e.preventDefault(); });
window.addEventListener('drop', e => { if (!isFiles(e)) return; e.preventDefault(); fileDepth = 0; $('#dropov').classList.remove('show'); handleFiles(e.dataTransfer.files); });
window.addEventListener('beforeunload', e => { if (busy()) { e.preventDefault(); e.returnValue = ''; } });

/* ── 앱 설치(PWA): 단추 하나로 바탕화면·시작 메뉴에 아이콘(2026-12-08 사용자: PC를 잘 모르는 분도 단추 하나로) ── */
let installEv = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEv = e; $('#installBtn').hidden = false; });
window.addEventListener('appinstalled', () => {
  installEv = null; $('#installBtn').hidden = true;
  toast('설치했습니다. 다음부터는 바탕화면의 ‘수족관 관리자’ 아이콘으로 여세요.');
});
$('#installBtn').onclick = async () => {
  if (!installEv) { iconHelp(); return; }
  installEv.prompt();
  try { await installEv.userChoice; } catch (e) { /* 닫음 */ }
  installEv = null; $('#installBtn').hidden = true;
};
// 이미 설치되어 있으면(설치 안내가 오지 않음) 바탕화면 아이콘을 다시 만드는 법을 알려 준다(웹 앱은 아이콘을 직접 만들 수 없다, 2026-12-11)
const OFFICIAL = /\.github\.io$/.test(location.hostname);
const STANDALONE = matchMedia('(display-mode: standalone)').matches;
if (OFFICIAL && !STANDALONE) {
  setTimeout(() => { if (!installEv) { const b = $('#installBtn'); b.lastChild.textContent = '바탕화면 아이콘'; b.title = '바탕화면 아이콘을 다시 만드는 법'; b.hidden = false; } }, 2500);
}
/*
 * 바탕화면 아이콘(2026-12-14 사용자: 아이콘을 지운 뒤 시작 메뉴에서 끌어다 놓기는 실제로 안 됨, 모르는 사람은 못 함).
 * 웹 앱은 브라우저 보안 때문에 바탕화면에 아이콘을 직접 만들 수 없고, 설치할 때만 브라우저가 만든다 → 지우고 다시 설치(아이콘이 바로 생김).
 * 보관함(이 브라우저에 저장)은 '데이터도 삭제'를 고르지 않으면 그대로, 골라도 기본 수족관 4개는 다시 받는다.
 */
function iconHelp() {
  const inApp = matchMedia('(display-mode: standalone)').matches;
  openSheet(`<div class="sh-head"><span class="sh-icon">${ic('down')}</span>
    <div><h2>바탕화면 아이콘 다시 만들기</h2>
    <p>수족관 관리자는 이미 이 PC에 설치되어 있습니다. 바탕화면 아이콘은 <b>설치할 때만</b> 만들어지므로(브라우저가 정한 규칙), 한 번 지우고 다시 설치하면 바로 생깁니다. 1분이면 됩니다.</p></div></div>
    <div class="sh-body"><ol class="howto">
      <li>${inApp ? '이 창' : '수족관 관리자 앱 창(주소창 오른쪽 ‘앱에서 열기’ 단추나 시작 메뉴로 엶)'} <b>오른쪽 위 ⋮ (점 세 개)</b>를 누르고 <b>‘수족관 관리자 제거’</b>를 누릅니다.</li>
      <li>확인 창에서 <b>‘데이터도 삭제’는 체크하지 말고</b> ‘제거’를 누릅니다.<span class="note">보관함이 그대로 남습니다.</span></li>
      <li>Chrome에서 <b>allfwjob.github.io/aquarium</b>을 다시 열고 오른쪽 위 <b>‘앱 설치’</b> → ‘설치’를 누르면 바탕화면에 아이콘이 바로 생깁니다.</li>
    </ol><p class="fine">Edge는 ⋯ 단추 → 앱 → ‘앱 관리’에서 제거한 뒤 같은 방법으로 설치합니다. 지운 수족관 중 기본 4개는 다시 설치하면 저절로 받아집니다.</p></div>
    <div class="sh-foot"><button class="btn primary" data-act="close">확인</button></div>`, 'mid');
}
if (!OFFICIAL || BRIDGE) {
  // 배포 주소가 아니면(PC 시험 다리, 예전 개발용 serve.bat 주소) 설치하지 않고, 예전에 남은 설치용 저장(오래된 앱 화면)을 지운다
  navigator.serviceWorker?.getRegistrations().then(rs => rs.forEach(r => r.unregister())).catch(() => {});
  window.caches?.keys().then(ks => ks.forEach(k => caches.delete(k))).catch(() => {});
} else if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(e => console.warn('sw', e));

/* ── 시작 ───────────────────────────────────────────── */
setDark(PREF.get('aquaTheme', 'light') === 'dark');
$('#themeBtn').onclick = () => setDark(!S.dark, true);
devLcd = makeLcd($('#lcdbox'), null);
tickClock(); setInterval(tickClock, 1000);
requestAnimationFrame(fxLoop);
renderAll();
(async () => {
  try { await DB.open(); await loadLib(); } catch (e) { console.error(e); toast('보관함을 열지 못했습니다(브라우저 저장 공간).', 'err'); }
  renderAll();
  try {
    const n = await updateBase();
    if (n) { renderAll(); toast(`기본 수족관 ${n}개가 새 판으로 바뀌었습니다. 카드의 ‘새로워짐’을 보세요.`, 'ok'); }
  } catch (e) { console.warn('base update', e); }
  await claim();
  await autoConnect();
})();
// 시험용(개발자 도구): window.aq.link.info() 등
window.aq = { S, get link() { return link; }, connectSheet, nameLabel, updateBase, DB, PREF, iconHelp };
void LinkError;
