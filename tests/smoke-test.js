// Kiểm thử nhanh toàn hệ thống Mật Mã 45: khởi động máy chủ trên CSDL tạm, kiểm tra tài khoản, bộ ba thẻ,
// kiểm tra trùng, nhập tệp, tự học, một buổi chơi với lớp lẻ (thẻ hệ thống), chống lộ đáp án, báo cáo và xuất tệp.
// Chạy: npm test
'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { io } = require('socket.io-client');

const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-'));
let pass = 0, fail = 0; let cookie = '';
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ĐẠT  ', name); } else { fail++; console.log('  LỖI  ', name, extra); } };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function http(p, opts = {}) {
  const isForm = opts.body instanceof FormData;
  const r = await fetch(BASE + p, { method: opts.method || 'GET', headers: { ...(isForm ? {} : { 'Content-Type': 'application/json' }), cookie }, body: opts.body ? (isForm ? opts.body : JSON.stringify(opts.body)) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, ct, data: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
}
const emit = async (s, ev, arg) => { if (ev === 'player:link') { const w = 160 - (Date.now() - (s._last || 0)); if (w > 0) await sleep(w); s._last = Date.now(); } return new Promise((res) => { const t = setTimeout(() => res({ error: 'timeout' }), 8000); s.emit(ev, arg, (r) => { clearTimeout(t); res(r); }); }); };
const until = async (fn, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(60); } return false; };
const connect = async (extra = {}) => { const s = io(BASE, { transports: ['websocket'], forceNew: true, ...extra }); await new Promise(r => s.on('connect', r)); return s; };
const norm = (t) => String(t || '').replace(/\s+/g, ' ').trim();
const CARD_KEYS = new Set(['id', 'code', 'slot', 'text', 'media', 'kind']);

// học sinh kiểm thử (chỉ dùng trong kiểm thử – phòng thật không bao giờ có học sinh ảo)
class Kid {
  constructor(name) { this.name = name; this.self = null; this.phase = null; this.linked = []; this.requests = []; this.final = null; this.recap = null; this.leaks = []; }
  async join(code, extra = {}) {
    this.s = await connect(); this.wire();
    const r = await emit(this.s, 'player:join', { code, name: this.name, look: { avatar: 'bunny', color: 1 }, ...extra });
    if (r.ok) { this.key = r.key; this.id = r.playerId; this.code = code; }
    return r;
  }
  wire() {
    this.s.on('self', d => { this.self = d; const rv = d.rv; if (rv) for (const c of (rv.candidates || []).concat(rv.mine ? [rv.mine] : [])) for (const k of Object.keys(c)) if (!CARD_KEYS.has(k) && !(k === 'golden' && c === rv.mine)) this.leaks.push(k); });
    this.s.on('phase', d => { this.phase = d; if (d.host) this.leaks.push('host'); });
    this.s.on('linked', d => this.linked.push(d));
    this.s.on('request', d => this.requests.push(d));
    this.s.on('recap', d => { this.recap = d; });
    this.s.on('final', d => { this.final = d; });
  }
  get rv() { return this.self && this.self.rv; }
}

async function main() {
  const srv = spawn(process.execPath, ['--no-warnings', path.join(__dirname, '../server/index.js')], { env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, DATABASE_URL: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  const kids = [];
  try {
    for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE + '/health')).ok) break; } catch { } await sleep(150); }
    console.log('1. Máy chủ & trang');
    for (const p of ['/', '/giao-vien', '/play', '/tu-hoc', '/trinh-chieu', '/js/play.js', '/js/host.js', '/js/arena.js', '/js/art.js', '/js/audio.js', '/js/film.js', '/js/shared/cipher.mjs', '/js/teacher.js', '/js/qeditor.js', '/js/solo.js', '/css/mm.css', '/css/host-mm.css', '/img/icon.svg', '/vendor/katex/katex.min.js']) {
      const r = await fetch(BASE + p); ok(r.ok, `Tải ${p}`, r.status);
    }
    const idx = await (await fetch(BASE + '/')).text(); ok(idx.includes('MẬT MÃ 45') && !/Thảm Họa/i.test(idx), 'Trang chủ mang tên Mật Mã 45');

    console.log('2. Tài khoản giáo viên');
    ok((await http('/api/sets')).status === 401, 'Chưa đăng nhập thì không xem được bộ thẻ');
    ok((await http('/api/auth/register', { method: 'POST', body: { email: 'gv@truong.vn', name: 'Cô Mai', password: 'matkhau123' } })).data.ok, 'Đăng ký');
    ok((await http('/api/auth/register', { method: 'POST', body: { email: 'gv@truong.vn', name: 'X', password: 'matkhau123' } })).status >= 400, 'Không đăng ký trùng email');
    await http('/api/auth/logout', { method: 'POST' }); cookie = '';
    ok((await http('/api/auth/login', { method: 'POST', body: { email: 'gv@truong.vn', password: 'sai' } })).status >= 400, 'Sai mật khẩu bị từ chối');
    ok((await http('/api/auth/login', { method: 'POST', body: { email: 'gv@truong.vn', password: 'matkhau123' } })).data.ok, 'Đăng nhập');
    ok((await http('/api/auth/me')).data.name === 'Cô Mai', 'Thông tin tài khoản');

    console.log('3. Bộ ba thẻ kiến thức');
    const sets0 = (await http('/api/sets')).data; const main = sets0.find(x => /Tin học/.test(x.title)); const all7 = sets0.find(x => /7 kiểu/.test(x.title));
    ok(main && all7 && main.count >= 9, 'Có bộ mẫu Tin học và bộ mẫu đủ 7 kiểu bộ ba', sets0.map(x => x.title + ':' + x.count).join(','));
    const s7 = (await http(`/api/sets/${all7.id}`)).data.questions; ok(new Set(s7.map(q => q.data.kind)).size === 7 && s7.every(q => q.type === 'triad'), 'Bộ mẫu có đủ 7 kiểu bộ ba');
    const chk0 = (await http(`/api/sets/${main.id}/triad-check`)).data; ok(chk0.usable >= 9 && chk0.dupes.length === 0 && chk0.decoyClash.length === 0, 'Bộ mẫu không có thẻ trùng', JSON.stringify(chk0).slice(0, 200));
    const sid = (await http('/api/sets', { method: 'POST', body: { title: 'Bộ kiểm thử', subject: 'Hóa học', grade: 'Lớp 8' } })).data.id; ok(sid, 'Tạo bộ thẻ');
    const T = (a, b, c, extra = {}) => ({ type: 'triad', level: 1, points: 100, data: { kind: 'concept', parts: [{ text: a }, { text: b }, { text: c }], decoys: [], explanation: '', ...extra } });
    const a1 = await http(`/api/sets/${sid}/questions`, { method: 'POST', body: T('H₂O', 'Nước', 'Chất lỏng thiết yếu cho sự sống', { decoys: [{ slot: 1, text: 'Hiđro' }] }) });
    ok(a1.data.id && a1.data.data.parts.length === 3 && a1.data.data.decoys.length === 1, 'Thêm bộ ba có thẻ gây nhiễu');
    ok((await http(`/api/sets/${sid}/questions`, { method: 'POST', body: T('CO₂', '', 'Khí gây hiệu ứng nhà kính') })).status >= 400, 'Từ chối bộ ba thiếu thẻ');
    await http(`/api/sets/${sid}/questions`, { method: 'POST', body: T('NaCl', 'Muối ăn', 'Dùng để nêm nếm và bảo quản thực phẩm') });
    await http(`/api/sets/${sid}/questions`, { method: 'POST', body: T('NaCl.', 'Natri clorua', 'Hợp chất ion') });
    await http(`/api/sets/${sid}/questions`, { method: 'POST', body: T('O₂', 'Oxi', 'Hiđro', { decoys: [{ slot: 2, text: 'hiđro' }] }) });
    const chk = (await http(`/api/sets/${sid}/triad-check`)).data;
    ok(chk.dupes.some(d => d.slot === 0 && d.a === 2 && d.b === 3), 'Phát hiện thẻ trùng nội dung (bỏ qua dấu chấm, khoảng trắng)', JSON.stringify(chk.dupes));
    ok(chk.decoyClash.length === 1, 'Phát hiện thẻ gây nhiễu trùng thẻ đúng', JSON.stringify(chk.decoyClash));
    ok((await http(`/api/questions/${a1.data.id}/duplicate`, { method: 'POST' })).status === 200, 'Nhân bản bộ ba');
    ok((await http(`/api/sets/${sid}/duplicate`, { method: 'POST' })).status === 200, 'Nhân bản bộ thẻ');
    const mc = await http(`/api/sets/${sid}/questions`, { method: 'POST', body: { type: 'single', level: 1, points: 100, time_limit: 30, data: { text: 'Kim loại nào ở thể lỏng?', options: [{ text: 'Sắt' }, { text: 'Thủy ngân' }], correct: 1, explanation: 'Thủy ngân lỏng ở nhiệt độ phòng.' } } });
    ok(mc.data.id && (await http(`/api/sets/${sid}/triad-check`)).data.usable === chk.usable + 2, 'Câu trắc nghiệm có giải thích tự chuyển thành bộ ba');

    console.log('4. Nhập/xuất tệp');
    const tpl = await http('/api/import/template'); ok(tpl.status === 200 && tpl.data.length > 5000, 'Tải tệp Excel mẫu');
    const fd = new FormData(); fd.append('file', new Blob([tpl.data]), 'mau.xlsx');
    const parsed = (await http('/api/import/parse', { method: 'POST', body: fd })).data;
    ok(parsed.questions?.filter(q => q.type === 'triad').length === 6 && !parsed.errors?.length, 'Đọc lại tệp mẫu: 6 bộ ba đủ kiểu', JSON.stringify(parsed.errors || '').slice(0, 200));
    ok(parsed.questions?.[0].data.decoys.length === 2 && parsed.questions?.[2].data.kind === 'code', 'Đọc đúng kiểu bộ ba và thẻ gây nhiễu');
    const csv = new FormData(); csv.append('file', new Blob(['\ufeffDạng câu hỏi,Thẻ 1,Thẻ 2,Thẻ 3,Kiểu bộ ba,Thẻ gây nhiễu\nBộ ba,Quang hợp,Cây tạo chất hữu cơ nhờ ánh sáng,Lá cây xanh dưới nắng,Khái niệm,2: Hô hấp\nBộ ba,1945,Cách mạng tháng Tám,Mở ra kỷ nguyên độc lập,sự kiện,\n']), 'the.csv');
    const pc = (await http('/api/import/parse', { method: 'POST', body: csv })).data;
    ok(pc.questions?.length === 2 && pc.questions[0].data.kind === 'concept' && pc.questions[1].data.kind === 'event' && pc.questions[0].data.decoys[0]?.slot === 1, 'Nhập tệp CSV bộ ba (tiếng Việt có dấu)', JSON.stringify(pc).slice(0, 300));
    ok((await http(`/api/sets/${sid}/questions/bulk`, { method: 'POST', body: { questions: pc.questions } })).status === 200, 'Lưu bộ ba đã nhập');

    console.log('5. Tự học');
    const pr = (await http(`/api/sets/${main.id}/practice`, { method: 'POST', body: { enabled: true } })).data; ok(pr.code, 'Bật link tự học');
    const teach = (await http(`/api/sets/${main.id}`)).data.questions.filter(q => q.type === 'triad');
    const ps = (await http(`/api/practice/${pr.code}`)).data;
    ok(ps.triads?.length === teach.length && ps.triads.every(t => t.choices[1].length >= 2 && t.choices[2].length >= 2), 'Học sinh tải bộ tự học: thẻ của mình + lựa chọn');
    const pjs = JSON.stringify(ps); ok(!/"(ok|correct|decoy|ti|j)"\s*:/.test(pjs) && new Set(ps.triads.flatMap(t => [...t.choices[1], ...t.choices[2]].map(c => c.tok))).size === ps.triads.reduce((s, t) => s + t.choices[1].length + t.choices[2].length, 0), 'Lựa chọn tự học không lộ thẻ đúng (mã băm riêng từng thẻ)');
    const t0 = ps.triads[0]; const tq = teach.find(q => norm(q.data.parts[0].text) === norm(t0.mine.text));
    const right = [1, 2].map(sl => t0.choices[sl].find(c => norm(c.text) === norm(tq.data.parts[sl].text)).tok);
    const wrong = [1, 2].map(sl => t0.choices[sl].find(c => norm(c.text) !== norm(tq.data.parts[sl].text)).tok);
    const c1 = (await http(`/api/practice/${pr.code}/check`, { method: 'POST', body: { qid: t0.id, picks: right } })).data;
    const c2 = (await http(`/api/practice/${pr.code}/check`, { method: 'POST', body: { qid: t0.id, picks: [right[0], wrong[1]] } })).data;
    ok(c1.correct && c1.parts.length === 3 && c2.hits === 1 && !c2.correct, 'Tự học: chấm đúng / đúng một nửa và hiện bộ ba đúng');
    ok((await http(`/api/practice/${pr.code}/finish`, { method: 'POST', body: { name: 'An', correct: 1, total: 15, knowledge: 100 } })).data.ok, 'Lưu lượt tự học');

    console.log('6. Buổi chơi lớp lẻ 7 học sinh (thẻ hệ thống bù chỗ trống)');
    const KNOW = teach.map(q => q.data.parts.map(p => norm(p.text)));
    const knowPicks = (rv) => { const tri = KNOW.find(t => t[rv.mine.slot] === norm(rv.mine.text)); const need = [0, 1, 2].filter(s => s !== rv.mine.slot); return need.map(s => rv.candidates.find(c => c.slot === s && norm(c.text) === tri[s])?.id); };
    const wrongPicks = (rv) => { const good = knowPicks(rv); const need = [0, 1, 2].filter(s => s !== rv.mine.slot); return need.map((s, i) => rv.candidates.find(c => c.slot === s && c.id !== good[i]).id); };
    const room = (await http('/api/rooms', { method: 'POST', body: { setId: main.id, settings: { rounds: 2, huntSec: 40, clusterSize: 9, attempts: 2, noise: false, className: '8A<b>' } } })).data;
    ok(/^\d{6}$/.test(room.code), 'Tạo phòng mã 6 chữ số');
    const info = (await http(`/api/rooms/${room.code}/info`)).data; ok(info.qr?.startsWith('data:image/png') && info.url.includes(room.code), 'Mã QR & link tham gia');
    const host = await connect({ extraHeaders: { cookie } }); let hst = null; const fx = []; host.on('state', s => { hst = s; }); host.on('fx', f => fx.push(f));
    ok((await emit(host, 'host:join', room.code)).ok, 'Giáo viên điều khiển phòng');
    const stranger = await connect();
    ok((await emit(stranger, 'host:join', room.code)).error, 'Người lạ không điều khiển được phòng');
    ok((await emit(stranger, 'host:start')).error, 'Người lạ không bắt đầu được buổi chơi');
    ok((await emit(stranger, 'player:join', { code: room.code, name: '' })).error, 'Bắt buộc nhập tên');
    ok((await emit(stranger, 'player:link', { round: 1, picks: ['a', 'b'] })).error, 'Chưa vào phòng thì không kết nối được');
    for (let i = 0; i < 7; i++) { const k = new Kid(['An', 'Bình', 'Chi', 'Dũng', 'Giang', 'Hà', 'Khoa'][i]); kids.push(k); const r = await k.join(room.code); if (!r.ok) ok(false, 'Học sinh vào phòng', r.error); }
    ok(kids.every(k => k.id), '7 học sinh vào phòng (không tài khoản)');
    await until(() => hst && hst.players.length === 7); ok(hst.players.length === 7, 'Màn chiếu thấy đúng 7 học sinh – không có học sinh ảo');
    ok((await emit(host, 'host:start')).ok, 'Bắt đầu buổi chơi');
    await sleep(900); await emit(host, 'host:next'); // bỏ qua hướng dẫn
    await until(() => kids.every(k => k.phase?.phase === 'deal')); await sleep(900); await emit(host, 'host:next');
    ok(await until(() => kids.every(k => k.phase?.phase === 'hunt' && k.rv?.candidates)), 'Vào vòng truy tìm, mỗi bạn nhận một thẻ bí mật');
    const r1 = hst.round_;
    ok(r1.clusters.length === 1 && r1.clusters[0].system === 2 && r1.clusters[0].members.length === 7, '7 học sinh → 1 cụm 3 bộ ba, 2 thẻ hệ thống bù chỗ trống', JSON.stringify(r1.clusters.map(c => [c.members.length, c.system])));
    ok(kids.every(k => k.rv.candidates.length === 8) && new Set(kids.map(k => k.rv.mine.id)).size === 7, 'Mỗi bạn một thẻ khác nhau, thấy 8 thẻ còn lại của cụm');
    ok(kids.every(k => !k.leaks.length), 'Điện thoại không nhận được thẻ nào cùng bộ với thẻ nào', kids.flatMap(k => k.leaks).join());
    const hs = JSON.stringify(hst); ok(!KNOW.some(t => t.some(x => x.length > 6 && hs.includes(x))), 'Màn chiếu không chứa nội dung thẻ');
    // tìm một bộ ba có 3 học sinh để kiểm tra luật "cả ba cùng đúng"
    const byTri = new Map(); for (const k of kids) { const key = KNOW.findIndex(t => t[k.rv.mine.slot] === norm(k.rv.mine.text)); byTri.set(key, (byTri.get(key) || []).concat(k)); }
    const trio = [...byTri.values()].find(g => g.length === 3); const duo = [...byTri.values()].find(g => g.length === 2);
    ok(trio && duo, 'Bộ ba đủ 3 bạn và bộ ba có 1 thẻ hệ thống', [...byTri.values()].map(g => g.length).join());
    // ba bạn của bộ ba
    const [A, B, Cc] = trio;
    const bad = await emit(A.s, 'player:link', { round: A.rv.round, picks: [A.rv.candidates[0].id, A.rv.candidates.find(c => c.slot === A.rv.candidates[0].slot && c.id !== A.rv.candidates[0].id)?.id || 'x'] });
    ok(bad.error, 'Chặn chọn hai thẻ cùng loại');
    const ra = await emit(A.s, 'player:link', { round: A.rv.round, picks: knowPicks(A.rv) });
    ok(ra.ok && ra.correct && ra.attemptsLeft === 1, 'Bạn thứ nhất chọn đúng', JSON.stringify(ra));
    await until(() => B.requests.length && Cc.requests.length, 3000);
    ok(B.requests.length && Cc.requests.length && B.requests[0].from.name === A.name, 'Hai bạn còn lại nhận được yêu cầu kết nối');
    const rb = await emit(B.s, 'player:link', { round: B.rv.round, picks: knowPicks(B.rv) }); await sleep(300);
    ok(rb.correct && !A.linked.length && !B.linked.length, 'Hai bạn đúng nhưng bạn thứ ba chưa chọn → chưa liên kết');
    const rc = await emit(Cc.s, 'player:link', { round: Cc.rv.round, picks: wrongPicks(Cc.rv) });
    ok(rc.ok && !rc.correct && rc.attemptsLeft === 1 && !A.linked.length, 'Bạn thứ ba chọn sai → bộ ba vẫn chưa liên kết');
    const rc2 = await emit(Cc.s, 'player:link', { round: Cc.rv.round, picks: knowPicks(Cc.rv) });
    ok(rc2.correct && await until(() => A.linked.length && B.linked.length && Cc.linked.length, 3000), 'Cả ba cùng đúng → bộ ba liên kết, cả ba nhận thông báo');
    ok(A.linked[0].cards?.length === 3 && !A.linked[0].perfect, 'Liên kết gửi đủ 3 thẻ; có bạn sai nên không tính "hoàn hảo"');
    ok(fx.some(f => f.type === 'link'), 'Màn chiếu nhận hiệu ứng liên kết');
    ok((await emit(A.s, 'player:link', { round: A.rv.round, picks: knowPicks(A.rv) })).error, 'Đã đúng thì không gửi lại được');
    // bộ ba có thẻ hệ thống: hai bạn đúng là đủ
    const [D1, D2] = duo;
    await emit(D1.s, 'player:link', { round: D1.rv.round, picks: knowPicks(D1.rv) }); await emit(D2.s, 'player:link', { round: D2.rv.round, picks: knowPicks(D2.rv) });
    ok(await until(() => D1.linked.length && D2.linked.length, 3000), 'Bộ ba có thẻ hệ thống liên kết khi hai bạn đều đúng');
    // giới hạn lượt thử
    const E = [...byTri.values()].find(g => g !== trio && g !== duo)[0];
    await emit(E.s, 'player:link', { round: E.rv.round, picks: wrongPicks(E.rv) }); const e2 = await emit(E.s, 'player:link', { round: E.rv.round, picks: wrongPicks(E.rv) });
    const e3 = await emit(E.s, 'player:link', { round: E.rv.round, picks: knowPicks(E.rv) });
    ok(e2.attemptsLeft === 0 && e3.error && /hết lượt/.test(e3.error), 'Hết lượt thử thì bị chặn', JSON.stringify(e3));
    // tạm dừng
    await emit(host, 'host:pause'); const F = kids.find(k => !k.rv.correct && !k.rv.out);
    ok(F && (await emit(F.s, 'player:link', { round: F.rv.round, picks: knowPicks(F.rv) })).error, 'Tạm dừng thì không kết nối được');
    await emit(host, 'host:resume'); await sleep(200);
    // kết nối lại
    const myCard = F.rv.mine.id; F.s.disconnect(); await sleep(300);
    F.s = await connect(); F.wire(); const rj = await emit(F.s, 'player:join', { code: room.code, key: F.key });
    ok(rj.ok && rj.playerId === F.id && await until(() => F.rv?.mine?.id === myCard), 'Kết nối lại giữ nguyên thẻ và điểm');
    // học sinh vào muộn được nhận thẻ hệ thống còn trống
    const late = new Kid('Lan'); kids.push(late); await late.join(room.code);
    ok(await until(() => late.rv && (late.rv.mine || late.rv.waiting)), 'Học sinh vào muộn được xếp chỗ', JSON.stringify(late.rv).slice(0, 120));
    ok(late.rv.mine ? late.rv.cluster.system === 1 : late.rv.waiting, 'Vào muộn thay thẻ hệ thống (nếu bộ ba đó chưa liên kết)');
    const lr = late.rv.mine ? await emit(late.s, 'player:link', { round: late.rv.round, picks: knowPicks(late.rv) }) : { ok: true };
    ok(lr.ok, 'Học sinh vào muộn chơi được ngay');
    // hết vòng 1 → giải mã
    await sleep(900); await emit(host, 'host:next');
    ok(await until(() => kids.every(k => k.recap)), 'Cuối vòng: mỗi bạn nhận bước giải mã');
    ok(kids.every(k => k.recap.parts?.length === 3), 'Giải mã hiện đủ bộ ba đúng của mình');
    // vòng 2: đổi vai trò
    const roles1 = new Map(kids.slice(0, 7).map(k => [k.id, k.recap.slot ?? k.rv?.mine?.slot]));
    await sleep(900); await emit(host, 'host:next'); await until(() => kids.every(k => k.phase?.phase === 'deal' && k.rv?.round === 2)); await sleep(900); await emit(host, 'host:next');
    ok(await until(() => kids.every(k => k.phase?.phase === 'hunt' && k.rv?.candidates)), 'Vòng 2: phát thẻ mới');
    const changed = kids.slice(0, 7).filter(k => roles1.get(k.id) !== k.rv.mine.slot).length;
    ok(changed >= 5, 'Vòng 2 đổi vai trò cho đa số học sinh', `${changed}/7`);
    ok(hst.round_.clusters[0].system === 1, '8 học sinh → còn 1 thẻ hệ thống', hst.round_.clusters[0].system);
    for (const k of kids) await emit(k.s, 'player:link', { round: k.rv.round, picks: knowPicks(k.rv) });
    ok(await until(() => kids.every(k => k.linked.some(l => l.round === 2)), 4000), 'Cả lớp đúng → mọi bộ ba vòng 2 liên kết');
    // kết thúc
    ok(await until(() => kids[0].phase?.phase === 'recap', 15000), 'Tất cả liên kết → tự chuyển sang giải mã');
    await emit(host, 'host:end'); ok(await until(() => kids.every(k => k.phase?.phase === 'finale')), 'Lắp ráp người khổng lồ');
    ok(kids[0].phase.finale?.pieces?.length >= 4, 'Màn lắp ráp có số mảnh ghép', JSON.stringify(kids[0].phase.finale).slice(0, 160));
    await sleep(900); await emit(host, 'host:end');
    ok(await until(() => kids.every(k => k.final)), 'Mỗi học sinh nhận kết quả riêng');
    const f0 = kids[0].final; ok(f0.knowledge > 0 && f0.links >= 1 && f0.rank >= 1, 'Kết quả cá nhân có điểm, số liên kết, thứ hạng', JSON.stringify(f0).slice(0, 200));
    ok(!JSON.stringify(kids[5].final).includes(kids[0].name + '"') || kids[5].final.top, 'Kết quả cá nhân không lộ thông tin bạn khác (ngoài nhóm dẫn đầu)');
    ok(kids.every(k => !k.leaks.length), 'Suốt buổi chơi không lộ thông tin', kids.flatMap(k => k.leaks).join());

    console.log('7. Báo cáo & xuất tệp');
    const rep = (await http(`/api/sessions/${room.sessionId}/report`)).data;
    ok(rep.students?.length === 8 && rep.summary.rounds === 2, 'Báo cáo đủ 8 học sinh, 2 vòng', JSON.stringify(rep.summary));
    ok(rep.cipher.links >= 4 && rep.triads.some(t => t.attempts > 0), 'Báo cáo có số liên kết và thống kê từng bộ ba');
    ok(Array.isArray(rep.cipher.confusions) && rep.cipher.rounds.length === 2, 'Báo cáo có danh sách bộ ba lớp còn nhầm và các vòng');
    ok(rep.session.settings?.className !== '8A<b>' || !JSON.stringify(rep).includes('<b>'), 'Tên lớp được làm sạch');
    for (const f of ['xlsx', 'csv', 'pdf']) { const r = await http(`/api/sessions/${room.sessionId}/export.${f}`); ok(r.status === 200 && r.data.length > 150, `Xuất ${f.toUpperCase()}`); }
    const csvRep = (await http(`/api/sessions/${room.sessionId}/export.csv`)).data.toString('utf8'); ok(csvRep.includes('Bình') && csvRep.charCodeAt(0) === 0xfeff, 'CSV giữ đúng tiếng Việt');
    ok((await http('/api/sessions')).data.length === 1, 'Lịch sử các buổi chơi');
    cookie = ''; ok((await http(`/api/sessions/${room.sessionId}/report`)).status === 401, 'Báo cáo được bảo vệ bằng đăng nhập');

    console.log('8. Tự học dạng truy tìm (phòng riêng, thẻ hệ thống)');
    const solo = new Kid('Tú'); kids.push(solo); solo.s = await connect(); solo.wire();
    const sj = await emit(solo.s, 'solo:join', { practiceCode: pr.code, name: 'Tú', look: { avatar: 'cat', color: 2 } });
    ok(sj.ok, 'Vào phiên truy tìm tự học', JSON.stringify(sj));
    await emit(solo.s, 'solo:start');
    ok(await until(() => solo.phase?.phase === 'hunt' && solo.rv?.candidates, 20000), 'Tự học: nhận thẻ, các thẻ còn lại do hệ thống giữ');
    const so = await emit(solo.s, 'player:link', { round: solo.rv.round, picks: knowPicks(solo.rv) });
    ok(so.correct && await until(() => solo.linked.length, 3000), 'Tự học: ghép đúng là liên kết ngay');
  } catch (e) { fail++; console.log('  LỖI   ngoại lệ', e.stack); }
  finally {
    for (const k of kids) try { k.s.disconnect(); } catch { }
    srv.kill(); await sleep(300);
    if (/TypeError|ReferenceError|RangeError|SyntaxError/.test(log)) { console.log('--- nhật ký máy chủ ---\n' + log.split('\n').filter(l => /Error|at /.test(l)).slice(0, 20).join('\n')); }
    fs.rmSync(DATA, { recursive: true, force: true });
  }
  console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
  process.exit(fail ? 1 : 0);
}
main();
