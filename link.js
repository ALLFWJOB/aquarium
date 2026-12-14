/*
 * 단말기와 말하기(spec/theme/PC_LINK.md). 줄 하나 = JSON 하나. 브라우저(Web Serial)와 PC 시험(node, tools/link_host) 공용.
 *   transport = { write(text) → Promise, close() → Promise }, 받은 줄은 link.feed(line)으로 넣는다.
 * 명령마다 답을 기다린다(조각 4KB씩 보내고 답을 받은 뒤 다음 조각). 단말기의 플래시 쓰기가 한계라 이 방식으로 충분하다.
 */

export class LinkError extends Error {
  constructor(code, msg, reply) {
    super(msg ? `${code}: ${msg}` : code);
    this.code = code; this.detail = msg; this.reply = reply;
  }
}

const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; }
  return t;
})();
export function crc32(u8, crc = 0) {
  crc = ~crc >>> 0;
  for (let i = 0; i < u8.length; i++) crc = TABLE[(crc ^ u8[i]) & 0xff] ^ (crc >>> 8);
  return ~crc >>> 0;
}
export function toB64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromB64(s) {
  const b = atob(s), u = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  return u;
}

export class Link {
  constructor(transport) {
    this.t = transport; this.req = 1; this.wait = new Map(); this.closed = false; this.hello = null;
  }
  // 받은 줄 하나(끝의 \r\n 없이)
  feed(line) {
    line = line.trim(); if (!line || line[0] !== '{') return;
    let o; try { o = JSON.parse(line); } catch (e) { return; }
    const w = this.wait.get(o.req);
    if (w) { this.wait.delete(o.req); clearTimeout(w.timer); w.res(o); }
    else if (o.req === -1 && this.wait.size === 1) {      // 단말기가 줄을 못 읽음(req 모름): 기다리던 하나에 돌려준다
      const [k, w1] = [...this.wait][0]; this.wait.delete(k); clearTimeout(w1.timer); w1.res(o);
    }
  }
  // 연결이 끊김: 기다리던 것을 모두 실패로
  lost(why = 'disconnected') {
    this.closed = true;
    for (const [, w] of this.wait) { clearTimeout(w.timer); w.rej(new LinkError(why)); }
    this.wait.clear();
  }
  async call(cmd, args = {}, timeout = 5000) {
    if (this.closed) throw new LinkError('disconnected');
    const req = this.req++;
    const p = new Promise((res, rej) => {
      const timer = setTimeout(() => { this.wait.delete(req); rej(new LinkError('timeout', cmd)); }, timeout);
      this.wait.set(req, { res, rej, timer });
    });
    await this.t.write(JSON.stringify({ req, cmd, ...args }) + '\n');
    const o = await p;
    if (!o.ok) throw new LinkError(o.e || 'error', o.m, o);
    return o;
  }
  async open() { this.hello = await this.call('hello', {}, 3000); return this.hello; }
  info() { return this.call('info'); }
  async card(theme) { const o = await this.call('card', { theme }); return { w: o.w, h: o.h, data: fromB64(o.d) }; }
  // 지금 보기: 보낸 직후에는 단말기가 목록을 다시 읽는 중일 수 있어(busy) 잠시 뒤 다시 해 본다
  async show(theme) {
    for (let i = 0; ; i++) {
      try { return await this.call('show', { theme }); } catch (e) {
        if ((e.code !== 'busy' && e.code !== 'not_found') || i >= 20) throw e;
        await new Promise(r => setTimeout(r, 300));
      }
    }
  }
  remove(theme) { return this.call('delete', { theme }, 15000); }
  restart() { return this.call('restart'); }
  // 시간 맞추기(2026-12-14): t = { y, mo, d, h, mi, s }(PC 지역 시간). 답의 diff = 맞추기 전 단말기 - PC(초)
  setTime(t) { return this.call('time', t); }
  /*
   * 수족관 보내기. pkg = { id, files: [{ path, size, crc32, data(Uint8Array) }] }, onProgress(보낸 바이트, 전체).
   * 도중에 실패하면 abort를 보내 단말기가 받던 폴더를 지우게 한다(단말기의 다른 수족관은 그대로).
   */
  // label = 단말기 화면 알약에 쓸 이름 그림 {w, h, d}(app.js nameLabel), 없어도 됨
  async sendTheme(pkg, onProgress = () => {}, label = null) {
    const total = pkg.files.reduce((a, f) => a + f.size, 0);
    const chunk = (this.hello && this.hello.chunk) || 4096;
    const begin = { theme: pkg.id, files: pkg.files.length, bytes: total };
    if (label) begin.label = label;
    await this.call('begin', begin, 10000);
    let sent = 0;
    try {
      for (const f of pkg.files) {
        await this.call('open', { path: f.path, size: f.size });
        // 다음 조각을 미리 보내 둔다(답을 기다리는 동안 USB가 놀지 않게, 2026-12-08). 단말기는 차례대로 쓰고 답한다.
        const inflight = [];
        for (let off = 0; off < f.size; off += chunk) {
          const part = f.data.subarray(off, Math.min(f.size, off + chunk));
          const p = this.call('data', { off, d: toB64(part) }, 15000).then(() => { sent += part.length; onProgress(sent, total); });
          p.catch(() => {});          // 앞 조각에서 먼저 실패하면 뒤 조각 실패는 버린다(아래 await가 첫 실패를 던짐)
          inflight.push(p);
          if (inflight.length >= PIPELINE) await inflight.shift();
        }
        await Promise.all(inflight);
        if (f.size === 0) onProgress(sent, total);
        // 수족관 파일에 적힌 CRC를 보낸다(보관함 파일이 상했으면 단말기가 거절). 없으면 지금 셈
        await this.call('close', { crc: f.crc32 !== undefined ? f.crc32 : crc32(f.data) }, 10000);
      }
      return await this.call('commit', {}, 20000);
    } catch (e) {
      if (!this.closed) { try { await this.call('abort'); } catch (e2) { /* 끊김 */ } }
      throw e;
    }
  }
}

/* ── 수족관 파일(.aqua) 읽기: tools/theme_pack.py가 만든 것 ── */
const MAGIC = 'AQUAPKG1';
const PIPELINE = 3;          // 미리 보내 두는 data 줄 수(단말기 받는 버퍼 32KB 안: 줄 하나 약 5.5KB)
export class AquaError extends Error { constructor(what) { super(what); this.what = what; } }
export function parseAqua(buf) {
  const u8 = new Uint8Array(buf);
  if (u8.length < 12 || new TextDecoder().decode(u8.subarray(0, 8)) !== MAGIC) throw new AquaError('magic');
  const hlen = new DataView(u8.buffer, u8.byteOffset + 8, 4).getUint32(0, true);
  if (12 + hlen > u8.length) throw new AquaError('header');
  let head;
  try { head = JSON.parse(new TextDecoder().decode(u8.subarray(12, 12 + hlen))); } catch (e) { throw new AquaError('header'); }
  if (head.format !== 1 || !head.theme || !Array.isArray(head.files)) throw new AquaError('format');
  let off = 12 + hlen;
  const files = [];
  for (const f of head.files) {
    if (typeof f.path !== 'string' || !(f.size >= 0) || off + f.size > u8.length) throw new AquaError('size');
    files.push({ path: f.path, size: f.size, crc32: f.crc32 >>> 0, data: u8.subarray(off, off + f.size) });
    off += f.size;
  }
  let preview = null;
  if (head.preview && head.preview.size > 0) {
    if (off + head.preview.size > u8.length) throw new AquaError('size');
    preview = u8.subarray(off, off + head.preview.size); off += head.preview.size;
  }
  if (off !== u8.length) throw new AquaError('size');
  return { head, theme: head.theme, id: head.theme.id, files, preview, base: !!head.base };
}
// 파일마다 CRC 확인(손상). 틀린 파일 이름 목록
export function verifyAqua(pkg) {
  return pkg.files.filter(f => crc32(f.data) !== f.crc32).map(f => f.path);
}
