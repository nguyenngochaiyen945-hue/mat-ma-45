// Kiểm thử tải: 1 giáo viên + N học sinh mô phỏng chơi trọn Mật Mã 45 qua HTTP và Socket.IO thật.
// Mỗi học sinh mô phỏng: nhận thẻ bí mật, tự chọn hai thẻ để gửi yêu cầu kết nối (đúng/sai tùy may mắn), đôi khi
// xác nhận yêu cầu của bạn khác, thử thao tác gian lận (phải bị chặn), kết nối lại giữa chừng, nhận kết quả cuối.
// Chỉ dùng cho kiểm thử – các phòng chơi thực tế không bao giờ có học sinh ảo.
// Cách dùng: node tests/load-test.js [URL] [số học sinh]   (mặc định http://localhost:3000, 45)
// Biến môi trường: ROUNDS=3 HUNT_SEC=30
'use strict';
const { io } = require('socket.io-client');

const BASE = process.argv[2] || process.env.TEST_URL || 'http://localhost:3000';
const N = +(process.argv[3] || process.env.PLAYERS || 45);
const ROUNDS = +(process.env.ROUNDS || 3);
const HUNT_SEC = +(process.env.HUNT_SEC || 30);
const AGENT = process.env.HTTPS_AGENT ? require(process.env.HTTPS_AGENT) : null;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const lat = { link: [], join: [] };
const stats = { links: 0, correct: 0, wrong: 0, confirms: 0, requests: 0, linkedEvents: 0, badBlocked: 0, dupBlocked: 0, errors: [], reconnects: 0, phases: {}, finals: 0, recaps: 0, actErr: {}, items: 0, waiting: 0, twists: {} };
let cookie = '';
async function http(path, opts = {}) {
  const r = await fetch(BASE + path, { method: opts.method || 'GET', headers: { 'Content-Type': 'application/json', cookie }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const ct = r.headers.get('content-type') || '';
  const data = ct.includes('json') ? await r.json() : await r.arrayBuffer();
  if (!r.ok) throw new Error(`${path}: ${data.error || r.status}`);
  return { status: r.status, data };
}
const sock = (extra = {}) => io(BASE, { transports: ['websocket'], forceNew: true, ...(AGENT ? { agent: AGENT } : {}), ...extra });
const emit = (s, ev, d) => new Promise(res => { const t = setTimeout(() => res({ error: 'timeout' }), 15000); s.emit(ev, d, (r) => { clearTimeout(t); res(r); }); });
const err = (k, r) => { if (r && r.error) { const key = `${k}: ${r.error}`; stats.actErr[key] = (stats.actErr[key] || 0) + 1; } };
let KNOW = null;           // kiến thức của học sinh mô phỏng lấy từ bộ thẻ của giáo viên (chỉ trong kiểm thử)
const SMART = +(process.env.SMART || 0.65);
const CARD_KEYS = new Set(['id', 'code', 'slot', 'text', 'media', 'kind']);

class Bot {
  constructor(i, code) { this.i = i; this.code = code; this.s = null; this.key = null; this.id = null; this.self = null; this.phase = null; this.final = null; this.tried = new Set(); this.busy = false; this.roundSeen = 0; }
  attach() {
    this.s = sock();
    this.s.on('self', d => { this.self = d; this.check(d); this.onSelf(); });
    this.s.on('phase', d => {
      this.phase = d; if (this.i === 0) { stats.phases[d.phase] = (stats.phases[d.phase] || 0) + 1; if (d.twist && d.phase === 'hunt') stats.twists[d.twist] = (stats.twists[d.twist] || 0) + 1; }
      if (d.host) stats.errors.push('học sinh nhận được dữ liệu của màn trình chiếu');
    });
    this.s.on('request', d => { stats.requests++; if (Math.random() < 0.35) setTimeout(() => this.confirm(d), 600 + Math.random() * 2500); });
    this.s.on('linked', () => { stats.linkedEvents++; });
    this.s.on('recap', d => { stats.recaps++; if (!d.parts || d.parts.length !== 3) stats.errors.push('giải mã thiếu thẻ của bộ ba'); });
    this.s.on('final', d => { this.final = d; stats.finals++; });
    this.s.on('kicked', d => stats.errors.push('bị mời ra: ' + d.reason));
  }
  // điện thoại học sinh không bao giờ được biết thẻ thuộc bộ ba nào / thẻ nào là thẻ nhiễu / ai đang giữ
  check(d) {
    const rv = d && d.rv; if (!rv) return;
    for (const c of (rv.candidates || []).concat(rv.mine ? [rv.mine] : [])) for (const k of Object.keys(c)) if (!CARD_KEYS.has(k) && k !== 'golden') stats.errors.push('thẻ gửi tới học sinh lộ trường ' + k);
    if (rv.candidates && rv.candidates.some(c => 'golden' in c)) stats.errors.push('thẻ ứng viên lộ thẻ vàng');
  }
  async join(name) {
    this.attach(); const t0 = Date.now();
    const r = await emit(this.s, 'player:join', { code: this.code, name, look: { avatar: pick(['bunny', 'bear', 'cat', 'pup', 'frog', 'chick', 'panda', 'fox']), color: this.i % 8 } });
    lat.join.push(Date.now() - t0);
    if (r.error) throw new Error('join: ' + r.error);
    this.key = r.key; this.id = r.playerId;
  }
  async reconnect() {
    stats.reconnects++; this.s.disconnect(); await sleep(400 + Math.random() * 900);
    this.attach(); const r = await emit(this.s, 'player:join', { code: this.code, key: this.key });
    if (r.error) stats.errors.push('kết nối lại: ' + r.error); else if (r.playerId !== this.id) stats.errors.push('kết nối lại thành người chơi khác');
  }
  onSelf() {
    const rv = this.self && this.self.rv;
    if (!rv || !this.phase || this.phase.phase !== 'hunt') return;
    if (rv.waiting) { if (this.roundSeen !== rv.round) { this.roundSeen = rv.round; stats.waiting++; } return; }
    if (!rv.candidates || rv.correct || rv.out) return;
    if (this.roundSeen !== rv.round) { this.roundSeen = rv.round; this.tried = new Set(); setTimeout(() => this.tryLink(), 1500 + Math.random() * 9000); }
  }
  combos(rv) {
    const need = [0, 1, 2].filter(s => s !== rv.mine.slot);
    const A = rv.candidates.filter(c => c.slot === need[0]); const B = rv.candidates.filter(c => c.slot === need[1]);
    const all = []; for (const a of A) for (const b of B) all.push([a.id, b.id]);
    return all.filter(c => !this.tried.has(c.join()));
  }
  async tryLink() {
    const rv = this.self && this.self.rv;
    if (this.busy || !rv || !rv.candidates || rv.correct || rv.out || this.phase.phase !== 'hunt') return;
    this.busy = true;
    try {
      // thao tác gian lận: chọn hai thẻ cùng loại → máy chủ phải chặn
      if (Math.random() < 0.06) {
        const same = rv.candidates.filter(c => c.slot === rv.candidates[0].slot);
        if (same.length >= 2) { const r = await emit(this.s, 'player:link', { round: rv.round, picks: [same[0].id, same[1].id] }); if (r.error) stats.badBlocked++; else stats.errors.push('máy chủ nhận hai thẻ cùng loại'); await sleep(250); }
      }
      const opts = this.combos(rv); if (!opts.length) return;
      let c = Math.random() < SMART ? this.know(rv) : null; if (!c || this.tried.has(c.join())) c = pick(opts); this.tried.add(c.join());
      const t0 = Date.now(); const r = await emit(this.s, 'player:link', { round: rv.round, picks: c }); lat.link.push(Date.now() - t0);
      if (r.error) { err('link', r); return; }
      stats.links++; if (r.correct) { stats.correct++; if (r.item) stats.items++; } else stats.wrong++;
      if (r.correct) { const again = await emit(this.s, 'player:link', { round: rv.round, picks: c }); if (again.error) stats.dupBlocked++; else stats.errors.push('máy chủ nhận lựa chọn sau khi đã đúng'); }
      else if (r.attemptsLeft > 0) setTimeout(() => this.tryLink(), 2500 + Math.random() * 5000);
    } finally { this.busy = false; }
  }
  // "hiểu bài": tìm bộ ba chứa thẻ của mình rồi chọn đúng hai thẻ còn lại
  know(rv) {
    if (!KNOW) return null; const N2 = (t) => String(t || '').replace(/\s+/g, ' ').trim();
    const tri = KNOW.find(t => N2(t[rv.mine.slot]) === N2(rv.mine.text)); if (!tri) return null;
    const need = [0, 1, 2].filter(s => s !== rv.mine.slot);
    const got = need.map(s => rv.candidates.find(c => c.slot === s && N2(c.text) === N2(tri[s])));
    return got.every(Boolean) ? got.map(c => c.id) : null;
  }
  async confirm(req) {
    const rv = this.self && this.self.rv;
    if (this.busy || !rv || rv.correct || rv.out || !this.phase || this.phase.phase !== 'hunt') return;
    this.busy = true;
    try {
      this.tried.add(req.cards.join());
      const r = await emit(this.s, 'player:link', { round: rv.round, picks: req.cards });
      if (r.error) { err('confirm', r); return; }
      stats.confirms++; stats.links++; if (r.correct) stats.correct++; else stats.wrong++;
    } finally { this.busy = false; }
  }
}

async function main() {
  const T0 = Date.now();
  console.log(`Kiểm thử tải Mật Mã 45: ${N} học sinh → ${BASE} (${ROUNDS} vòng, truy tìm ${HUNT_SEC} giây)`);
  const email = `tai${Date.now()}@kiem-thu.vn`;
  await http('/api/auth/register', { method: 'POST', body: { email, name: 'GV kiểm thử tải', password: 'matkhau123' } });
  const sets = (await http('/api/sets')).data;
  const set = sets.find(s => s.title.includes('Tin học')) || sets[0];
  const chk = (await http(`/api/sets/${set.id}/triad-check`)).data;
  KNOW = (await http(`/api/sets/${set.id}`)).data.questions.filter(q => q.type === 'triad').map(q => q.data.parts.map(p => p.text));
  console.log(`Bộ thẻ: ${chk.usable}/${chk.total} bộ ba dùng được, trùng ${chk.dupes.length}`, JSON.stringify(chk.dupes));
  const room = (await http('/api/rooms', { method: 'POST', body: { setId: set.id, settings: { rounds: ROUNDS, huntSec: HUNT_SEC, clusterSize: 9, attempts: 3 } } })).data;
  const host = sock({ extraHeaders: { cookie } }); let hostState = null; const hostFx = {}; let hostPhase = null;
  host.on('state', s => { hostState = s; });
  host.on('phase', p => { hostPhase = p; if (p.host && p.host.clusters) for (const cl of p.host.clusters) if (JSON.stringify(cl).includes('"text"')) stats.errors.push('màn chiếu nhận nội dung thẻ'); });
  host.on('fx', f => { hostFx[f.type] = (hostFx[f.type] || 0) + 1; });
  await new Promise(r => host.on('connect', r));
  const hj = await emit(host, 'host:join', room.code); if (hj.error) throw new Error('host:join ' + hj.error);
  const bots = [];
  for (let i = 0; i < N; i++) { const b = new Bot(i, room.code); bots.push(b); }
  for (let i = 0; i < N; i += 15) await Promise.all(bots.slice(i, i + 15).map((b, k) => b.join(`Học sinh ${i + k + 1}`)));
  await sleep(1200);
  console.log(`Đã vào phòng: ${hostState?.players.length}/${N}`);
  const st = await emit(host, 'host:start'); if (st && st.error) throw new Error('start ' + st.error);
  let reconnected = false; let last = 0; let roundsSeen = new Set();
  while (true) {
    await sleep(1000);
    const ph = hostPhase?.phase;
    if (ph === 'hunt') roundsSeen.add(hostPhase.round);
    if (ph === 'hunt' && hostPhase.round === 2 && !reconnected) { reconnected = true; await Promise.all(bots.slice(0, 5).map(b => b.reconnect())); }
    if (Date.now() - last > 30000) { last = Date.now(); console.log(`  … ${Math.round((Date.now() - T0) / 1000)}s: ${ph} vòng ${hostPhase?.round}, ${hostState?.connectedCount}/${N} đang kết nối, liên kết ${hostState?.links}/${hostState?.possible}`); }
    if (ph === 'results') { await sleep(2500); break; }
    if (Date.now() - T0 > 20 * 60e3) { stats.errors.push('quá thời gian'); break; }
  }
  // kiểm tra kết quả
  const res = hostPhase.results;
  if (!res) stats.errors.push('không có kết quả cuối');
  if (stats.finals < N) stats.errors.push(`chỉ ${stats.finals}/${N} học sinh nhận kết quả cuối`);
  if (roundsSeen.size !== ROUNDS) stats.errors.push(`chỉ thấy ${roundsSeen.size}/${ROUNDS} vòng`);
  if (res && res.links > res.possible) stats.errors.push('số liên kết vượt số bộ ba');
  if (res && res.links !== (hostFx.link || 0)) stats.errors.push(`liên kết: kết quả ${res.links} ≠ hiệu ứng ${hostFx.link || 0}`);
  const sumKnow = bots.reduce((s, b) => s + (b.final ? b.final.knowledge : 0), 0);
  if (stats.correct > 0 && sumKnow <= 0) stats.errors.push('có lựa chọn đúng nhưng không có điểm kiến thức');
  const report = (await http(`/api/sessions/${room.sessionId}/report`)).data;
  if (!report.cipher || !report.cipher.rounds || report.cipher.rounds.length !== ROUNDS) stats.errors.push('báo cáo thiếu phần truy tìm đồng đội');
  if (report.students.length !== N) stats.errors.push(`báo cáo có ${report.students.length}/${N} học sinh`);
  const csv = await http(`/api/sessions/${room.sessionId}/export.csv`); const xlsx = await http(`/api/sessions/${room.sessionId}/export.xlsx`);
  if (!csv.data.byteLength || !xlsx.data.byteLength) stats.errors.push('xuất tệp lỗi');
  await emit(host, 'host:next'); await sleep(600);
  bots.forEach(b => b.s.disconnect()); host.disconnect();
  const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
  const max = (a) => a.length ? Math.max(...a) : 0;
  console.log(`\nHoàn thành sau ${Math.round((Date.now() - T0) / 1000)} giây`);
  console.log(`Giai đoạn: ${Object.keys(stats.phases).join(' → ')} · tình huống: ${JSON.stringify(stats.twists)}`);
  console.log(`Kết nối gửi: ${stats.links} (đúng ${stats.correct}, sai ${stats.wrong}, xác nhận yêu cầu ${stats.confirms}); yêu cầu nhận ${stats.requests}; chặn thao tác sai ${stats.badBlocked}, chặn gửi lại ${stats.dupBlocked}; trang bị ${stats.items}`);
  console.log(`Bộ ba liên kết: ${res?.links}/${res?.possible} (hoàn hảo ${res?.perfectLinks}, vàng ${res?.goldenLinks}) · ${res?.classTitle} · khổng lồ ${res?.giantName}`);
  console.log(`Giải mã nhận ${stats.recaps}; chờ vòng sau ${stats.waiting}; kết nối lại ${stats.reconnects}; kết quả cuối ${stats.finals}`);
  console.log(`Lỗi hành động (bình thường khi bấm sát giờ): ${JSON.stringify(stats.actErr)}`);
  console.log(`Độ trễ: vào phòng trung vị ${med(lat.join)} ms, lớn nhất ${max(lat.join)} ms; gửi kết nối trung vị ${med(lat.link)} ms, lớn nhất ${max(lat.link)} ms`);
  console.log(`Báo cáo: ${report.students.length} học sinh, ${report.cipher?.rounds?.length} vòng, nhầm lẫn ${report.cipher?.confusions?.length}`);
  if (stats.errors.length) { console.log('LỖI:', [...new Set(stats.errors)].slice(0, 20)); process.exit(1); }
  console.log('Không có lỗi.'); process.exit(0);
}
if (require.main === module) main().catch(e => { console.error('THẤT BẠI:', e); process.exit(1); });
module.exports = { Bot, stats, setKnow: (k) => { KNOW = k; } };
