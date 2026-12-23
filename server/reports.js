// Báo cáo kết quả Mật Mã 45: thống kê học sinh, bộ ba thẻ, các cụm, kiến thức còn nhầm lẫn; xuất Excel / CSV / PDF
'use strict';
const path = require('path');
const XLSX = require('xlsx');
const PDFDocument = require('pdfkit');
const { db } = require('./db');
const C = require('../public/js/shared/cipher.mjs');
const { toTriad } = require('./game/cipher');

const plain = (s) => String(s || '').replace(/```[a-z]*\n?/g, '').replace(/`/g, '').replace(/\$/g, '').replace(/\n+/g, ' ').trim();
const partText = (p) => (p && (plain(p.text) || (p.media ? '[hình ảnh]' : ''))) || '';

function buildReport(sessionId, teacherId) {
  const s = db.prepare('SELECT * FROM game_sessions WHERE id=? AND teacher_id=?').get(sessionId, teacherId);
  if (!s) return null;
  const settings = JSON.parse(s.settings);
  const questions = JSON.parse(s.questions_snapshot);
  const triadOf = new Map(); questions.forEach((q, i) => { const t = toTriad(q, i); if (t) triadOf.set(i, t); });
  const players = db.prepare('SELECT * FROM session_players WHERE session_id=? ORDER BY knowledge DESC, correct DESC, name').all(sessionId);
  const answers = db.prepare('SELECT * FROM answers WHERE session_id=? ORDER BY created_at').all(sessionId);
  let info = {}; try { info = JSON.parse(s.case_info || '{}'); } catch { /* bỏ qua */ }

  const students = players.map(p => {
    const detail = (() => { try { return JSON.parse(p.race_detail || '{}'); } catch { return {}; } })();
    let avatar = ''; try { avatar = JSON.parse(p.hero || '{}').avatar || ''; } catch { /* bỏ qua */ }
    const mine = answers.filter(a => a.player_id === p.id);
    const okTimes = mine.filter(a => a.is_correct).map(a => a.time_ms);
    const log = detail.log || [];
    return {
      id: p.id, name: p.name, studentCode: p.student_code, avatar, avatarName: C.AVATARS[avatar]?.name || '',
      knowledge: Math.round((p.knowledge || 0) * 10) / 10, played: p.answered || 0, correct: p.correct || 0, wrong: p.wrong || 0, attempts: p.energy || mine.length,
      accuracy: p.answered ? Math.round((p.correct || 0) / p.answered * 100) : 0, links: p.coins || 0, perfect: p.popped || 0, golden: p.gold || 0,
      avgTime: okTimes.length ? Math.round(okTimes.reduce((a, b) => a + b, 0) / okTimes.length / 100) / 10 : 0, bestStreak: p.best_streak || 0,
      items: (detail.items || []).map(k => C.ITEMS[k]?.name || k),
      rounds: log.map(l => ({ round: l.r, role: C.SLOTS[l.s]?.name || '', slotName: triadOf.get(l.q) ? C.slotName(triadOf.get(l.q).kind, l.s) : '', correct: !!l.ok, attempts: l.a, linked: !!l.l, triad: l.q + 1 })),
    };
  }).sort((a, b) => b.knowledge - a.knowledge || b.correct - a.correct).map((r, i) => ({ ...r, rank: i + 1 }));

  // thống kê từng bộ ba đã dùng
  const used = [...new Set(answers.map(a => a.q_index).concat((info.links || []).map(l => l.qi)))].filter(i => triadOf.has(i)).sort((a, b) => a - b);
  const conf = new Map((info.confusions || []).map(c => [c.qi, c]));
  const triads = used.map(i => {
    const t = triadOf.get(i); const list = answers.filter(a => a.q_index === i);
    const people = new Map(); list.forEach(a => { const o = people.get(a.player_id) || { ok: false, first: false, n: 0 }; o.n++; if (a.is_correct) { o.ok = true; if (o.n === 1) o.first = true; } people.set(a.player_id, o); });
    const n = people.size; const ok = [...people.values()].filter(x => x.ok).length; const first = [...people.values()].filter(x => x.first).length;
    const c = conf.get(i);
    return { number: i + 1, kind: t.kind, kindName: C.KINDS[t.kind].name, slots: C.KINDS[t.kind].slots, parts: t.parts.map(partText), level: t.level,
      players: n, attempts: list.length, rate: n ? Math.round(ok / n * 100) : 0, firstTry: n ? Math.round(first / n * 100) : 0,
      linked: (info.links || []).filter(l => l.qi === i).length, commonWrong: c && c.commonWrong ? plain(c.commonWrong.text) : '', decoyHits: c ? c.decoyHits || 0 : 0 };
  });
  const confusions = triads.filter(t => t.players && (t.rate < 70 || t.firstTry < 50)).sort((a, b) => a.rate - b.rate || a.firstTry - b.firstTry).slice(0, 8);
  const rounds = (info.history || []).map(h => ({ round: h.round, twist: h.twist, twistName: C.TWISTS[h.twist]?.name || '', links: h.links, possible: h.possible,
    clusters: h.clusters.map(c => ({ name: c.name, size: c.size, system: c.system, decoys: c.decoys, linked: c.triads.filter(t => t.linked).length, total: c.triads.filter(t => t.humans).length, triads: c.triads })) }));
  const links = info.links || [];
  const totalPlayed = students.reduce((a, b) => a + b.played, 0); const totalCorrect = students.reduce((a, b) => a + b.correct, 0);
  const finale = info.finale || null;
  const cipher = { finished: ['ended'].includes(s.status) || !!finale, rounds, links: links.length, possible: info.possible || 0, perfect: links.filter(l => l.perfect).length, golden: links.filter(l => l.golden).length,
    giant: info.giant ? C.GIANTS[info.giant]?.name : '', classTitle: finale ? finale.classTitle : '', confusions, linkList: links.map(l => ({ round: l.round, cluster: l.cluster, triad: l.qi + 1, perfect: l.perfect, golden: l.golden, sec: Math.round(l.at / 1000), members: l.members })),
    settings: { minutes: settings.minutes, rounds: settings.rounds, huntSec: settings.huntSec, clusterSize: settings.clusterSize, attempts: settings.attempts, className: settings.className || '' } };
  const pname = new Map(players.map(p => [p.id, p.name]));
  return {
    session: { id: s.id, code: s.code, title: s.set_title, created_at: s.created_at, started_at: s.started_at, ended_at: s.ended_at, status: s.status, minutes: settings.minutes },
    summary: { players: players.length, rounds: rounds.length, triads: triads.length, accuracy: totalPlayed ? Math.round(totalCorrect / totalPlayed * 100) : 0,
      avgKnowledge: students.length ? Math.round(students.reduce((a, b) => a + b.knowledge, 0) / students.length) : 0, links: links.length, possible: info.possible || 0,
      linkRate: info.possible ? Math.round(links.length / info.possible * 100) : 0, attempts: answers.length },
    students, triads, cipher,
    detail: answers.map(a => { let x = {}; try { x = JSON.parse(a.answer || '{}'); } catch { /* bỏ qua */ } const m = /^v(\d+)\.(\d+)$/.exec(a.round) || [];
      return { player: pname.get(a.player_id) || '', round: +m[1] || 0, attempt: +m[2] || 0, triad: a.q_index + 1, mine: x.mine || '', picks: (x.picks || []).join(' + '), correct: !!a.is_correct, half: a.ratio === 0.5, points: Math.round(a.points + a.speed_bonus), sec: Math.round(a.time_ms / 100) / 10 }; }),
  };
}

const fmtDate = (t) => t ? new Date(t).toLocaleString('vi-VN', { timeZone: process.env.TZ_DISPLAY || 'Asia/Ho_Chi_Minh' }) : '';

function studentsTable(r) {
  return [['Hạng', 'Họ tên', 'Mã HS', 'Nhân vật', 'Điểm kiến thức', 'Số vòng tham gia', 'Vòng chọn đúng', 'Vòng chưa đúng', 'Tỉ lệ chính xác (%)', 'Số lượt thử', 'TG tìm đúng TB (giây)', 'Bộ ba đã liên kết', 'Liên kết hoàn hảo', 'Bộ ba vàng', 'Vai trò từng vòng', 'Trang bị'],
    ...r.students.map(p => [p.rank, p.name, p.studentCode, p.avatarName, p.knowledge, p.played, p.correct, p.wrong, p.accuracy, p.attempts, p.avgTime, p.links, p.perfect, p.golden,
      p.rounds.map(x => `V${x.round}: ${x.slotName || x.role}${x.correct ? ' ✓' : ' ✗'}`).join('; '), p.items.join(', ')])];
}

function toXlsx(r) {
  const wb = XLSX.utils.book_new(); const c = r.cipher;
  const info = [['BÁO CÁO KẾT QUẢ – MẬT MÃ 45 – CUỘC TRUY TÌM ĐỒNG ĐỘI'], [], ['Bộ câu hỏi', r.session.title], ['Mã phòng', r.session.code], ['Lớp', c.settings.className], ['Thời gian', fmtDate(r.session.started_at || r.session.created_at)],
    ['Số học sinh', r.summary.players], ['Số vòng', r.summary.rounds], ['Số bộ ba đã dùng', r.summary.triads], ['Tỉ lệ chọn đúng (%)', r.summary.accuracy], ['Điểm kiến thức TB', r.summary.avgKnowledge],
    ['Bộ ba đã liên kết', `${c.links}/${c.possible}`], ['Liên kết hoàn hảo', c.perfect], ['Bộ ba vàng', c.golden], ['Danh hiệu tập thể', c.classTitle], ['Khổng lồ', c.giant],
    [], ['Kiến thức còn nhầm lẫn', 'Tỉ lệ đúng (%)', 'Đúng ngay lần đầu (%)', 'Hay nhầm với'], ...c.confusions.map(t => [`Bộ ${t.number}: ${t.parts.join(' ⟷ ')}`, t.rate, t.firstTry, t.commonWrong])];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(info), 'Tổng quan');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(studentsTable(r)), 'Học sinh');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Bộ', 'Kiểu', 'Thẻ 1', 'Thẻ 2', 'Thẻ 3', 'Số bạn giữ thẻ', 'Lượt thử', 'Tỉ lệ đúng (%)', 'Đúng ngay lần đầu (%)', 'Số lần liên kết', 'Hay nhầm với', 'Chọn nhầm thẻ nhiễu'],
    ...r.triads.map(t => [t.number, t.kindName, t.parts[0], t.parts[1], t.parts[2], t.players, t.attempts, t.rate, t.firstTry, t.linked, t.commonWrong, t.decoyHits])]), 'Bộ ba thẻ');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Vòng', 'Tình huống', 'Cụm', 'Số học sinh', 'Thẻ hệ thống bổ sung', 'Thẻ nhiễu', 'Bộ ba liên kết'],
    ...c.rounds.flatMap(rd => rd.clusters.map(cl => [rd.round, rd.twistName, cl.name, cl.size, cl.system, cl.decoys, `${cl.linked}/${cl.total}`]))]), 'Các cụm');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Vòng', 'Cụm', 'Bộ', 'Giây', 'Hoàn hảo', 'Bộ ba vàng', 'Thành viên'], ...c.linkList.map(l => [l.round, l.cluster, l.triad, l.sec, l.perfect ? 'Có' : '', l.golden ? 'Có' : '', l.members.join(', ')])]), 'Liên kết');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Học sinh', 'Vòng', 'Lượt thử', 'Bộ', 'Thẻ của em', 'Hai thẻ đã chọn', 'Kết quả', 'Điểm', 'Giây'],
    ...r.detail.map(d => [d.player, d.round, d.attempt, d.triad, d.mine, d.picks, d.correct ? 'Đúng' : d.half ? 'Đúng 1/2' : 'Chưa đúng', d.points, d.sec])]), 'Chi tiết');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

function toCsv(r) {
  const rows = studentsTable(r);
  const esc = (v) => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return '\ufeff' + rows.map(row => row.map(esc).join(',')).join('\r\n');
}

function toPdf(r, res) {
  const fonts = path.join(__dirname, '..', 'fonts');
  const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: 'Báo cáo Mật Mã 45' } });
  doc.registerFont('R', path.join(fonts, 'DejaVuSans.ttf'));
  doc.registerFont('B', path.join(fonts, 'DejaVuSans-Bold.ttf'));
  doc.pipe(res);
  const W = doc.page.width - 80; const c = r.cipher;
  doc.font('B').fontSize(17).fillColor('#0b6fa8').text('BÁO CÁO KẾT QUẢ – MẬT MÃ 45', { align: 'center' });
  doc.moveDown(0.3).font('R').fontSize(10).fillColor('#333')
    .text(`Bộ câu hỏi: ${r.session.title}   •   Mã phòng: ${r.session.code}`, { align: 'center' })
    .text(`Thời gian: ${fmtDate(r.session.started_at || r.session.created_at)}`, { align: 'center' });
  doc.moveDown(0.8);
  const box = (label, val, x, y) => { doc.roundedRect(x, y, 120, 46, 6).fillAndStroke('#e6f7ff', '#9ad8ff'); doc.fillColor('#0b6fa8').font('B').fontSize(16).text(val, x, y + 6, { width: 120, align: 'center' }); doc.font('R').fontSize(8).fillColor('#555').text(label, x, y + 29, { width: 120, align: 'center' }); };
  const y0 = doc.y;
  box('Học sinh', String(r.summary.players), 40, y0); box('Tỉ lệ chọn đúng', r.summary.accuracy + '%', 170, y0); box('Bộ ba liên kết', `${c.links}/${c.possible}`, 300, y0); box('Điểm kiến thức TB', String(r.summary.avgKnowledge), 430, y0);
  doc.y = y0 + 60;
  const table = (headers, widths, rows) => {
    const draw = (cells, bold, fill) => {
      const y = doc.y; const h = Math.max(16, ...cells.map((c2, i) => doc.font(bold ? 'B' : 'R').fontSize(8).heightOfString(String(c2), { width: widths[i] - 6 }) + 6));
      if (y + h > doc.page.height - 50) { doc.addPage(); return draw(cells, bold, fill); }
      if (fill) doc.rect(40, y, W, h).fill(fill);
      let x = 40; cells.forEach((c2, i) => { doc.fillColor('#222').font(bold ? 'B' : 'R').fontSize(8).text(String(c2), x + 3, y + 3, { width: widths[i] - 6 }); x += widths[i]; });
      doc.y = y + h; return null;
    };
    draw(headers, true, '#d6f0ff'); rows.forEach((r2, i) => draw(r2, false, i % 2 ? '#f3fbff' : null));
  };
  if (c.confusions.length) {
    doc.font('B').fontSize(12).fillColor('#222').text('Kiến thức còn nhầm lẫn – cần củng cố', 40); doc.moveDown(0.3);
    table(['Bộ', 'Nội dung bộ ba', 'Đúng', 'Lần đầu', 'Hay nhầm với'], [30, 270, 45, 50, 120], c.confusions.map(t => [t.number, t.parts.join(' ⟷ ').slice(0, 260), t.rate + '%', t.firstTry + '%', t.commonWrong.slice(0, 120)]));
    doc.moveDown(0.8);
  }
  doc.font('B').fontSize(12).fillColor('#222').text('Kết quả từng học sinh (điểm kiến thức tính riêng từng bạn)', 40); doc.moveDown(0.3);
  table(['#', 'Họ tên', 'Mã HS', 'Điểm KT', 'Đúng/vòng', 'Lượt thử', 'Liên kết', 'Hoàn hảo'], [26, 170, 70, 60, 60, 50, 40, 39],
    r.students.map(p => [p.rank, p.name, p.studentCode, p.knowledge, `${p.correct}/${p.played}`, p.attempts, p.links, p.perfect]));
  doc.moveDown(0.8); doc.font('B').fontSize(12).text('Thống kê từng bộ ba thẻ', 40); doc.moveDown(0.3);
  table(['Bộ', 'Kiểu', 'Nội dung', 'Số bạn', 'Đúng', 'Liên kết'], [30, 90, 255, 45, 45, 50], r.triads.map(t => [t.number, t.kindName.split(' – ')[0], t.parts.join(' ⟷ ').slice(0, 240), t.players, t.rate + '%', t.linked]));
  doc.moveDown(0.8); doc.font('B').fontSize(12).text('Các vòng truy tìm', 40); doc.moveDown(0.3);
  table(['Vòng', 'Tình huống', 'Cụm', 'Học sinh', 'Thẻ hệ thống', 'Liên kết'], [36, 120, 90, 60, 80, 129], c.rounds.flatMap(rd => rd.clusters.map(cl => [rd.round, rd.twistName, cl.name, cl.size, cl.system, `${cl.linked}/${cl.total}`])));
  doc.end();
}

module.exports = { buildReport, toXlsx, toCsv, toPdf };
