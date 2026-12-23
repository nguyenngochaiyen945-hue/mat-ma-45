// Máy chủ chính: REST API + Socket.IO + phục vụ giao diện
'use strict';
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const express = require('express');
const cookieParser = require('cookie-parser');
const multer = require('multer');
const QRCode = require('qrcode');
const bcrypt = require('bcryptjs');
const { Server } = require('socket.io');
const { db, tx, DATA_DIR } = require('./db');
const Q = require('./questions');
const { parseWorkbook, parseWordText, templateWorkbook, docxToText } = require('./importer');
const { CipherRoom, checkTriads } = require('./game/cipher');
const { LOOKS, DEFAULT_SETTINGS } = require('./game/catalog');
const C = require('../public/js/shared/cipher.mjs');
const reports = require('./reports');

const PORT = process.env.PORT || 3000;
const ROOT = path.join(__dirname, '..');
const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');
const server = http.createServer(app);
const io = new Server(server, { pingInterval: 10000, pingTimeout: 20000, maxHttpBufferSize: 1e6, cors: { origin: false } });

const rooms = new Map(); // code -> Room
const now = () => Date.now();

app.use(express.json({ limit: '5mb' }));
app.use(cookieParser());
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

// ---------------- Xác thực giáo viên ----------------
const COOKIE = 'dt_token';
function teacherFromToken(token) {
  if (!token) return null;
  const row = db.prepare('SELECT t.id, t.email, t.name, t.school, a.expires_at FROM auth_tokens a JOIN teachers t ON t.id=a.teacher_id WHERE a.token=?').get(token);
  if (!row || row.expires_at < now()) return null;
  return { id: row.id, email: row.email, name: row.name, school: row.school };
}
function auth(req, res, next) {
  const t = teacherFromToken(req.cookies[COOKIE]);
  if (!t) return res.status(401).json({ error: 'Vui lòng đăng nhập.' });
  req.teacher = t; next();
}
function issueToken(res, teacherId, req) {
  const token = crypto.randomBytes(32).toString('base64url');
  const ttl = 30 * 24 * 3600 * 1000;
  db.prepare('INSERT INTO auth_tokens (token, teacher_id, expires_at) VALUES (?,?,?)').run(token, teacherId, now() + ttl);
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: ttl });
}
const loginAttempts = new Map();
function limited(key) {
  const e = loginAttempts.get(key) || { n: 0, t: now() };
  if (now() - e.t > 15 * 60000) { e.n = 0; e.t = now(); }
  e.n++; loginAttempts.set(key, e);
  return e.n > 20;
}
const wrap = (fn) => (req, res) => { try { const r = fn(req, res); if (r && r.catch) r.catch(e => fail(res, e)); } catch (e) { fail(res, e); } };
function fail(res, e) { console.error(e); if (!res.headersSent) res.status(400).json({ error: e.message || 'Có lỗi xảy ra.' }); }

app.post('/api/auth/register', wrap((req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const name = String(req.body.name || '').trim().slice(0, 80);
  const pw = String(req.body.password || '').normalize('NFC');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Email không hợp lệ.');
  if (!name) throw new Error('Vui lòng nhập họ tên.');
  if (pw.length < 6) throw new Error('Mật khẩu cần ít nhất 6 ký tự.');
  if (db.prepare('SELECT 1 FROM teachers WHERE email=?').get(email)) throw new Error('Email này đã được đăng ký.');
  const info = db.prepare('INSERT INTO teachers (email, name, school, pass_hash, created_at) VALUES (?,?,?,?,?)').run(email, name, String(req.body.school || '').slice(0, 120), bcrypt.hashSync(pw, 10), now());
  const id = Number(info.lastInsertRowid);
  createSampleSet(id);
  issueToken(res, id, req);
  res.json({ ok: true });
}));
// so mật khẩu: chấp nhận cả các cách mã hóa chữ có dấu khác nhau (bàn phím tiếng Việt) và khoảng trắng thừa ở hai đầu
const pwVariants = (p) => [...new Set([p, p.normalize('NFC'), p.normalize('NFD'), p.trim(), p.trim().normalize('NFC'), p.trim().normalize('NFD')])];
const pwOk = (p, hash) => pwVariants(String(p || '')).some(v => bcrypt.compareSync(v, hash));
app.post('/api/auth/login', wrap((req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  if (limited(req.ip + email)) throw new Error('Bạn đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.');
  const t = db.prepare('SELECT * FROM teachers WHERE email=?').get(email);
  if (!t || !pwOk(req.body.password, t.pass_hash)) throw new Error('Email hoặc mật khẩu không đúng.');
  issueToken(res, t.id, req);
  res.json({ ok: true });
}));
app.post('/api/auth/logout', (req, res) => {
  if (req.cookies[COOKIE]) db.prepare('DELETE FROM auth_tokens WHERE token=?').run(req.cookies[COOKIE]);
  res.clearCookie(COOKIE); res.json({ ok: true });
});
app.get('/api/auth/me', auth, (req, res) => res.json(req.teacher));
app.put('/api/auth/me', auth, wrap((req, res) => {
  const { name, school, password, newPassword } = req.body;
  if (name) db.prepare('UPDATE teachers SET name=?, school=? WHERE id=?').run(String(name).slice(0, 80), String(school || '').slice(0, 120), req.teacher.id);
  if (newPassword) {
    const t = db.prepare('SELECT pass_hash FROM teachers WHERE id=?').get(req.teacher.id);
    if (!pwOk(password, t.pass_hash)) throw new Error('Mật khẩu hiện tại không đúng.');
    if (String(newPassword).length < 6) throw new Error('Mật khẩu mới cần ít nhất 6 ký tự.');
    db.prepare('UPDATE teachers SET pass_hash=? WHERE id=?').run(bcrypt.hashSync(String(newPassword).normalize('NFC'), 10), req.teacher.id);
  }
  res.json({ ok: true });
}));

// ---------------- Bộ câu hỏi ----------------
const qRow = (r) => ({ id: r.id, set_id: r.set_id, position: r.position, type: r.type, level: r.level, points: r.points, time_limit: r.time_limit, data: JSON.parse(r.data) });
function ownSet(req, id) {
  const s = db.prepare('SELECT * FROM question_sets WHERE id=? AND teacher_id=?').get(id, req.teacher.id);
  if (!s) throw new Error('Không tìm thấy bộ câu hỏi.');
  return s;
}
function ownQuestion(req, qid) {
  const q = db.prepare('SELECT q.* FROM questions q JOIN question_sets s ON s.id=q.set_id WHERE q.id=? AND s.teacher_id=?').get(qid, req.teacher.id);
  if (!q) throw new Error('Không tìm thấy câu hỏi.');
  return q;
}
const touch = (setId) => db.prepare('UPDATE question_sets SET updated_at=? WHERE id=?').run(now(), setId);
const meta = (b) => ({ title: String(b.title || '').trim().slice(0, 200), subject: String(b.subject || '').slice(0, 80), grade: String(b.grade || '').slice(0, 40), topic: String(b.topic || '').slice(0, 200), lesson: String(b.lesson || '').slice(0, 200), description: String(b.description || '').slice(0, 2000) });

app.get('/api/sets', auth, (req, res) => {
  const rows = db.prepare(`SELECT s.*, (SELECT COUNT(*) FROM questions q WHERE q.set_id=s.id) AS count FROM question_sets s WHERE teacher_id=? ORDER BY updated_at DESC`).all(req.teacher.id);
  res.json(rows);
});
app.post('/api/sets', auth, wrap((req, res) => {
  const m = meta(req.body); if (!m.title) throw new Error('Vui lòng nhập tên bộ câu hỏi.');
  const info = db.prepare('INSERT INTO question_sets (teacher_id,title,subject,grade,topic,lesson,description,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)').run(req.teacher.id, m.title, m.subject, m.grade, m.topic, m.lesson, m.description, now(), now());
  res.json({ id: Number(info.lastInsertRowid) });
}));
app.get('/api/sets/:id', auth, wrap((req, res) => {
  const s = ownSet(req, req.params.id);
  s.questions = db.prepare('SELECT * FROM questions WHERE set_id=? ORDER BY position, id').all(s.id).map(qRow);
  res.json(s);
}));
app.put('/api/sets/:id', auth, wrap((req, res) => {
  ownSet(req, req.params.id); const m = meta(req.body); if (!m.title) throw new Error('Vui lòng nhập tên bộ câu hỏi.');
  db.prepare('UPDATE question_sets SET title=?, subject=?, grade=?, topic=?, lesson=?, description=?, updated_at=? WHERE id=?').run(m.title, m.subject, m.grade, m.topic, m.lesson, m.description, now(), req.params.id);
  res.json({ ok: true });
}));
app.delete('/api/sets/:id', auth, wrap((req, res) => { ownSet(req, req.params.id); db.prepare('DELETE FROM question_sets WHERE id=?').run(req.params.id); res.json({ ok: true }); }));
app.post('/api/sets/:id/duplicate', auth, wrap((req, res) => {
  const s = ownSet(req, req.params.id);
  const id = tx(() => {
    const info = db.prepare('INSERT INTO question_sets (teacher_id,title,subject,grade,topic,lesson,description,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)').run(req.teacher.id, s.title + ' (bản sao)', s.subject, s.grade, s.topic, s.lesson, s.description, now(), now());
    const nid = Number(info.lastInsertRowid);
    db.prepare('INSERT INTO questions (set_id,position,type,level,points,time_limit,data,created_at,updated_at) SELECT ?,position,type,level,points,time_limit,data,?,? FROM questions WHERE set_id=?').run(nid, now(), now(), s.id);
    return nid;
  });
  res.json({ id });
}));
app.post('/api/sets/:id/practice', auth, wrap((req, res) => {
  const s = ownSet(req, req.params.id);
  let code = s.practice_code;
  if (!code) code = crypto.randomBytes(5).toString('base64url');
  db.prepare('UPDATE question_sets SET practice_code=?, practice_enabled=? WHERE id=?').run(code, req.body.enabled ? 1 : 0, s.id);
  res.json({ code, enabled: !!req.body.enabled, url: `${baseUrl(req)}/tu-hoc?ma=${code}` });
}));

function insertQuestion(setId, nq, position) {
  const pos = position ?? ((db.prepare('SELECT MAX(position) m FROM questions WHERE set_id=?').get(setId).m ?? -1) + 1);
  const info = db.prepare('INSERT INTO questions (set_id,position,type,level,points,time_limit,data,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)').run(setId, pos, nq.type, nq.level, nq.points, nq.time_limit, JSON.stringify(nq.data), now(), now());
  return Number(info.lastInsertRowid);
}
app.post('/api/sets/:id/questions', auth, wrap((req, res) => {
  ownSet(req, req.params.id); const nq = Q.normalizeQuestion(req.body);
  const id = insertQuestion(+req.params.id, nq); touch(req.params.id);
  res.json(qRow(db.prepare('SELECT * FROM questions WHERE id=?').get(id)));
}));
app.post('/api/sets/:id/questions/bulk', auth, wrap((req, res) => {
  ownSet(req, req.params.id);
  const list = (req.body.questions || []).map(q => Q.normalizeQuestion(q));
  tx(() => list.forEach(nq => insertQuestion(+req.params.id, nq)));
  touch(req.params.id); res.json({ added: list.length });
}));
app.put('/api/questions/:qid', auth, wrap((req, res) => {
  const q = ownQuestion(req, req.params.qid); const nq = Q.normalizeQuestion(req.body);
  db.prepare('UPDATE questions SET type=?, level=?, points=?, time_limit=?, data=?, updated_at=? WHERE id=?').run(nq.type, nq.level, nq.points, nq.time_limit, JSON.stringify(nq.data), now(), q.id);
  touch(q.set_id); res.json(qRow(db.prepare('SELECT * FROM questions WHERE id=?').get(q.id)));
}));
app.delete('/api/questions/:qid', auth, wrap((req, res) => { const q = ownQuestion(req, req.params.qid); db.prepare('DELETE FROM questions WHERE id=?').run(q.id); touch(q.set_id); res.json({ ok: true }); }));
app.post('/api/questions/:qid/duplicate', auth, wrap((req, res) => {
  const q = ownQuestion(req, req.params.qid);
  const id = tx(() => {
    db.prepare('UPDATE questions SET position=position+1 WHERE set_id=? AND position>?').run(q.set_id, q.position);
    return insertQuestion(q.set_id, { type: q.type, level: q.level, points: q.points, time_limit: q.time_limit, data: JSON.parse(q.data) }, q.position + 1);
  });
  touch(q.set_id); res.json({ id });
}));
app.put('/api/sets/:id/order', auth, wrap((req, res) => {
  ownSet(req, req.params.id);
  const up = db.prepare('UPDATE questions SET position=? WHERE id=? AND set_id=?');
  tx(() => (req.body.ids || []).forEach((qid, i) => up.run(i, qid, req.params.id)));
  touch(req.params.id); res.json({ ok: true });
}));
app.post('/api/sets/:id/bulk-update', auth, wrap((req, res) => {
  // áp dụng thời gian/điểm cho nhiều câu
  ownSet(req, req.params.id);
  const { time_limit, points } = req.body;
  if (time_limit) db.prepare('UPDATE questions SET time_limit=? WHERE set_id=?').run(Math.max(5, Math.min(3600, +time_limit)), req.params.id);
  if (points != null && points !== '') db.prepare('UPDATE questions SET points=? WHERE set_id=?').run(Math.max(0, Math.min(10000, +points)), req.params.id);
  touch(req.params.id); res.json({ ok: true });
}));

// ---------------- Nhập hàng loạt & tệp đa phương tiện ----------------
const memUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
app.post('/api/import/parse', auth, memUpload.single('file'), wrap((req, res) => {
  let r;
  if (req.file) {
    const name = req.file.originalname.toLowerCase();
    if (/\.(xlsx|xls|csv|ods)$/.test(name)) r = parseWorkbook(req.file.buffer, name);
    else if (/\.txt$/.test(name)) r = parseWordText(req.file.buffer.toString('utf8'));
    else if (/\.docx$/.test(name)) r = parseWordText(docxToText(req.file.buffer));
    else throw new Error('Chỉ hỗ trợ tệp .xlsx, .xls, .csv, .ods, .docx hoặc .txt');
  } else r = parseWordText(req.body.text || '');
  res.json(r);
}));
app.get('/api/import/template', (req, res) => {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="mau-nhap-cau-hoi.xlsx"; filename*=UTF-8''${encodeURIComponent('Mẫu nhập câu hỏi - Học Viện Thám Tử.xlsx')}`);
  res.send(templateWorkbook());
});
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const diskUpload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, f, cb) => cb(null, crypto.randomBytes(12).toString('hex') + (path.extname(f.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '') || '')),
  }),
  limits: { fileSize: 40 * 1024 * 1024 },
  fileFilter: (req, f, cb) => cb(null, /^(image|audio|video)\//.test(f.mimetype) && !/svg/.test(f.mimetype)),
});
app.post('/api/upload', auth, diskUpload.single('file'), wrap((req, res) => {
  if (!req.file) throw new Error('Tệp không hợp lệ (chỉ nhận ảnh, âm thanh, video; tối đa 40MB).');
  db.prepare('INSERT INTO media (teacher_id, filename, original_name, mime, size, created_at) VALUES (?,?,?,?,?,?)').run(req.teacher.id, req.file.filename, req.file.originalname, req.file.mimetype, req.file.size, now());
  const type = req.file.mimetype.split('/')[0];
  res.json({ url: '/uploads/' + req.file.filename, type });
}));
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d', setHeaders: (res) => res.setHeader('Content-Security-Policy', "default-src 'none'") }));

app.get('/api/meta', (req, res) => res.json({ types: Q.TYPES, levels: Q.LEVELS, looks: LOOKS, defaults: DEFAULT_SETTINGS, avatars: C.AVATARS, items: C.ITEMS, timing: C.DEFAULTS, kinds: C.KINDS, twists: Object.fromEntries(Object.entries(C.TWISTS).map(([k, v]) => [k, v.name])), giants: Object.fromEntries(Object.entries(C.GIANTS).map(([k, v]) => [k, v.name])) }));
// kiểm tra bộ thẻ trước khi đưa vào trò chơi: thẻ trống, thẻ trùng nội dung, câu không chuyển được thành bộ ba
app.get('/api/sets/:id/triad-check', auth, wrap((req, res) => {
  const s = ownSet(req, req.params.id);
  const qs = db.prepare('SELECT * FROM questions WHERE set_id=? ORDER BY position, id').all(s.id).map(qRow);
  const r = checkTriads(qs);
  res.json({ total: qs.length, usable: r.triads.length, kinds: r.triads.reduce((o, t) => (o[t.kind] = (o[t.kind] || 0) + 1, o), {}), withDecoys: r.triads.filter(t => t.decoys && t.decoys.length).length, skipped: r.skipped, dupes: r.dupes, decoyClash: r.decoyClash });
}));

// ---------------- Phòng chơi ----------------
function baseUrl(req) { return process.env.PUBLIC_URL ? process.env.PUBLIC_URL.replace(/\/$/, '') : `${req.protocol}://${req.get('host')}`; }
function newCode() {
  for (let i = 0; i < 1000; i++) {
    const c = String(crypto.randomInt(100000, 1000000));
    if (!rooms.has(c)) return c;
  }
  throw new Error('Không tạo được mã phòng, thử lại.');
}
function sanitizeSettings(st) {
  const num = (v, a, b, d) => { v = +v; return Number.isFinite(v) ? Math.max(a, Math.min(b, Math.round(v))) : d; };
  st.minutes = num(st.minutes, 2, 30, 6);
  st.rounds = num(st.rounds, 1, C.MAX_ROUNDS, 3);
  st.huntSec = num(st.huntSec, 20, 300, 55);
  st.clusterSize = num(st.clusterSize, 3, 15, 9);
  st.attempts = num(st.attempts, 1, 5, 3);
  st.giant = ['robot', 'dragon', 'random'].includes(st.giant) ? st.giant : 'random';
  st.className = String(st.className || '').replace(/[<>]/g, '').trim().slice(0, 20);
  for (const k of ['noise', 'speedBonus', 'showLeaderboard', 'requireStudentCode']) st[k] = !!st[k];
  return st;
}
app.post('/api/rooms', auth, wrap(async (req, res) => {
  const s = ownSet(req, req.body.setId);
  let questions = db.prepare('SELECT * FROM questions WHERE set_id=? ORDER BY position, id').all(s.id).map(qRow);
  if (!questions.length) throw new Error('Bộ câu hỏi chưa có câu hỏi nào.');
  if (checkTriads(questions).triads.length < 2) throw new Error('Bộ câu hỏi cần ít nhất 2 bộ ba thẻ kiến thức (hoặc câu trắc nghiệm / trả lời ngắn có lời giải thích).');
  const settings = { ...DEFAULT_SETTINGS };
  for (const k of Object.keys(DEFAULT_SETTINGS)) if (req.body.settings && req.body.settings[k] !== undefined) settings[k] = req.body.settings[k];
  sanitizeSettings(settings);
  const code = newCode();
  const info = db.prepare('INSERT INTO game_sessions (teacher_id,set_id,set_title,code,mode,settings,questions_snapshot,status,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(req.teacher.id, s.id, s.title, code, 'class', JSON.stringify(settings), JSON.stringify(questions), 'lobby', now());
  const room = new CipherRoom({ io, code, sessionId: Number(info.lastInsertRowid), teacherId: req.teacher.id, setTitle: s.title, questions, settings });
  rooms.set(code, room);
  res.json({ code, sessionId: room.sessionId });
}));
app.get('/api/rooms/active', auth, (req, res) => {
  res.json([...rooms.values()].filter(r => r.teacherId === req.teacher.id && r.phase !== 'ended').map(r => ({ code: r.code, title: r.setTitle, phase: r.phase, players: r.players.size, createdAt: r.createdAt })));
});
app.get('/api/rooms/:code/info', auth, wrap(async (req, res) => {
  const r = rooms.get(req.params.code);
  if (!r || r.teacherId !== req.teacher.id) throw new Error('Không tìm thấy phòng.');
  const url = `${baseUrl(req)}/play?code=${r.code}`;
  const qr = await QRCode.toDataURL(url, { width: 640, margin: 1, errorCorrectionLevel: 'M', color: { dark: '#2a1146', light: '#ffffff' } });
  res.json({ code: r.code, url, qr, base: baseUrl(req) });
}));
app.get('/api/public/room/:code', (req, res) => {
  const r = rooms.get(String(req.params.code));
  if (!r) return res.json({ exists: false });
  res.json({ exists: true, locked: r.locked, phase: r.phase, title: r.setTitle, requireStudentCode: r.settings.requireStudentCode });
});

// ---------------- Lịch sử & báo cáo ----------------
app.get('/api/sessions', auth, (req, res) => {
  res.json(db.prepare(`SELECT g.id, g.code, g.set_title, g.mode, g.status, g.boss_defeated, g.created_at, g.started_at, g.ended_at,
    (SELECT COUNT(*) FROM session_players p WHERE p.session_id=g.id) AS players FROM game_sessions g WHERE teacher_id=? ORDER BY created_at DESC LIMIT 300`).all(req.teacher.id)
    .map(s => ({ ...s, live: rooms.has(s.code) && rooms.get(s.code).sessionId === s.id && rooms.get(s.code).phase !== 'ended' })));
});
app.get('/api/sessions/:id/report', auth, wrap((req, res) => {
  const r = reports.buildReport(+req.params.id, req.teacher.id); if (!r) throw new Error('Không tìm thấy buổi chơi.');
  res.json(r);
}));
app.get('/api/sessions/:id/export.:fmt', auth, wrap((req, res) => {
  const r = reports.buildReport(+req.params.id, req.teacher.id); if (!r) throw new Error('Không tìm thấy buổi chơi.');
  const base = `bao-cao-${r.session.code}-${new Date(r.session.created_at).toISOString().slice(0, 10)}`;
  if (req.params.fmt === 'xlsx') { res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); res.setHeader('Content-Disposition', `attachment; filename="${base}.xlsx"`); return res.send(reports.toXlsx(r)); }
  if (req.params.fmt === 'csv') { res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="${base}.csv"`); return res.send(reports.toCsv(r)); }
  if (req.params.fmt === 'pdf') { res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `attachment; filename="${base}.pdf"`); return reports.toPdf(r, res); }
  throw new Error('Định dạng không hỗ trợ.');
}));
app.delete('/api/sessions/:id', auth, wrap((req, res) => { db.prepare('DELETE FROM game_sessions WHERE id=? AND teacher_id=?').run(req.params.id, req.teacher.id); res.json({ ok: true }); }));
app.post('/api/answers/:id/grade', auth, wrap((req, res) => {
  const a = db.prepare('SELECT a.*, g.questions_snapshot, g.teacher_id FROM answers a JOIN game_sessions g ON g.id=a.session_id WHERE a.id=?').get(req.params.id);
  if (!a || a.teacher_id !== req.teacher.id) throw new Error('Không tìm thấy bài làm.');
  const q = JSON.parse(a.questions_snapshot)[a.q_index];
  const pts = Math.max(0, Math.min(q.points, +req.body.points || 0));
  const ratio = q.points ? pts / q.points : 0;
  tx(() => {
    db.prepare('UPDATE answers SET points=?, ratio=?, is_correct=?, graded=1, teacher_comment=? WHERE id=?').run(pts, ratio, ratio >= 0.5 ? 1 : 0, String(req.body.comment || '').slice(0, 2000), a.id);
    const sum = db.prepare('SELECT SUM(points+speed_bonus) s FROM answers WHERE player_id=?').get(a.player_id).s || 0;
    db.prepare('UPDATE session_players SET knowledge=? WHERE id=?').run(sum, a.player_id);
  });
  res.json({ ok: true });
}));

// ---------------- Chế độ tự học (công khai, không cần tài khoản) ----------------
function practiceSet(code) {
  const s = db.prepare('SELECT * FROM question_sets WHERE practice_code=? AND practice_enabled=1').get(String(code));
  if (!s) throw new Error('Mã tự học không tồn tại hoặc đã bị tắt.');
  return s;
}
// Tự học với bộ ba: thẻ đầu của mỗi bộ + hai nhóm lựa chọn (thẻ đúng lẫn với thẻ của bộ khác và thẻ gây nhiễu).
// Lựa chọn chỉ mang mã băm – trình duyệt không biết thẻ nào đúng cho tới khi gửi kiểm tra.
const ptok = (key, s, i) => crypto.createHmac('sha256', PRACTICE_SECRET).update(`${key}:${s}:${i}`).digest('base64url').slice(0, 12);
const PRACTICE_SECRET = crypto.randomBytes(16);
function practiceTriads(s) {
  const qs = db.prepare('SELECT * FROM questions WHERE set_id=? ORDER BY position, id').all(s.id).map(qRow);
  return { qs, triads: checkTriads(qs).triads };
}
app.get('/api/practice/:code', wrap((req, res) => {
  const s = practiceSet(req.params.code);
  const { triads } = practiceTriads(s); const key = `P:${s.id}`;
  const pick = (arr, n, seed) => arr.map((x, i) => [crypto.createHash('md5').update(seed + ':' + i).digest().readUInt32BE(0), x]).sort((a, b) => a[0] - b[0]).slice(0, n).map(x => x[1]);
  const items = triads.map((t, j) => {
    const choices = {};
    for (const sl of [1, 2]) {
      const others = pick(triads.map((o, k) => ({ o, k })).filter(x => x.k !== j && C.normCard(x.o.parts[sl].text) !== C.normCard(t.parts[sl].text)), 3, `${key}:${j}:${sl}`)
        .map(x => ({ tok: ptok(key, sl, `${j}:o${x.k}`), text: x.o.parts[sl].text, media: x.o.parts[sl].media || null }));
      const dec = (t.decoys || []).filter(d => d.slot === sl).slice(0, 2).map((d, i) => ({ tok: ptok(key, sl, `${j}:d${i}`), text: d.text, media: null }));
      choices[sl] = pick([{ tok: ptok(key, sl, `${j}:ok`), text: t.parts[sl].text, media: t.parts[sl].media || null }, ...dec, ...others], 5, `${key}:${j}:${sl}:mix`);
    }
    return { id: j, kind: t.kind, level: t.level, points: t.points, mine: { text: t.parts[0].text, media: t.parts[0].media || null }, choices };
  });
  res.json({ title: s.title, subject: s.subject, grade: s.grade, triads: items, questions: items });
}));
app.post('/api/practice/:code/check', wrap((req, res) => {
  const s = practiceSet(req.params.code);
  const { triads } = practiceTriads(s); const j = +req.body.qid; const t = triads[j];
  if (!t) throw new Error('Không tìm thấy bộ thẻ.');
  const key = `P:${s.id}`; const picks = Array.isArray(req.body.picks) ? req.body.picks : [];
  const hits = [1, 2].filter((sl, i) => picks[i] === ptok(key, sl, `${j}:ok`)).length;
  res.json({ correct: hits === 2, hits, ratio: hits / 2, points: hits === 2 ? t.points : 0, okTokens: [ptok(key, 1, `${j}:ok`), ptok(key, 2, `${j}:ok`)],
    parts: t.parts.map((p, sl) => ({ name: C.slotName(t.kind, sl), text: p.text, media: p.media || null })), explanation: t.explanation || '' });
}));
app.post('/api/practice/:code/finish', wrap((req, res) => {
  const s = practiceSet(req.params.code);
  db.prepare('INSERT INTO practice_attempts (set_id,name,student_code,correct,total,knowledge,created_at) VALUES (?,?,?,?,?,?,?)').run(s.id, String(req.body.name || '').slice(0, 60), String(req.body.studentCode || '').slice(0, 30), +req.body.correct || 0, +req.body.total || 0, +req.body.knowledge || 0, now());
  res.json({ ok: true });
}));
app.get('/api/sets/:id/practice-attempts', auth, wrap((req, res) => { ownSet(req, req.params.id); res.json(db.prepare('SELECT * FROM practice_attempts WHERE set_id=? ORDER BY created_at DESC LIMIT 500').all(req.params.id)); }));

// ---------------- Giao diện ----------------
app.use('/vendor/katex', express.static(path.join(ROOT, 'node_modules/katex/dist'), { maxAge: '30d' }));
app.use(express.static(path.join(ROOT, 'public'), { extensions: ['html'], maxAge: 0, setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));
const page = (f) => (req, res) => res.sendFile(path.join(ROOT, 'public', f));
app.get('/giao-vien', page('teacher.html'));
app.get('/trinh-chieu', page('host.html'));
app.get('/tu-hoc', page('solo.html'));
app.get('/play', page('play.html'));
app.get('/health', (req, res) => res.json({ ok: true, rooms: rooms.size, sockets: io.engine.clientsCount, uptime: process.uptime(), backup: require('./persist').status() }));

// ---------------- Socket.IO ----------------
function parseCookie(str) { const o = {}; String(str || '').split(';').forEach(kv => { const i = kv.indexOf('='); if (i > 0) o[kv.slice(0, i).trim()] = decodeURIComponent(kv.slice(i + 1).trim()); }); return o; }
const safe = (fn) => (...args) => { const cb = typeof args[args.length - 1] === 'function' ? args.pop() : () => {}; try { const r = fn(...args); cb(r || { ok: true }); } catch (e) { console.error(e); cb({ error: 'Có lỗi xảy ra, vui lòng thử lại.' }); } };

io.on('connection', (socket) => {
  const teacher = teacherFromToken(parseCookie(socket.handshake.headers.cookie)[COOKIE]);
  // ---- học sinh
  let last = 0;
  const throttle = () => { const t = now(); if (t - last < 120) return true; last = t; return false; };
  const me = () => { const r = rooms.get(socket.data.room); const p = r && r.players.get(socket.data.playerId); return p ? [r, p] : [null, null]; };

  socket.on('player:join', safe((data) => {
    const r = rooms.get(String(data?.code || ''));
    if (!r) return { error: 'Mã phòng không tồn tại hoặc trò chơi đã kết thúc.' };
    const res = r.join(socket, data || {});
    if (res.ok) {
      const p = r.players.get(res.playerId);
      setTimeout(() => { socket.emit('phase', r.phasePayload()); r.sendSelf(p); if (r.phase === 'recap' && p.lastRecap) socket.emit('recap', { ...p.lastRecap, restored: true }); if (r.results) socket.emit('final', r.personalFinal(p)); }, 30);
    }
    return res;
  }));
  const R = (name, fn, thr) => socket.on(name, safe((arg) => { if (thr && throttle()) return { error: 'Thao tác quá nhanh.' }; const [r, p] = me(); if (!r) return { error: 'Mất kết nối phòng.' }; return fn(r, p, arg); }));
  R('player:look', (r, p, look) => r.setLook(p, look));
  R('player:link', (r, p, d) => r.link(p, d || {}), true);
  R('player:dismiss', (r, p, d) => r.dismiss(p, d || {}));
  // ---- tự học: một chuyến phiêu lưu riêng cho một học sinh, không lưu vào lịch sử lớp
  socket.on('solo:join', safe((d) => {
    const s = db.prepare('SELECT * FROM question_sets WHERE practice_code=? AND practice_enabled=1').get(String(d?.practiceCode || ''));
    if (!s) return { error: 'Mã tự học không tồn tại hoặc đã bị tắt.' };
    if (rooms.has(socket.data.room) && rooms.get(socket.data.room).solo) { rooms.get(socket.data.room).destroy(); rooms.delete(socket.data.room); }
    const questions = db.prepare('SELECT * FROM questions WHERE set_id=? ORDER BY position, id').all(s.id).map(qRow);
    if (!questions.length) return { error: 'Bộ câu hỏi chưa có câu hỏi.' };
    if (checkTriads(questions).triads.length < 2) return { error: 'Bộ câu hỏi chưa đủ bộ ba thẻ kiến thức để tự học.' };
    const settings = sanitizeSettings({ ...DEFAULT_SETTINGS, rounds: Math.max(1, Math.min(C.MAX_ROUNDS, +d?.count || 3)), showLeaderboard: false });
    const code = 'S' + crypto.randomBytes(6).toString('hex');
    const room = new CipherRoom({ io, code, sessionId: null, teacherId: -1, setTitle: s.title, questions, settings, solo: true });
    rooms.set(code, room);
    const res = room.join(socket, { name: String(d.name || 'Em').slice(0, 40) || 'Em', studentCode: d.studentCode, look: d.look });
    if (res.error) return res;
    const p = room.players.get(res.playerId); room.solo_set = s.id;
    setTimeout(() => { socket.emit('phase', room.phasePayload()); room.sendSelf(p); }, 80);
    return { ...res, code };
  }));
  socket.on('solo:start', safe(() => { const [r] = me(); if (!r || !r.solo) return { error: 'Không có phòng tự học.' }; return r.start(); }));

  // ---- giáo viên (màn hình trình chiếu)
  const hostRoom = () => { const r = rooms.get(socket.data.hostOf); return r && teacher && r.teacherId === teacher.id ? r : null; };
  socket.on('host:join', safe((code) => {
    if (!teacher) return { error: 'Vui lòng đăng nhập tài khoản giáo viên.' };
    const r = rooms.get(String(code));
    if (!r || r.teacherId !== teacher.id) return { error: 'Không tìm thấy phòng của bạn.' };
    socket.data.hostOf = r.code; socket.join(r.hostRoom);
    setTimeout(() => { socket.emit('phase', r.phasePayload()); socket.emit('state', r.hostState()); socket.emit('roster', r.rosterPayload()); }, 30);
    return { ok: true };
  }));
  const H = (name, fn) => socket.on(name, safe((arg) => { const r = hostRoom(); if (!r) return { error: 'Không có quyền điều khiển.' }; r.lastActivity = now(); return fn(r, arg); }));
  H('host:start', (r) => r.start());
  H('host:pause', (r) => r.pause());
  H('host:resume', (r) => r.resume());
  H('host:lock', (r, v) => r.setLock(v));
  H('host:next', (r) => r.next());
  H('host:end', (r) => r.end());
  H('host:finish', (r) => r.finish());
  H('host:kick', (r, id) => r.kick(+id));
  H('host:leaderboard', (r, v) => { r.leaderboardVisible = !!v; r.pushState(true); r.broadcastPhase(); });
  H('host:extend', (r, sec) => r.extend(sec));

  socket.on('disconnect', () => {
    const r = rooms.get(socket.data.room);
    if (r && socket.data.playerId) { r.leave(socket); if (r.solo) { r.destroy(); rooms.delete(r.code); } }
  });
});

// dọn phòng cũ
setInterval(() => {
  for (const [code, r] of rooms) {
    const idle = now() - r.lastActivity;
    if ((r.phase === 'ended' && idle > 2 * 3600e3) || idle > 8 * 3600e3) { r.persistAll(); r.destroy(); rooms.delete(code); }
  }
  db.prepare('DELETE FROM auth_tokens WHERE expires_at<?').run(now());
}, 10 * 60e3).unref();

// ---------------- Bộ thẻ mẫu cho tài khoản mới ----------------
function triadSet(teacherId, meta, list) {
  const info = db.prepare('INSERT INTO question_sets (teacher_id,title,subject,grade,topic,lesson,description,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(teacherId, meta.title, meta.subject, meta.grade, meta.topic, 'Bài mẫu', meta.description, now(), now());
  const sid = Number(info.lastInsertRowid);
  list.forEach(([kind, a, b, c, decoys, level], i) => {
    const part = (x) => (typeof x === 'object' ? x : { text: x });
    insertQuestion(sid, Q.normalizeQuestion({ type: 'triad', level: level || 1, points: 100, time_limit: 60, data: { kind, parts: [part(a), part(b), part(c)], decoys: (decoys || []).map(([slot, text]) => ({ slot, text })) } }), i);
  });
}
function createSampleSet(teacherId) {
  triadSet(teacherId, { title: 'Bộ mẫu: Mật mã Tin học 6 phút', subject: 'Tin học', grade: 'Lớp 6–7', topic: 'Lập trình Python cơ bản', description: '15 bộ ba thẻ: câu hỏi – đáp án – giải thích, đoạn mã – kết quả – giải thích, khái niệm – định nghĩa – ví dụ. Phù hợp 45 học sinh, 3 vòng.' }, [
    ['qa', 'Hàm nào dùng để hiển thị dữ liệu trong Python?', '`print()`', 'Hàm xuất dữ liệu ra màn hình.', [[1, '`show()`']]],
    ['qa', 'Hàm nào dùng để nhập dữ liệu từ bàn phím?', '`input()`', 'Hàm đọc một dòng người dùng gõ vào và trả về một chuỗi.', [[1, '`read()`']]],
    ['code', '```\nprint(7 // 2)\n```', '3', 'Phép `//` chia lấy phần nguyên.', [[1, '3.5']], 2],
    ['code', '```\nprint(7 % 2)\n```', '1', 'Phép `%` lấy phần dư của phép chia.', [[1, '0']], 2],
    ['code', "```\nx = 'Tin'\nprint(x * 2)\n```", 'TinTin', 'Nhân một chuỗi với số nguyên sẽ lặp lại chuỗi đó.', [[1, 'Tin2']], 2],
    ['code', "```\nfor i in range(3):\n    print('A', end='')\n```", 'AAA', '`range(3)` cho i = 0, 1, 2 nên vòng lặp chạy đúng 3 lần.', [[1, 'AAAA']], 3],
    ['concept', 'Biến', 'Tên dùng để lưu trữ một giá trị trong chương trình', '`diem = 9`'],
    ['concept', 'Vòng lặp', 'Cấu trúc lặp lại một khối lệnh nhiều lần', '`for i in range(5):`'],
    ['concept', 'Câu lệnh rẽ nhánh', 'Cấu trúc chọn lệnh để thực hiện tùy theo điều kiện đúng hay sai', '`if diem >= 5:`', null, 2],
    ['concept', 'Thuật toán', 'Dãy hữu hạn các bước để giải quyết một bài toán', 'Các bước pha một cốc nước chanh'],
    ['qa', 'Giá trị 3.14 thuộc kiểu dữ liệu nào?', '`float` (số thực)', 'Số có phần thập phân được lưu dưới kiểu số thực.', [[1, '`int` (số nguyên)']]],
    ['qa', 'Đơn vị nhỏ nhất để lưu trữ thông tin trong máy tính là gì?', 'Bit', 'Một bit chỉ nhận một trong hai giá trị 0 hoặc 1.'],
    ['qa', '1 byte bằng bao nhiêu bit?', '8 bit', 'Một byte gồm 8 bit, biểu diễn được 256 giá trị khác nhau.', [[1, '16 bit']]],
    ['qa', 'Phần mềm nào dùng để truy cập các trang web?', 'Trình duyệt web', 'Trình duyệt tải và hiển thị trang web từ Internet.'],
    ['case', 'Em nhận được tin nhắn lạ yêu cầu gửi mật khẩu tài khoản', 'Không gửi, báo cho thầy cô hoặc bố mẹ', 'Đó có thể là lừa đảo nhằm chiếm đoạt tài khoản.', null, 2],
  ]);
  triadSet(teacherId, { title: 'Bộ mẫu: Đủ 7 kiểu bộ ba', subject: 'Tổng hợp', grade: 'Lớp 6', topic: 'Ôn tập liên môn', description: 'Minh họa đủ 7 kiểu ghép: câu hỏi, khái niệm, hình ảnh, đoạn mã, sự kiện, bài toán, tình huống. Thầy cô có thể sửa lại cho môn học của mình.' }, [
    ['qa', 'Hành tinh nào gần Mặt Trời nhất?', 'Sao Thủy', 'Sao Thủy có quỹ đạo nhỏ nhất quanh Mặt Trời.', [[1, 'Sao Kim']]],
    ['qa', 'Thủ đô của Việt Nam là thành phố nào?', 'Hà Nội', 'Hà Nội là trung tâm chính trị – hành chính của cả nước.'],
    ['concept', 'Số nguyên tố', 'Số tự nhiên lớn hơn 1 chỉ có hai ước là 1 và chính nó', '2, 3, 5, 7, 11', [[2, '1, 4, 9, 15']]],
    ['concept', 'Quang hợp', 'Quá trình cây xanh dùng ánh sáng để tạo chất hữu cơ và thải ra khí oxi', 'Lá cây xanh tốt dưới ánh nắng'],
    ['image', { text: '', media: { type: 'image', url: '/mau/he-mat-troi.png' } }, 'Hệ Mặt Trời', 'Giúp hình dung vị trí các hành tinh quay quanh Mặt Trời'],
    ['image', { text: '', media: { type: 'image', url: '/mau/nhiet-ke.svg' } }, 'Nhiệt kế', 'Đo nhiệt độ của cơ thể hoặc của môi trường'],
    ['image', { text: '', media: { type: 'image', url: '/mau/kinh-lup.svg' } }, 'Kính lúp', 'Phóng to vật nhỏ để quan sát rõ hơn'],
    ['code', '```\nprint(2 ** 3)\n```', '8', '`**` là phép lũy thừa: 2 mũ 3 bằng 8.', [[1, '6']], 2],
    ['code', "```\nprint(len('Hello'))\n```", '5', '`len()` đếm số kí tự của chuỗi.', null, 2],
    ['event', 'Chiến thắng Điện Biên Phủ', 'Năm 1954', 'Kết thúc thắng lợi cuộc kháng chiến chống thực dân Pháp', [[1, 'Năm 1975']]],
    ['event', 'Chủ tịch Hồ Chí Minh đọc Tuyên ngôn Độc lập', 'Ngày 2/9/1945', 'Khai sinh nước Việt Nam Dân chủ Cộng hòa'],
    ['math', 'Diện tích hình chữ nhật dài 8 cm, rộng 5 cm', '$S = a \\times b$', '40 cm²', [[2, '26 cm²']], 2],
    ['math', 'Chu vi hình vuông có cạnh 6 cm', '$P = 4 \\times a$', '24 cm', [[2, '36 cm']], 2],
    ['case', 'Thấy bạn bị ngã chảy máu ở sân trường', 'Báo ngay cho thầy cô hoặc nhân viên y tế', 'Để bạn được sơ cứu đúng cách và kịp thời'],
    ['case', 'Phát hiện vòi nước trong nhà vệ sinh bị rò rỉ', 'Khóa van nước và báo cho nhà trường', 'Tiết kiệm nước và tránh hư hỏng'],
  ]);
}
function createFullSample() { /* các bộ mẫu được tạo trong createSampleSet */ }

server.listen(PORT, () => console.log(`Mật Mã 45 – Cuộc Truy Tìm Đồng Đội đang chạy tại http://localhost:${PORT}`));
module.exports = { app, server, rooms };
