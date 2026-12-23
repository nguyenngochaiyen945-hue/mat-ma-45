// Phòng chơi Mật Mã 45 – Cuộc Truy Tìm Đồng Đội.
// Nhịp chơi: hướng dẫn → (phát thẻ → truy tìm đồng đội → giải mã) × N vòng → lắp ráp khổng lồ → kết quả.
// Máy chủ chia cụm, phát thẻ bí mật, chấm từng lựa chọn, chuyển yêu cầu kết nối giữa các bạn và chỉ xác nhận
// một bộ ba khi cả ba người giữ thẻ đều tự chọn đúng. Thiếu người thì thẻ do hệ thống giữ – không có học sinh giả.
'use strict';
const crypto = require('crypto');
const { db } = require('../db');
const Q = require('../questions');
const C = require('../../public/js/shared/cipher.mjs');
const { sanitizeLook, DEFAULT_SETTINGS } = require('./catalog');

const GRACE_MS = 1500;
const AWAY_MS = 12000;          // vắng mặt lâu hơn mức này thì thẻ của bạn được coi như thẻ hệ thống khi xác nhận bộ ba
const now = () => Date.now();
const r2 = (v) => Math.round(v * 100) / 100;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rid = () => crypto.randomBytes(6).toString('base64url');
const cryptoRng = () => crypto.randomInt(0, 2 ** 31) / 2 ** 31;

const stmt = {
  insPlayer: db.prepare(`INSERT INTO session_players (session_id, player_key, name, student_code, hero, team, joined_at) VALUES (?,?,?,?,?,?,?)`),
  updPlayer: db.prepare(`UPDATE session_players SET name=?, hero=?, knowledge=?, correct=?, wrong=?, answered=?, total_time_ms=?, best_streak=?, coins=?, popped=?, gold=?, energy=?, race_detail=? WHERE id=?`),
  delPlayer: db.prepare(`DELETE FROM session_players WHERE id=?`),
  insAnswer: db.prepare(`INSERT INTO answers (session_id, player_id, q_index, question_id, round, answer, ratio, is_correct, points, speed_bonus, time_ms, needs_grading, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`),
  sessStatus: db.prepare(`UPDATE game_sessions SET status=?, started_at=COALESCE(started_at, ?), ended_at=?, boss_defeated=? WHERE id=?`),
  sessCase: db.prepare('UPDATE game_sessions SET case_info=? WHERE id=?'),
};

// Chuyển câu hỏi trong ngân hàng thành bộ ba thẻ. Bộ ba soạn sẵn dùng trực tiếp; câu trắc nghiệm / trả lời ngắn /
// điền khuyết có lời giải thích được chuyển thành Câu hỏi – Đáp án – Giải thích (phương án sai trở thành thẻ gây nhiễu).
function toTriad(q, qi) {
  const d = q.data || {};
  const base = { qi, id: q.id || null, points: q.points ?? 100, level: q.level || 1 };
  if (q.type === 'triad') return { ...base, kind: d.kind || 'qa', parts: d.parts, decoys: d.decoys || [], explanation: d.explanation || '' };
  const exp = String(d.explanation || '').trim(); if (!exp) return null;
  const img = d.media && d.media.type === 'image' ? d.media : null;
  if (q.type === 'single' || (q.type === 'media' && img)) {
    const ok = d.options[d.correct]; if (!ok || !ok.text) return null;
    return { ...base, kind: 'qa', parts: [{ text: d.text, media: img }, { text: ok.text, media: null }, { text: exp, media: null }], decoys: d.options.filter((o, i) => i !== d.correct && o.text).slice(0, 3).map(o => ({ slot: 1, text: o.text })), explanation: '' };
  }
  if (q.type === 'short') return { ...base, kind: 'qa', parts: [{ text: d.text, media: img }, { text: d.accepted[0], media: null }, { text: exp, media: null }], decoys: [], explanation: '' };
  if (q.type === 'fill') {
    const p = Q.parseBlanks(d.text); if (p.blanks.length !== 1) return null;
    return { ...base, kind: 'qa', parts: [{ text: p.display.replace('{{0}}', '____'), media: img }, { text: p.blanks[0][0], media: null }, { text: exp, media: null }], decoys: [], explanation: '' };
  }
  return null;
}
// Kiểm tra bộ thẻ trước khi chơi: thẻ trống, thẻ trùng nội dung (dễ gây nhầm lẫn), câu không chuyển được.
function checkTriads(questions) {
  const triads = []; const skipped = [];
  questions.forEach((q, i) => { const t = toTriad(q, i); if (t) triads.push(t); else skipped.push({ index: i + 1, type: q.type, reason: q.type === 'triad' ? 'Bộ ba chưa đủ ba thẻ' : ['single', 'short', 'fill', 'media'].includes(q.type) ? 'Thiếu lời giải thích (cần cho thẻ giải thích)' : 'Dạng câu hỏi này không chuyển được thành bộ ba' }); });
  const dupes = [];
  for (let s = 0; s < 3; s++) {
    const seen = new Map();
    triads.forEach((t, j) => {
      const k = C.normCard(t.parts[s].text) + (t.parts[s].media ? '#' + t.parts[s].media.url : '');
      if (!k) return;
      if (seen.has(k)) dupes.push({ slot: s, text: t.parts[s].text || '[hình]', a: triads[seen.get(k)].qi + 1, b: t.qi + 1 }); else seen.set(k, j);
    });
  }
  // thẻ nhiễu trùng với chính thẻ đúng của bộ ba → học sinh không thể phân biệt
  const decoyClash = [];
  triads.forEach(t => (t.decoys || []).forEach(dc => { if (C.normCard(dc.text) && C.normCard(dc.text) === C.normCard(t.parts[dc.slot].text)) decoyClash.push({ index: t.qi + 1, text: dc.text }); }));
  return { triads, skipped, dupes, decoyClash };
}

class CipherRoom {
  constructor({ io, code, sessionId, teacherId, setTitle, questions, settings, solo = false }) {
    this.io = io; this.code = code; this.sessionId = sessionId; this.teacherId = teacherId; this.setTitle = setTitle; this.solo = solo;
    this.settings = { ...DEFAULT_SETTINGS, ...settings };
    this.questions = questions;
    const chk = checkTriads(questions);
    this.triads = chk.triads; this.dupeKeys = this.buildDupeKeys();
    this.seed = crypto.randomInt(1, 2 ** 31);
    this.rounds = clamp(this.settings.rounds || C.DEFAULTS.rounds, 1, C.MAX_ROUNDS);
    const hasMystery = this.triads.some(t => t.kind === 'code' || t.kind === 'image' || t.parts.some(p => p.media));
    this.twists = C.planTwists(this.rounds, this.seed, { hasMystery, noise: this.settings.noise !== false });
    this.giant = C.pickGiant(this.settings.giant, this.seed);
    this.players = new Map(); this.byKey = new Map();
    this.phase = 'lobby'; this.phaseAt = now(); this.phaseUntil = 0; this.locked = false; this.paused = false; this.pausedAt = 0; this.pausedRemain = -1;
    this.createdAt = now(); this.lastActivity = now(); this.timer = null; this.timerFn = null; this.timerAt = 0;
    this.round = 0; this.rd = null; this.history = []; this.results = null; this.finale = null;
    this.triadStats = new Map();   // qi → thống kê nhầm lẫn
    this.links = []; this.possible = 0;
    this.leaderboardVisible = this.settings.showLeaderboard;
    this.slowTimer = setInterval(() => this.slowTick(), 400); this.slowTimer.unref?.();
  }
  get rid() { return `room:${this.code}`; }
  get hostRoom() { return `host:${this.code}`; }
  dbOn() { return !!this.sessionId; }
  huntSec() { return clamp(this.settings.huntSec || C.DEFAULTS.huntSec, 20, 300); }
  maxAttempts() { return clamp(this.settings.attempts || C.DEFAULTS.attempts, 1, 5); }
  connectedPlayers() { return [...this.players.values()].filter(p => p.connected); }
  present(p) { return p && (p.connected || now() - (p.leftAt || 0) < AWAY_MS); }
  // các bộ ba có thẻ trùng nội dung với nhau → không đặt chung một cụm
  buildDupeKeys() {
    const keys = this.triads.map(t => t.parts.map(p => C.normCard(p.text) + (p.media ? '#' + p.media.url : '')));
    return (a, b) => { for (let s = 0; s < 3; s++) if (keys[a][s] && keys[a][s] === keys[b][s]) return true; return false; };
  }

  // ---------------- Người chơi ----------------
  newPlayer({ name, studentCode, look }) {
    const key = crypto.randomBytes(18).toString('base64url');
    let id;
    if (this.dbOn()) id = Number(stmt.insPlayer.run(this.sessionId, key, name, studentCode || '', JSON.stringify(look), -1, now()).lastInsertRowid);
    else id = this.players.size + 1;
    const p = {
      id, key, name, studentCode: studentCode || '', look, socketId: null, connected: false, leftAt: 0,
      knowledge: 0, correct: 0, wrong: 0, played: 0, attemptsTotal: 0, totalTime: 0, streak: 0, bestStreak: 0,
      links: 0, perfect: 0, golden: 0, items: [], ratios: [], roles: [], seen: new Set(), rs: null, lastRecap: null, log: [],
    };
    this.players.set(p.id, p); this.byKey.set(key, p);
    return p;
  }
  persist(p) {
    if (!this.dbOn()) return;
    stmt.updPlayer.run(p.name, JSON.stringify(p.look), r2(p.knowledge), p.correct, p.wrong, p.played, p.totalTime, p.bestStreak, p.links, p.perfect, p.golden, p.attemptsTotal,
      JSON.stringify({ items: p.items, ratios: p.ratios, log: p.log }).slice(0, 8000), p.id);
  }
  persistAll() { if (!this.dbOn()) return; db.exec('BEGIN'); try { for (const p of this.players.values()) this.persist(p); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); console.error(e); } }

  join(socket, { name, studentCode, look, key }) {
    this.lastActivity = now();
    let p = key ? this.byKey.get(key) : null;
    if (!p) {
      if (this.phase === 'ended') return { error: 'Trò chơi đã kết thúc.' };
      if (this.locked) return { error: 'Phòng đã khóa. Hãy nhờ giáo viên mở khóa.' };
      name = String(name || '').trim().slice(0, 40);
      if (!name) return { error: 'Vui lòng nhập tên hoặc biệt danh.' };
      if (this.settings.requireStudentCode && !String(studentCode || '').trim()) return { error: 'Vui lòng nhập mã học sinh.' };
      if (this.players.size >= (this.solo ? 1 : 200)) return { error: 'Phòng đã đủ người chơi.' };
      p = this.newPlayer({ name, studentCode: String(studentCode || '').trim().slice(0, 30), look: sanitizeLook(look) });
    }
    if (p.socketId && p.socketId !== socket.id) {
      const old = this.io.sockets.sockets.get(p.socketId);
      if (old) { old.emit('kicked', { reason: 'Em vừa vào từ thiết bị khác.' }); old.leave(this.rid); old.data.playerId = null; }
    }
    p.socketId = socket.id; p.connected = true; p.leftAt = 0;
    socket.join(this.rid); socket.data.room = this.code; socket.data.playerId = p.id;
    // vào muộn giữa vòng: nhận một thẻ đang do hệ thống giữ (nếu có)
    if (this.rd && ['deal', 'hunt'].includes(this.phase) && !p.rs) this.lateSeat(p);
    this.fx({ type: 'join', id: p.id, name: p.name, avatar: p.look.avatar });
    this.pushState(); this.pushRoster();
    setTimeout(() => this.sendSelf(p), 60);
    return { ok: true, key: p.key, playerId: p.id };
  }
  leave(socket) {
    const p = this.players.get(socket.data.playerId);
    if (p && p.socketId === socket.id) { p.connected = false; p.leftAt = now(); this.pushState(); }
  }
  kick(id) {
    const p = this.players.get(id); if (!p) return;
    const s = p.socketId && this.io.sockets.sockets.get(p.socketId);
    if (s) { s.emit('kicked', { reason: 'Giáo viên đã mời em rời phòng (có thể do tên chưa đúng). Hãy tham gia lại.' }); s.leave(this.rid); s.data.playerId = null; }
    if (p.rs && this.rd) { const card = this.cardOf(p); if (card) card.holder = null; this.checkCluster(p.rs.cluster); }
    this.players.delete(id); this.byKey.delete(p.key);
    if (this.phase === 'lobby' && this.dbOn()) stmt.delPlayer.run(id);
    this.pushState(); this.pushRoster();
  }
  setLook(p, look) {
    if (!['lobby', 'intro'].includes(this.phase)) return { error: 'Chỉ đổi nhân vật khi đang ở phòng chờ.' };
    p.look = sanitizeLook(look); this.persist(p); this.pushState(); this.pushRoster(); this.sendSelf(p);
    return { ok: true };
  }

  // ---------------- Hẹn giờ ----------------
  schedule(ms, fn) { clearTimeout(this.timer); this.timerFn = fn; this.timerAt = now() + ms; this.timer = setTimeout(() => { this.timer = null; if (!this.paused) fn(); }, ms); }
  unschedule() { clearTimeout(this.timer); this.timer = null; this.timerFn = null; this.timerAt = 0; }
  go(phase, ms, fn, extra) {
    this.phase = phase; this.phaseAt = now(); this.phaseUntil = ms ? now() + ms : 0; this.lastActivity = now();
    if (ms) this.schedule(ms, fn); else this.unschedule();
    this.broadcastPhase(extra); this.broadcastSelves(); this.pushState(true);
  }

  // ---------------- Điều khiển của giáo viên ----------------
  start() {
    if (this.phase !== 'lobby') return;
    if (!this.players.size) return { error: 'Chưa có học sinh nào tham gia.' };
    if (this.triads.length < 2) return { error: 'Bộ câu hỏi cần ít nhất 2 bộ ba thẻ kiến thức.' };
    if (this.dbOn()) stmt.sessStatus.run('running', now(), null, 0, this.sessionId);
    this.persistAll(); this.saveCase();
    this.go('intro', (this.solo ? 8 : C.DEFAULTS.introSec) * 1000, () => this.startRound(), { intro: { startAt: now() + 300, giant: this.giant, rounds: this.rounds, twists: this.twists } });
  }
  pause() {
    if (this.paused || !['deal', 'hunt', 'recap'].includes(this.phase)) return;
    this.paused = true; this.pausedAt = now(); this.pausedRemain = this.timerAt ? Math.max(0, this.timerAt - now()) : -1; clearTimeout(this.timer);
    this.broadcastPhase(); this.pushState(true);
  }
  resume() {
    if (!this.paused) return;
    const dur = now() - this.pausedAt; this.paused = false;
    if (this.phaseUntil) this.phaseUntil += dur;
    if (this.rd) { this.rd.huntUntil += dur; if (this.rd.shuffleAt) this.rd.shuffleAt += dur; }
    if (this.timerFn && this.pausedRemain >= 0) this.schedule(this.pausedRemain, this.timerFn);
    this.broadcastPhase(); this.broadcastSelves(); this.pushState(true);
  }
  setLock(v) { this.locked = !!v; this.pushState(true); }
  next() {
    if (this.paused) return { error: 'Trò chơi đang tạm dừng.' };
    if (now() - this.phaseAt < 800) return { error: 'Vừa chuyển bước, vui lòng bấm lại sau giây lát.' };
    if (['lobby', 'ended'].includes(this.phase)) return;
    if (this.phase === 'results') return this.finish();
    const fn = this.timerFn; this.unschedule(); if (fn) fn();
  }
  extend(sec) {
    if (!this.phaseUntil || !this.timerFn || this.paused || this.phase !== 'hunt') return;
    const ms = (+sec || 15) * 1000; this.phaseUntil += ms; this.rd.huntUntil += ms;
    this.schedule(this.phaseUntil - now(), this.timerFn); this.broadcastPhase(); this.broadcastSelves();
  }
  // kết thúc sớm: chốt vòng hiện tại rồi vào màn lắp ráp; bấm lần nữa → kết quả
  end() {
    if (['lobby', 'results', 'ended'].includes(this.phase)) return;
    this.paused = false;
    if (this.phase === 'finale') return this.toResults();
    if (this.rd && !this.rd.closed) this.closeRound(true);
    return this.startFinale();
  }
  finish() {
    this.unschedule(); this.phase = 'ended'; this.phaseUntil = 0; this.persistAll();
    if (this.dbOn()) stmt.sessStatus.run('ended', now(), now(), this.finale && this.finale.rate >= 0.7 ? 1 : 0, this.sessionId);
    this.broadcastPhase(); this.pushState(true);
  }
  destroy() { clearInterval(this.slowTimer); clearTimeout(this.timer); }

  // ---------------- Chia cụm và phát thẻ ----------------
  pickTriads(members, T, twist, r) {
    const n = this.triads.length; const chosen = [];
    const seenBy = (ti) => members.reduce((s, p) => s + (p.seen.has(ti) ? 1 : 0), 0);
    const pref = (ti) => { const t = this.triads[ti]; return twist === 'mystery' && (t.kind === 'code' || t.kind === 'image' || t.parts.some(x => x.media)) ? -0.6 : 0; };
    const order = C.shuffled([...Array(n).keys()], r).sort((a, b) => (seenBy(a) + pref(a)) - (seenBy(b) + pref(b)));
    for (const ti of order) { if (chosen.length >= T) break; if (chosen.some(c => this.dupeKeys(c, ti))) continue; chosen.push(ti); }
    for (const ti of order) { if (chosen.length >= T) break; if (!chosen.includes(ti)) chosen.push(ti); }
    return chosen;
  }
  startRound() {
    if (this.round >= this.rounds) return this.startFinale();
    this.round++;
    const twist = this.twists[this.round - 1] || 'none';
    const r = C.rng(crypto.randomInt(1, 2 ** 31));
    const humans = C.shuffled([...this.players.values()].filter(p => this.present(p)), cryptoRng);
    const maxT = Math.max(2, this.triads.length);
    const target = Math.min(this.settings.clusterSize || C.DEFAULTS.clusterSize, maxT * 3);
    const sizes = this.solo ? [humans.length] : C.clusterSizes(humans.length, target);
    const clusters = []; let off = 0; let codeSeed = crypto.randomInt(1, 2 ** 31);
    sizes.forEach((size, ci) => {
      const members = humans.slice(off, off + size); off += size;
      const T = Math.min(maxT, this.solo ? 3 : C.triadsFor(size));
      const tis = this.pickTriads(members, T, twist, r);
      // vị trí thẻ: (bộ ba j, loại s); thiếu người thì các thẻ cuối do hệ thống giữ, rải đều giữa các bộ ba
      const positions = []; for (let s = 0; s < 3; s++) for (let j = 0; j < tis.length; j++) positions.push({ j, s });
      const humanPos = positions.slice(0, Math.min(size, positions.length));
      const holders = new Map(); const pool = members.slice();
      for (const pos of humanPos) {
        // đổi vai trò giữa các vòng: ưu tiên loại thẻ mà bạn chưa giữ ở vòng trước
        let k = pool.findIndex(p => p.roles[p.roles.length - 1] !== pos.s && !p.roles.includes(pos.s));
        if (k < 0) k = pool.findIndex(p => p.roles[p.roles.length - 1] !== pos.s);
        if (k < 0) k = 0;
        const [p] = pool.splice(k, 1); holders.set(`${pos.j}:${pos.s}`, p);
      }
      const golden = twist === 'golden' ? Math.floor(r() * tis.length) : -1;
      const cards = [];
      tis.forEach((ti, j) => { for (let s = 0; s < 3; s++) { const h = holders.get(`${j}:${s}`); cards.push({ id: rid(), code: '', slot: s, j, ti, holder: h ? h.id : null, decoy: false, golden: j === golden }); } });
      // thẻ gây nhiễu: ưu tiên thẻ nhiễu giáo viên soạn, nếu không có thì mượn thẻ của bộ ba khác không có trong cụm
      if (twist === 'noise') {
        const used = new Set(cards.map(c => C.normCard(this.triads[c.ti].parts[c.slot].text)));
        const pool2 = [];
        tis.forEach(ti => (this.triads[ti].decoys || []).forEach(dc => pool2.push({ slot: dc.slot, text: dc.text })));
        C.shuffled(this.triads.map((t, i) => i).filter(i => !tis.includes(i)), r).forEach(i => { const s = 1 + Math.floor(r() * 2); if (this.triads[i].parts[s].text) pool2.push({ slot: s, text: this.triads[i].parts[s].text, media: this.triads[i].parts[s].media }); });
        let added = 0;
        for (const dc of C.shuffled(pool2, r)) {
          if (added >= Math.min(3, Math.max(1, Math.ceil(tis.length / 2)))) break;
          const k = C.normCard(dc.text); if (!k || used.has(k)) continue; used.add(k);
          cards.push({ id: rid(), code: '', slot: dc.slot, j: -1, ti: -1, holder: null, decoy: true, golden: false, text: dc.text, media: dc.media || null }); added++;
        }
      }
      const codes = C.cardCodes(cards.length, codeSeed++); C.shuffled(cards, r).forEach((c, i) => { c.code = codes[i]; });
      const cl = { idx: ci, name: C.CLUSTER_NAMES[ci % C.CLUSTER_NAMES.length] + (ci >= C.CLUSTER_NAMES.length ? ' ' + (Math.floor(ci / C.CLUSTER_NAMES.length) + 1) : ''), color: C.CLUSTER_COLORS[ci % C.CLUSTER_COLORS.length],
        members: members.map(p => p.id), tis, cards: C.shuffled(cards, r), linked: new Map() };
      clusters.push(cl);
      for (const c of cl.cards) {
        if (c.holder == null) continue; const p = this.players.get(c.holder);
        p.rs = { round: this.round, cluster: ci, card: c.id, picks: null, attempts: 0, correct: false, points: 0, requests: [], linked: false, at: 0, out: false };
        p.roles.push(c.slot); p.seen.add(c.ti); p.played++;
      }
    });
    for (const p of this.players.values()) if (!humans.includes(p)) p.rs = null;
    this.rd = { round: this.round, twist, clusters, huntStart: 0, huntUntil: 0, closed: false, shuffleAt: 0, shuffled: false, combo: { at: 0, n: 0 } };
    for (const cl of clusters) cl.tis.forEach((ti, j) => { if (this.humansOf(cl, j).length) this.possible++; });
    this.go('deal', (this.solo ? 3 : C.DEFAULTS.dealSec) * 1000, () => this.startHunt(), { deal: { round: this.round, twist, clusters: clusters.length } });
  }
  lateSeat(p) {
    const rd = this.rd; if (!rd || rd.closed) return;
    for (const cl of rd.clusters) {
      const c = cl.cards.find(c => !c.decoy && c.holder == null && !cl.linked.has(c.j) && this.humansOf(cl, c.j).length);
      if (!c) continue;
      c.holder = p.id; cl.members.push(p.id);
      p.rs = { round: this.round, cluster: cl.idx, card: c.id, picks: null, attempts: 0, correct: false, points: 0, requests: [], linked: false, at: 0, out: false };
      p.roles.push(c.slot); p.seen.add(c.ti); p.played++;
      return;
    }
  }
  startHunt() {
    const rd = this.rd; const ms = this.huntSec() * 1000;
    rd.huntStart = now(); rd.huntUntil = now() + ms;
    if (rd.twist === 'shuffle') rd.shuffleAt = now() + Math.round(ms * 0.45);
    this.go('hunt', ms + GRACE_MS, () => this.closeRound(), { hunt: { round: rd.round, twist: rd.twist, until: rd.huntUntil } });
  }

  // ---------------- Truy tìm & kết nối ----------------
  cardOf(p) { const rd = this.rd; if (!rd || !p.rs) return null; return rd.clusters[p.rs.cluster]?.cards.find(c => c.id === p.rs.card) || null; }
  humansOf(cl, j) { return cl.cards.filter(c => c.j === j && !c.decoy && c.holder != null).map(c => this.players.get(c.holder)).filter(Boolean); }
  cardText(c) { return c.decoy ? c.text : this.triads[c.ti].parts[c.slot].text; }
  cardMedia(c) { return c.decoy ? c.media || null : this.triads[c.ti].parts[c.slot].media || null; }
  link(p, { round, picks } = {}) {
    const rd = this.rd; const rs = p.rs;
    if (!rd || rd.closed || this.phase !== 'hunt' || this.paused) return { error: 'Hiện chưa mở kết nối.' };
    if (!rs) return { error: 'Em sẽ nhận thẻ ở vòng sau.' };
    if (round !== rd.round || rs.round !== rd.round) return { error: 'Vòng chơi đã thay đổi.' };
    if (rs.correct) return { error: 'Em đã tìm đúng bộ ba rồi!' };
    if (rs.attempts >= this.maxAttempts()) return { error: 'Em đã dùng hết lượt thử của vòng này.' };
    if (now() > rd.huntUntil + GRACE_MS) return { error: 'Đã hết thời gian.' };
    if (!Array.isArray(picks) || picks.length !== 2 || picks[0] === picks[1]) return { error: 'Hãy chọn đúng hai thẻ.' };
    const cl = rd.clusters[rs.cluster]; const mine = this.cardOf(p);
    const chosen = picks.map(id => cl.cards.find(c => c.id === id));
    if (chosen.some(c => !c || c.id === mine.id)) return { error: 'Thẻ không hợp lệ.' };
    const need = [0, 1, 2].filter(s => s !== mine.slot);
    if (chosen.map(c => c.slot).sort().join() !== need.join()) return { error: 'Cần chọn một thẻ của mỗi loại còn thiếu.' };
    const t = now(); rs.attempts++; p.attemptsTotal++;
    const hits = chosen.filter(c => !c.decoy && c.ti === mine.ti && c.j === mine.j).length;
    const correct = hits === 2;
    const tri = this.triads[mine.ti];
    const st = this.statOf(mine.ti); st.attempts++;
    let points = 0, speed = 0;
    if (correct) {
      points = tri.points * C.attemptFactor(rs.attempts) * (mine.golden ? 1.5 : 1); // bộ ba vàng: ×1,5 điểm
      if (this.settings.speedBonus) speed = Math.round(tri.points * 0.2 * clamp((rd.huntUntil - t) / (rd.huntUntil - rd.huntStart), 0, 1));
      rs.correct = true; rs.points = Math.round(points + speed); rs.at = t;
      p.knowledge += points + speed; p.correct++; p.streak++; p.bestStreak = Math.max(p.bestStreak, p.streak); p.ratios.push(r2(C.attemptFactor(rs.attempts)));
      p.totalTime += t - rd.huntStart;
      const it = C.ITEM_ORDER.find(k => !p.items.includes(k)); if (it) { p.items.push(it); rs.item = it; }
      st.correct++; if (rs.attempts === 1) st.firstTry++;
    } else {
      chosen.filter(c => c.decoy || c.ti !== mine.ti || c.j !== mine.j).forEach(c => { const k = this.cardText(c) || '[hình]'; st.wrong.set(k, (st.wrong.get(k) || 0) + 1); if (c.decoy) st.decoyHits++; });
      if (rs.attempts >= this.maxAttempts()) { rs.out = true; p.streak = 0; p.ratios.push(0); p.totalTime += t - rd.huntStart; }
    }
    rs.picks = picks.slice();
    if (this.dbOn()) {
      try { stmt.insAnswer.run(this.sessionId, p.id, tri.qi, tri.id, `v${rd.round}.${rs.attempts}`, JSON.stringify({ mine: mine.code, picks: chosen.map(c => c.code) }), hits / 2, correct ? 1 : 0, points, speed, t - rd.huntStart, 0, t); }
      catch (e) { console.error(e); }
    }
    // gửi yêu cầu kết nối tới những bạn đang giữ hai thẻ được chọn (kể cả khi lựa chọn chưa đúng – các bạn tự phán đoán)
    for (const c of chosen) {
      if (c.holder == null || c.holder === p.id) continue; const h = this.players.get(c.holder); if (!h || !h.rs || h.rs.correct || h.rs.out) continue;
      const other = chosen.find(x => x !== c);
      const req = { id: rid(), from: { id: p.id, name: p.name, avatar: p.look.avatar, color: p.look.color, code: mine.code }, cards: [mine.id, other.id], at: t };
      h.rs.requests = h.rs.requests.filter(x => x.from.id !== p.id).concat(req).slice(-4);
      this.toPlayer(h, 'request', { round: rd.round, ...req });
    }
    this.lastActivity = t;
    this.fx({ type: 'attempt', id: p.id, cluster: rs.cluster, correct, avatar: p.look.avatar });
    if (correct) this.checkTriad(cl, mine.j);
    this.sendSelf(p); this.pushState(); this.maybeAllDone();
    return { ok: true, correct, hits, attemptsLeft: this.maxAttempts() - rs.attempts, points: rs.points, item: rs.item || null };
  }
  dismiss(p, { id } = {}) { if (p.rs) p.rs.requests = p.rs.requests.filter(r => r.id !== id); return { ok: true }; }
  statOf(ti) {
    if (!this.triadStats.has(ti)) this.triadStats.set(ti, { attempts: 0, correct: 0, firstTry: 0, players: 0, decoyHits: 0, wrong: new Map(), linked: 0, groups: 0 });
    return this.triadStats.get(ti);
  }
  // Bộ ba chỉ được xác nhận khi MỌI bạn đang giữ thẻ của nó đều tự chọn đúng (bạn vắng lâu được hệ thống giữ thay).
  checkTriad(cl, j) {
    if (cl.linked.has(j)) return;
    const humans = this.humansOf(cl, j); if (!humans.length) return;
    const solvers = humans.filter(h => h.rs && h.rs.correct);
    if (!solvers.length) return;
    if (!humans.every(h => (h.rs && h.rs.correct) || !this.present(h))) return;
    const t = now(); const rd = this.rd;
    const perfect = solvers.length === humans.length && solvers.every(h => h.rs.attempts === 1);
    const golden = cl.cards.some(c => c.j === j && c.golden);
    const combo = t - rd.combo.at < 8000 ? rd.combo.n + 1 : 1; rd.combo = { at: t, n: combo };
    const link = { round: rd.round, cluster: cl.idx, clusterName: cl.name, color: cl.color, j, ti: cl.tis[j], qi: this.triads[cl.tis[j]].qi, at: t - rd.huntStart, perfect, golden, combo,
      members: solvers.map(h => ({ id: h.id, name: h.name, avatar: h.look.avatar, color: h.look.color })), kind: this.triads[cl.tis[j]].kind };
    cl.linked.set(j, link); this.links.push(link); this.statOf(cl.tis[j]).linked++;
    for (const h of solvers) { h.rs.linked = true; h.links++; if (perfect) h.perfect++; if (golden) h.golden++; this.toPlayer(h, 'linked', { ...link, cards: cl.cards.filter(c => c.j === j).map(c => this.cardView(c)) }); this.sendSelf(h); }
    this.fx({ type: 'link', ...link });
  }
  checkCluster(ci) { const cl = this.rd?.clusters[ci]; if (cl) cl.tis.forEach((_, j) => this.checkTriad(cl, j)); }
  maybeAllDone() {
    const rd = this.rd; if (!rd || rd.closed || this.phase !== 'hunt' || this.paused) return;
    const active = [...this.players.values()].filter(p => p.rs && this.present(p));
    if (active.length && active.every(p => p.rs.correct || p.rs.out) && this.timerAt - now() > 2500) this.schedule(2200, () => this.closeRound());
  }
  closeRound(silent) {
    const rd = this.rd; if (!rd || rd.closed) return;
    rd.closed = true; this.unschedule();
    // bạn vắng mặt đến cuối vòng không làm hỏng liên kết của đồng đội
    rd.clusters.forEach(cl => cl.tis.forEach((_, j) => this.checkTriad(cl, j)));
    const summary = { round: rd.round, twist: rd.twist, clusters: [], links: 0, possible: 0 };
    for (const cl of rd.clusters) {
      const triads = cl.tis.map((ti, j) => {
        const humans = this.humansOf(cl, j); const st = this.statOf(ti); if (humans.length) { st.groups++; st.players += humans.length; }
        return { qi: this.triads[ti].qi, kind: this.triads[ti].kind, humans: humans.length, solved: humans.filter(h => h.rs && h.rs.correct).length, linked: cl.linked.has(j), perfect: !!cl.linked.get(j)?.perfect, golden: cl.cards.some(c => c.j === j && c.golden) };
      });
      const s = { name: cl.name, color: cl.color, size: cl.members.length, system: cl.cards.filter(c => !c.decoy && c.holder == null).length, decoys: cl.cards.filter(c => c.decoy).length, triads };
      summary.clusters.push(s); summary.links += triads.filter(t => t.linked).length; summary.possible += triads.filter(t => t.humans).length;
    }
    this.history.push(summary);
    for (const p of this.players.values()) {
      const rs = p.rs; if (!rs) { p.lastRecap = null; continue; }
      if (!rs.correct && !rs.out) { p.streak = 0; p.ratios.push(0); p.totalTime += this.huntSec() * 1000; }
      if (!rs.correct) p.wrong++;
      const cl = rd.clusters[rs.cluster]; const mine = this.cardOf(p); const tri = this.triads[mine.ti];
      const link = cl.linked.get(mine.j);
      const recap = { round: rd.round, twist: rd.twist, correct: rs.correct, attempts: rs.attempts, points: rs.points, linked: !!link, perfect: !!link?.perfect, golden: mine.golden,
        kind: tri.kind, mySlot: mine.slot, parts: tri.parts.map((x, s) => ({ slot: s, name: C.slotName(tri.kind, s), text: x.text, media: x.media, code: cl.cards.find(c => c.j === mine.j && c.slot === s)?.code })),
        explanation: tri.explanation || '', members: this.humansOf(cl, mine.j).map(h => ({ name: h.name, avatar: h.look.avatar, correct: !!(h.rs && h.rs.correct) })),
        decoys: cl.cards.filter(c => c.decoy).map(c => ({ code: c.code, text: c.text })), cluster: { name: cl.name, color: cl.color, linked: cl.linked.size, total: cl.tis.filter((_, j) => this.humansOf(cl, j).length).length },
        knowledge: Math.round(p.knowledge) };
      p.lastRecap = recap;
      p.log.push({ r: rd.round, s: mine.slot, ok: rs.correct ? 1 : 0, a: rs.attempts, l: link ? 1 : 0, q: tri.qi });
      this.toPlayer(p, 'recap', recap);
    }
    this.persistAll(); this.saveCase();
    if (silent) return;
    this.go('recap', (this.solo ? 8 : C.DEFAULTS.recapSec) * 1000, () => this.startRound(), { recap: summary });
  }

  // ---------------- Lắp ráp khổng lồ & kết quả ----------------
  startFinale() {
    this.unschedule();
    const rate = this.possible ? this.links.length / this.possible : 0;
    this.finale = { giant: this.giant, name: C.GIANTS[this.giant].name, title: C.GIANTS[this.giant].title, pieces: this.links.map(l => ({ cluster: l.cluster, color: l.color, golden: l.golden, perfect: l.perfect, round: l.round })),
      possible: this.possible, links: this.links.length, rate: r2(rate), classTitle: C.classTitle(rate), startAt: now() + 400, className: this.settings.className || '' };
    this.saveCase();
    this.go('finale', (this.solo ? 20 : C.DEFAULTS.finaleSec) * 1000, () => this.toResults(), { finale: this.finale });
  }
  toResults() {
    this.unschedule();
    if (!this.finale) this.startFinaleData();
    this.results = this.buildResults();
    this.persistAll(); this.saveCase();
    for (const p of this.players.values()) this.toPlayer(p, 'final', this.personalFinal(p));
    this.go('results', (this.solo ? 90 : C.DEFAULTS.resultsSec) * 1000, () => this.finish(), { results: this.results });
  }
  startFinaleData() { const rate = this.possible ? this.links.length / this.possible : 0; this.finale = { giant: this.giant, name: C.GIANTS[this.giant].name, title: C.GIANTS[this.giant].title, pieces: [], possible: this.possible, links: this.links.length, rate: r2(rate), classTitle: C.classTitle(rate), startAt: now() }; }
  improvement(p) {
    const r = p.ratios; if (r.length < 2) return 0;
    const h = Math.floor(r.length / 2); const avg = (a) => a.reduce((s, x) => s + x, 0) / (a.length || 1);
    return avg(r.slice(h)) - avg(r.slice(0, h));
  }
  accuracy(p) { return p.played ? p.correct / p.played : 0; }
  confusions(limit = 6) {
    const out = [];
    for (const [ti, st] of this.triadStats) {
      if (!st.players) continue;
      const t = this.triads[ti]; const rate = st.correct / st.players;
      const wrong = [...st.wrong.entries()].sort((a, b) => b[1] - a[1])[0];
      out.push({ qi: t.qi, kind: t.kind, parts: t.parts.map(x => x.text || '[hình]'), slots: (C.KINDS[t.kind] || C.KINDS.qa).slots, rate: Math.round(rate * 100), firstTry: Math.round(st.firstTry / st.players * 100), players: st.players, attempts: st.attempts, commonWrong: wrong ? { text: wrong[0], n: wrong[1] } : null, decoyHits: st.decoyHits });
    }
    return out.sort((a, b) => a.rate - b.rate || a.firstTry - b.firstTry).filter(x => x.rate < 100 || x.firstTry < 60).slice(0, limit);
  }
  buildResults() {
    const ps = [...this.players.values()];
    const card = (p) => ({ id: p.id, name: p.name, avatar: p.look.avatar, color: p.look.color, items: p.items, knowledge: Math.round(p.knowledge), correct: p.correct, played: p.played, accuracy: Math.round(this.accuracy(p) * 100), links: p.links });
    const ranked = ps.slice().sort((a, b) => b.knowledge - a.knowledge || b.correct - a.correct || a.totalTime - b.totalTime).filter(p => p.knowledge > 0);
    const top = ranked.slice(0, 3).map(card); const topIds = new Set(top.map(t => t.id));
    const imp = ps.filter(p => !topIds.has(p.id) && this.improvement(p) > 0.3).sort((a, b) => this.improvement(b) - this.improvement(a))[0];
    const teamers = ps.filter(p => p.links > 0).sort((a, b) => b.links - a.links || b.perfect - a.perfect).slice(0, 6).map(card);
    const perfectLinks = this.links.filter(l => l.perfect).length; const goldenLinks = this.links.filter(l => l.golden).length;
    const played = ps.reduce((s, p) => s + p.played, 0); const corr = ps.reduce((s, p) => s + p.correct, 0);
    return { top, board: ranked.slice(0, 10).map(card), improved: imp ? { ...card(imp), delta: Math.round(this.improvement(imp) * 100) } : null, teamers,
      links: this.links.length, possible: this.possible, rate: this.finale?.rate ?? 0, perfectLinks, goldenLinks, classTitle: this.finale?.classTitle || C.classTitle(0),
      accuracy: played ? Math.round(corr / played * 100) : 0, players: ps.length, rounds: this.history.length, giant: this.giant, giantName: C.GIANTS[this.giant].name,
      confusions: this.confusions(), className: this.settings.className || '' };
  }
  personalFinal(p) {
    const r = this.results || this.buildResults();
    const rank = [...this.players.values()].sort((a, b) => b.knowledge - a.knowledge).findIndex(x => x.id === p.id) + 1;
    return { name: p.name, avatar: p.look.avatar, color: p.look.color, knowledge: Math.round(p.knowledge), correct: p.correct, played: p.played, attempts: p.attemptsTotal,
      accuracy: Math.round(this.accuracy(p) * 100), items: p.items, links: p.links, perfect: p.perfect, golden: p.golden, rank,
      top3: r.top.some(t => t.id === p.id) ? rank : 0, improved: r.improved?.id === p.id, teamer: r.teamers.some(t => t.id === p.id),
      classLinks: r.links, classPossible: r.possible, classTitle: r.classTitle, giantName: r.giantName, log: p.log };
  }
  saveCase() {
    if (!this.dbOn()) return;
    stmt.sessCase.run(JSON.stringify({ history: this.history, links: this.links.map(l => ({ round: l.round, cluster: l.clusterName, qi: l.qi, perfect: l.perfect, golden: l.golden, at: l.at, members: l.members.map(m => m.name) })),
      possible: this.possible, finale: this.finale, twists: this.twists, giant: this.giant, confusions: this.confusions(20), seed: this.seed, className: this.settings.className || '' }), this.sessionId);
  }

  slowTick() {
    const rd = this.rd;
    if (rd && this.phase === 'hunt' && !this.paused && !rd.closed) {
      if (rd.shuffleAt && !rd.shuffled && now() >= rd.shuffleAt) { rd.shuffled = true; this.io.to(this.rid).emit('twist', { type: 'shuffle', seed: crypto.randomInt(1, 2 ** 31) }); this.fx({ type: 'twist', twist: 'shuffle' }); }
      // bạn vắng mặt lâu: thẻ coi như thẻ hệ thống để đồng đội vẫn hoàn thành được bộ ba
      for (const p of this.players.values()) if (p.rs && !p.connected && !p.rs.awayChecked && now() - p.leftAt >= AWAY_MS) { p.rs.awayChecked = true; this.checkCluster(p.rs.cluster); this.maybeAllDone(); }
    }
    if (this._stateDirty) this.pushState(true);
  }

  // ---------------- Gửi dữ liệu ----------------
  toPlayer(p, ev, data) { if (p.socketId) this.io.to(p.socketId).emit(ev, data); }
  fx(ev) { this.io.to(this.hostRoom).emit('fx', ev); }
  leaderboard(limit = 10) { return [...this.players.values()].sort((a, b) => b.knowledge - a.knowledge).slice(0, limit).map((p, i) => ({ rank: i + 1, id: p.id, name: p.name, avatar: p.look.avatar, knowledge: Math.round(p.knowledge) })); }
  // thẻ gửi tới điện thoại: KHÔNG có thông tin thẻ thuộc bộ ba nào, ai giữ, hay có phải thẻ nhiễu không
  cardView(c) {
    const kind = c.decoy ? null : this.triads[c.ti].kind;
    return { id: c.id, code: c.code, slot: c.slot, text: this.cardText(c), media: this.cardMedia(c), kind };
  }
  roundView(p) {
    const rd = this.rd; const rs = p.rs;
    if (!rd || !['deal', 'hunt', 'recap'].includes(this.phase)) return null;
    if (!rs || rs.round !== rd.round) return { round: rd.round, twist: rd.twist, waiting: true };
    const cl = rd.clusters[rs.cluster]; const mine = this.cardOf(p);
    const view = { round: rd.round, twist: rd.twist, cluster: { name: cl.name, color: cl.color, size: cl.members.length, system: cl.cards.filter(c => !c.decoy && c.holder == null).length },
      mine: { ...this.cardView(mine), kind: this.triads[mine.ti].kind, golden: mine.golden }, attempts: rs.attempts, maxAttempts: this.maxAttempts(), correct: rs.correct, out: rs.out, linked: rs.linked, points: rs.points, picks: rs.picks,
      huntUntil: rd.huntUntil };
    if (this.phase !== 'deal') { view.candidates = cl.cards.filter(c => c.id !== mine.id).map(c => this.cardView(c)); view.requests = rs.requests; }
    if (rs.correct) view.team = this.humansOf(cl, mine.j).filter(h => h.id !== p.id).map(h => ({ name: h.name, avatar: h.look.avatar, done: !!(h.rs && h.rs.correct) }));
    return view;
  }
  phasePayload(extra = {}) {
    const base = {
      phase: this.phase, name: C.PHASES[this.phase] || '', round: this.round, total: this.rounds, twist: this.rd ? this.rd.twist : null,
      until: this.phaseUntil, serverNow: now(), paused: this.paused, solo: this.solo, title: this.setTitle, className: this.settings.className || '', giant: this.giant,
      links: this.links.length, possible: this.possible, leaderboard: this.leaderboardVisible ? this.leaderboard(5) : null,
    };
    if (this.phase === 'recap' && this.history.length) base.recap = this.history[this.history.length - 1];
    if (this.phase === 'finale' && this.finale) base.finale = this.finale;
    if (this.phase === 'results' || this.phase === 'ended') { base.results = this.results; base.finale = this.finale; }
    return { ...base, ...extra };
  }
  broadcastPhase(extra = {}) {
    const pl = this.phasePayload(extra);
    this.io.to(this.rid).emit('phase', pl);
    this.io.to(this.hostRoom).emit('phase', { ...pl, host: this.hostRound() });
  }
  selfPayload(p) {
    return { id: p.id, name: p.name, look: p.look, knowledge: Math.round(p.knowledge), correct: p.correct, played: p.played, streak: p.streak, items: p.items, links: p.links, serverNow: now(), rv: this.roundView(p) };
  }
  sendSelf(p) { if (p.socketId) this.io.to(p.socketId).emit('self', this.selfPayload(p)); }
  broadcastSelves() { for (const p of this.players.values()) this.sendSelf(p); }
  rosterPayload() { return [...this.players.values()].map(p => ({ id: p.id, name: p.name, avatar: p.look.avatar, color: p.look.color, items: p.items, connected: p.connected })); }
  pushRoster() {
    if (this._rosterTimer) return; this._rosterTimer = setTimeout(() => { this._rosterTimer = null; this.io.to(this.hostRoom).emit('roster', this.rosterPayload()); }, 400);
  }
  // màn trình chiếu chỉ thấy tiến độ – KHÔNG thấy nội dung thẻ hay ai cùng bộ ba với ai (trừ bộ ba đã liên kết)
  hostRound() {
    const rd = this.rd; if (!rd) return null;
    return { round: rd.round, twist: rd.twist, huntUntil: rd.huntUntil, closed: rd.closed,
      clusters: rd.clusters.map(cl => ({ idx: cl.idx, name: cl.name, color: cl.color, system: cl.cards.filter(c => !c.decoy && c.holder == null).length, decoys: cl.cards.filter(c => c.decoy).length,
        total: cl.tis.filter((_, j) => this.humansOf(cl, j).length).length, linked: [...cl.linked.values()].map(l => ({ j: l.j, perfect: l.perfect, golden: l.golden, members: l.members.map(m => m.id) })),
        members: cl.members.map(id => this.players.get(id)).filter(Boolean).map(p => ({ id: p.id, name: p.name, avatar: p.look.avatar, color: p.look.color, connected: p.connected,
          state: !p.rs ? 'wait' : p.rs.linked ? 'linked' : p.rs.correct ? 'correct' : p.rs.out ? 'out' : p.rs.attempts ? 'trying' : 'new', attempts: p.rs ? p.rs.attempts : 0 })) })) };
  }
  hostState() {
    const rd = this.rd;
    const players = [...this.players.values()].map(p => ({ id: p.id, name: p.name, avatar: p.look.avatar, color: p.look.color, items: p.items, connected: p.connected, knowledge: Math.round(p.knowledge), links: p.links }));
    const active = rd && !rd.closed ? [...this.players.values()].filter(p => p.rs && p.rs.round === rd.round) : [];
    return {
      code: this.code, sessionId: this.sessionId, setTitle: this.setTitle, settings: this.settings, phase: this.phase, paused: this.paused, locked: this.locked,
      round: this.round, total: this.rounds, players, connectedCount: this.connectedPlayers().length, triadCount: this.triads.length,
      activeCount: active.length, solvedCount: active.filter(p => p.rs.correct).length, outCount: active.filter(p => p.rs.out).length,
      links: this.links.length, possible: this.possible, leaderboard: this.leaderboard(10), leaderboardVisible: this.leaderboardVisible, history: this.history, twists: this.twists, giant: this.giant,
      estimateSec: C.estimateSec(this.rounds, this.huntSec()), round_: this.hostRound(),
    };
  }
  pushState(immediate) {
    if (!immediate) { this._stateDirty = true; return; }
    this._stateDirty = false; this.io.to(this.hostRoom).emit('state', this.hostState());
  }
  replay() { return { error: 'Không có phân cảnh để chiếu lại.' }; }
}

module.exports = { CipherRoom, toTriad, checkTriads };
