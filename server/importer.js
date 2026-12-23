// Nhập câu hỏi hàng loạt từ Excel / CSV / văn bản dán từ Word, và tạo tệp Excel mẫu
'use strict';
const XLSX = require('xlsx');
const { normalizeQuestion } = require('./questions');

const TYPE_ALIASES = {
  triad: ['bộ ba', 'bo ba', 'triad', 'bộ ba thẻ', 'bộ ba thẻ kiến thức', 'mật mã'],
  single: ['một đáp án', 'mot dap an', 'single', 'trắc nghiệm', 'trac nghiem', 'tn1', '1 đáp án'],
  multiple: ['nhiều đáp án', 'nhieu dap an', 'multiple', 'tn nhiều', 'nhiều lựa chọn'],
  truefalse: ['đúng/sai', 'đúng sai', 'dung/sai', 'dung sai', 'truefalse', 'đ/s'],
  tfgroup: ['tình huống đ/s', 'tình huống', 'tinh huong', 'tfgroup', 'nhiều nhận định', 'đúng sai nhiều ý'],
  short: ['trả lời ngắn', 'tra loi ngan', 'short', 'ngắn'],
  fill: ['điền khuyết', 'dien khuyet', 'fill', 'điền từ'],
  match: ['nối cặp', 'noi cap', 'match', 'ghép nối', 'nối'],
  dragdrop: ['kéo thả', 'keo tha', 'dragdrop', 'phân loại'],
  order: ['sắp xếp', 'sap xep', 'order', 'thứ tự'],
  hotspot: ['vị trí trên hình', 'vi tri tren hinh', 'hotspot', 'chọn vị trí'],
  media: ['âm thanh/video', 'am thanh/video', 'media', 'âm thanh', 'video'],
  essay: ['tự luận', 'tu luan', 'essay'],
};
function parseType(s) {
  const t = String(s || '').trim().toLowerCase();
  if (!t) return 'single';
  for (const [k, arr] of Object.entries(TYPE_ALIASES)) if (k === t || arr.includes(t)) return k;
  for (const [k, arr] of Object.entries(TYPE_ALIASES)) if (arr.some(a => t.includes(a))) return k;
  return null;
}
function parseLevel(s) {
  const t = String(s || '').trim().toLowerCase();
  if (/^3|vận dụng|van dung|vd/.test(t)) return 3;
  if (/^2|thông hiểu|thong hieu|th/.test(t)) return 2;
  return 1;
}
const letterIdx = (s) => {
  const t = String(s).trim().toUpperCase();
  if (/^[A-H]$/.test(t)) return t.charCodeAt(0) - 65;
  const n = parseInt(t, 10); return Number.isFinite(n) ? n - 1 : -1;
};
const isTrue = (s) => /^(đ|d|đúng|dung|true|t|1|x|yes|có)$/i.test(String(s).trim());
function guessMedia(url) {
  url = String(url || '').trim();
  if (!url) return null;
  const type = /\.(mp3|wav|ogg|m4a|aac)(\?|$)/i.test(url) ? 'audio' : /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url) ? 'video' : 'image';
  return { type, url };
}

// kiểu bộ ba: nhận mã (qa, concept…) hoặc tên tiếng Việt ("Khái niệm – Định nghĩa – Ví dụ", "khái niệm"…)
const KIND_ALIASES = { qa: ['câu hỏi', 'cau hoi', 'hỏi đáp'], concept: ['khái niệm', 'khai niem', 'định nghĩa'], image: ['hình ảnh', 'hinh anh', 'tên gọi', 'công dụng'], code: ['đoạn mã', 'doan ma', 'mã', 'lập trình', 'code'], event: ['sự kiện', 'su kien', 'lịch sử', 'thời gian'], math: ['bài toán', 'bai toan', 'công thức', 'toán'], case: ['tình huống', 'tinh huong', 'xử lý', 'xu ly'] };
function parseKind(s) {
  const t = String(s || '').trim().toLowerCase(); if (!t) return 'qa';
  if (KIND_ALIASES[t]) return t;
  for (const [k, arr] of Object.entries(KIND_ALIASES)) if (arr.some(a => t.startsWith(a))) return k;
  for (const [k, arr] of Object.entries(KIND_ALIASES)) if (arr.some(a => t.includes(a))) return k;
  return 'qa';
}
// Bộ ba: Thẻ 1 / Thẻ 2 / Thẻ 3 (hoặc Nội dung câu hỏi / Phương án A / Phương án B); thẻ gây nhiễu ở Phương án C..F,
// mỗi ô có thể ghi "2: nội dung" hoặc "3: nội dung" để chọn loại thẻ (mặc định giống thẻ 2). Media URL là ảnh của thẻ 1.
function triadFromRow(r) {
  const parts = [r.t1 || r.text, r.t2 || r.options[0], r.t3 || r.options[1]].map(x => ({ text: String(x ?? '').trim() }));
  const m = guessMedia(r.media); if (m && m.type === 'image') parts[0].media = m;
  const rest = (r.t1 ? r.options : r.options.slice(2)).concat(String(r.decoys || '').split(/\s*\|\|\s*|\n/)).map(x => String(x ?? '').trim()).filter(Boolean);
  const decoys = rest.slice(0, 6).map(x => { const mm = /^([123])\s*[:.)]\s*(.+)$/s.exec(x); return mm ? { slot: +mm[1] - 1, text: mm[2] } : { slot: 1, text: x }; });
  return normalizeQuestion({ type: 'triad', level: parseLevel(r.level), points: r.points || 100, time_limit: r.time || 60, data: { kind: parseKind(r.kind || r.correct), parts, decoys, explanation: String(r.explanation || '').trim() } });
}

// Chuyển 1 bản ghi (dạng bảng) thành câu hỏi
function rowToQuestion(r) {
  if (r.t1 || parseType(r.type) === 'triad') return triadFromRow(r);
  const type = parseType(r.type);
  if (!type) throw new Error(`Không nhận ra dạng câu hỏi "${r.type}"`);
  const options = (r.options || []).map(o => String(o ?? '').trim()).filter(Boolean);
  const correct = String(r.correct ?? '').trim();
  const data = { text: String(r.text || '').trim(), explanation: String(r.explanation || '').trim(), media: guessMedia(r.media) };
  switch (type) {
    case 'single': case 'media': data.options = options; data.correct = letterIdx(correct); break;
    case 'multiple': data.options = options; data.correct = correct.split(/[,;\s]+/).filter(Boolean).map(letterIdx); break;
    case 'truefalse': data.correct = isTrue(correct); break;
    case 'tfgroup': {
      const vals = correct.split(/[,;\s]+/).filter(Boolean);
      data.statements = options.map((t, i) => ({ text: t.replace(/^[a-h][).]\s*/i, ''), correct: isTrue(vals[i] || 'S') }));
      break;
    }
    case 'short': data.accepted = correct.split('|').map(s => s.trim()).filter(Boolean); break;
    case 'fill': break;
    case 'match': data.pairs = options.map(o => { const [l, ...rest] = o.split(/\s*(?:=>|->|=|\|)\s*/); return { left: l, right: rest.join(' ') }; }); break;
    case 'dragdrop': {
      const cats = [];
      data.items = options.map(o => {
        const [t, c] = o.split(/\s*(?:=>|->|\|)\s*/);
        const cat = (c || '').trim(); let ci = cats.indexOf(cat); if (ci < 0) { cats.push(cat); ci = cats.length - 1; }
        return { text: t, cat: ci };
      });
      data.categories = cats;
      break;
    }
    case 'order': data.items = options; break;
    case 'hotspot': data.regions = correct.split(';').map(p => { const [x, y, rr] = p.split(',').map(Number); return { x, y, r: rr || 8 }; }).filter(p => Number.isFinite(p.x)); data.aspect = 0.75; break;
    case 'essay': data.rubric = correct; break;
  }
  return normalizeQuestion({ type, level: parseLevel(r.level), points: r.points || 100, time_limit: r.time || (type === 'essay' ? 180 : 30), data });
}

function cell(row, ...names) {
  for (const n of names) {
    const key = Object.keys(row).find(k => k.trim().toLowerCase() === n.toLowerCase());
    if (key && row[key] !== '' && row[key] != null) return row[key];
  }
  return '';
}

function parseSheetRows(rows) {
  const out = []; const errors = [];
  rows.forEach((row, i) => {
    const text = cell(row, 'Nội dung câu hỏi', 'Câu hỏi', 'Question', 'Noi dung');
    const t1 = cell(row, 'Thẻ 1', 'The 1', 'Card 1'), t2 = cell(row, 'Thẻ 2', 'The 2', 'Card 2'), t3 = cell(row, 'Thẻ 3', 'The 3', 'Card 3');
    if (!String(text).trim() && !String(t1).trim()) return;
    const options = [];
    for (const L of 'ABCDEFGH') { const v = cell(row, `Phương án ${L}`, `Đáp án ${L}`, L, `Option ${L}`); if (v !== '') options.push(v); }
    try {
      out.push(rowToQuestion({
        type: cell(row, 'Dạng câu hỏi', 'Dạng', 'Loại', 'Type'),
        level: cell(row, 'Mức độ', 'Level'),
        text, options,
        correct: cell(row, 'Đáp án đúng', 'Đáp án', 'Correct'),
        explanation: cell(row, 'Giải thích', 'Lời giải', 'Explanation'),
        time: parseInt(cell(row, 'Thời gian (giây)', 'Thời gian', 'Time'), 10) || 0,
        points: parseInt(cell(row, 'Điểm', 'Points'), 10) || 100,
        media: cell(row, 'Media URL', 'Hình ảnh/Âm thanh/Video (URL)', 'Media'),
        t1, t2, t3, kind: cell(row, 'Kiểu bộ ba', 'Kieu bo ba', 'Kind'), decoys: cell(row, 'Thẻ gây nhiễu', 'The gay nhieu', 'Decoys'),
      }));
    } catch (e) { errors.push(`Dòng ${i + 2}: ${e.message}`); }
  });
  return { questions: out, errors };
}

function parseWorkbook(buffer, filename = '') {
  // CSV (không phải tệp nén ZIP/OLE của Excel) được đọc như văn bản UTF-8 để giữ đúng dấu tiếng Việt
  const isBinary = buffer[0] === 0x50 && buffer[1] === 0x4b || buffer[0] === 0xd0 && buffer[1] === 0xcf;
  const wb = !isBinary || /\.csv$/i.test(filename)
    ? XLSX.read(buffer.toString('utf8').replace(/^\ufeff/, ''), { type: 'string' })
    : XLSX.read(buffer, { type: 'buffer' });
  const sheetName = wb.SheetNames.find(n => /câu hỏi|cau hoi|questions/i.test(n)) || wb.SheetNames[0];
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { defval: '' });
  return parseSheetRows(rows);
}

// Tệp Word .docx: giải nén (thư viện xlsx có sẵn bộ đọc ZIP) rồi lấy văn bản theo từng đoạn
function docxToText(buffer) {
  const zip = XLSX.CFB.read(buffer, { type: 'buffer' });
  const i = zip.FullPaths.findIndex(p => /(^|\/)word\/document\.xml$/i.test(p)); const entry = i >= 0 ? zip.FileIndex[i] : null;
  if (!entry) throw new Error('Không đọc được tệp Word (.docx).');
  const xml = Buffer.from(entry.content).toString('utf8');
  const dec = (t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  return xml.split(/<\/w:p>/).map(p => {
    // đáp án được tô đậm/gạch chân trong Word thường dùng để đánh dấu đúng – giữ dấu * nếu đoạn có chữ đậm ở phương án
    let out = ''; const runs = p.match(/<w:r[ >][\s\S]*?<\/w:r>/g) || [];
    for (const r of runs) { if (/<w:tab\/>/.test(r)) out += ' '; if (/<w:br\/>/.test(r)) out += '\n'; const ts = r.match(/<w:t[^>]*>[\s\S]*?<\/w:t>/g) || []; out += ts.map(t => dec(t.replace(/<[^>]+>/g, ''))).join(''); }
    return out;
  }).join('\n');
}

// Văn bản dán từ Word
function parseWordText(text) {
  const lines = String(text).replace(/\r/g, '').split('\n').map(l => l.replace(/\u00a0/g, ' ').trimEnd());
  const blocks = []; let cur = null;
  for (const line of lines) {
    const m = line.match(/^\s*(?:Câu|Cau|Question)\s*(\d+)\s*[:.)\-]?\s*(.*)$/i);
    if (m) { cur = { head: m[2], lines: [] }; blocks.push(cur); continue; }
    if (cur) cur.lines.push(line);
  }
  const questions = []; const errors = [];
  blocks.forEach((b, bi) => {
    let text = [b.head]; const options = []; let correct = ''; let explanation = ''; let level = ''; let type = ''; let starMarks = [];
    let mode = 'text';
    for (const raw of b.lines) {
      const line = raw.trim();
      if (!line) continue;
      let m;
      if ((m = line.match(/^(?:Đáp án|Dap an|ĐA|Answer)\s*(?:đúng)?\s*[:：]\s*(.*)$/i))) { correct = m[1].trim(); mode = 'x'; continue; }
      if ((m = line.match(/^(?:Giải thích|Lời giải|Hướng dẫn)\s*[:：]\s*(.*)$/i))) { explanation = m[1].trim(); mode = 'exp'; continue; }
      if ((m = line.match(/^(?:Mức độ|Muc do)\s*[:：]\s*(.*)$/i))) { level = m[1]; continue; }
      if ((m = line.match(/^(?:Dạng|Loại)\s*[:：]\s*(.*)$/i))) { type = m[1]; continue; }
      if ((m = line.match(/^(\*)?\s*([A-Ha-h])\s*[.)]\s*(.*)$/))) {
        if (m[1] || /\*$/.test(m[3])) starMarks.push(options.length);
        options.push(m[3].replace(/\s*\*$/, '')); mode = 'opt'; continue;
      }
      if (mode === 'exp') explanation += '\n' + line;
      else if (mode === 'opt' && options.length) options[options.length - 1] += ' ' + line;
      else text.push(line);
    }
    const qtext = text.join('\n').trim();
    if (!correct && starMarks.length) correct = starMarks.map(i => String.fromCharCode(65 + i)).join(',');
    let t = type ? parseType(type) : null;
    if (!t) {
      if (/\[[^\]]+\]/.test(qtext) && !options.length) t = 'fill';
      else if (options.length && /^[ĐSđsDd](\s*[,;]\s*[ĐSđsDd])+$/.test(correct)) t = 'tfgroup';
      else if (options.length && correct.split(/[,;\s]+/).filter(Boolean).length > 1) t = 'multiple';
      else if (options.length) t = 'single';
      else if (/^(đúng|sai|đ|s|true|false)$/i.test(correct)) t = 'truefalse';
      else if (correct) t = 'short';
      else t = 'essay';
    }
    try { questions.push(rowToQuestion({ type: t, level, text: qtext, options, correct, explanation })); }
    catch (e) { errors.push(`Câu ${bi + 1}: ${e.message}`); }
  });
  if (!blocks.length) errors.push('Không tìm thấy câu hỏi. Mỗi câu cần bắt đầu bằng "Câu 1:", "Câu 2:"...');
  return { questions, errors };
}

const HEADERS = ['STT', 'Dạng câu hỏi', 'Mức độ', 'Nội dung câu hỏi', 'Phương án A', 'Phương án B', 'Phương án C', 'Phương án D', 'Phương án E', 'Phương án F', 'Đáp án đúng', 'Giải thích', 'Thời gian (giây)', 'Điểm', 'Media URL', 'Thẻ 1', 'Thẻ 2', 'Thẻ 3', 'Kiểu bộ ba', 'Thẻ gây nhiễu'];

function templateWorkbook() {
  const T = (n, kind, lv, a, b, c, dec, note, time = 60) => [n, 'Bộ ba', lv, '', '', '', '', '', '', '', '', note, time, 100, '', a, b, c, kind, dec];
  const triads = [
    T(1, 'Câu hỏi – Đáp án – Giải thích', 'Nhận biết', 'Đơn vị nhỏ nhất để lưu trữ thông tin trong máy tính là gì?', 'Bit', 'Một bit chỉ nhận một trong hai giá trị 0 hoặc 1.', '2: Byte || 2: Kilobyte', ''),
    T(2, 'Khái niệm – Định nghĩa – Ví dụ', 'Thông hiểu', 'Biến', 'Tên gọi đại diện cho một vùng nhớ lưu giá trị có thể thay đổi', 'diem = 9', '2: Giá trị không bao giờ thay đổi', ''),
    T(3, 'Đoạn mã – Kết quả – Giải thích', 'Vận dụng', '```\nprint(7 // 2)\n```', '3', 'Phép // lấy phần nguyên của phép chia: 7 chia 2 được 3 dư 1.', '2: 3.5', ''),
    T(4, 'Sự kiện – Thời gian – Ý nghĩa', 'Nhận biết', 'Chiến thắng Điện Biên Phủ', 'Năm 1954', 'Kết thúc cuộc kháng chiến chống thực dân Pháp, buộc Pháp ký Hiệp định Giơ-ne-vơ', '2: Năm 1975', ''),
    T(5, 'Bài toán – Công thức – Kết quả', 'Vận dụng', 'Hình vuông cạnh 5 cm có diện tích bao nhiêu?', '$S = a^2$', '25 cm²', '3: 20 cm²', ''),
    T(6, 'Tình huống – Cách xử lý – Lý do', 'Thông hiểu', 'Nhận được tin nhắn lạ yêu cầu gửi mật khẩu', 'Không trả lời, báo cho thầy cô hoặc bố mẹ', 'Đây có thể là lừa đảo chiếm đoạt tài khoản', '', ''),
  ];
  const rows = [
    [1, 'Một đáp án', 'Nhận biết', 'Thủ đô của Việt Nam là thành phố nào?', 'Hà Nội', 'Huế', 'Đà Nẵng', 'TP. Hồ Chí Minh', '', '', 'A', 'Hà Nội là thủ đô từ năm 1010 (Thăng Long).', 20, 100, ''],
    [2, 'Nhiều đáp án', 'Thông hiểu', 'Những số nào sau đây là số nguyên tố?', '2', '9', '11', '15', '', '', 'A,C', '2 và 11 chỉ chia hết cho 1 và chính nó.', 30, 100, ''],
    [3, 'Đúng/Sai', 'Nhận biết', 'Nước sôi ở 100°C ở áp suất tiêu chuẩn.', '', '', '', '', '', '', 'Đúng', '', 15, 100, ''],
    [4, 'Tình huống Đ/S', 'Vận dụng', 'Một vật rơi tự do từ độ cao 20 m (g = 10 m/s²). Xét các nhận định:', 'a) Thời gian rơi là 2 s', 'b) Vận tốc chạm đất là 10 m/s', 'c) Chuyển động là nhanh dần đều', 'd) Quãng đường giây cuối là 15 m', '', '', 'Đ,S,Đ,Đ', 't = √(2h/g) = 2 s; v = gt = 20 m/s.', 60, 100, ''],
    [5, 'Trả lời ngắn', 'Thông hiểu', 'Kết quả của $\\sqrt{144}$ là bao nhiêu?', '', '', '', '', '', '', '12', '', 20, 100, ''],
    [6, 'Điền khuyết', 'Nhận biết', 'Trái Đất quay quanh [Mặt Trời|mặt trời] và mất khoảng [365|365 ngày] ngày cho một vòng.', '', '', '', '', '', '', '', '', 30, 100, ''],
    [7, 'Nối cặp', 'Thông hiểu', 'Nối quốc gia với thủ đô tương ứng.', 'Pháp => Paris', 'Nhật Bản => Tokyo', 'Ai Cập => Cairo', '', '', '', '', '', 40, 100, ''],
    [8, 'Kéo thả', 'Thông hiểu', 'Kéo các con vật vào đúng nhóm.', 'Cá heo => Động vật có vú', 'Đại bàng => Chim', 'Cá voi => Động vật có vú', 'Chim cánh cụt => Chim', '', '', '', '', 40, 100, ''],
    [9, 'Sắp xếp', 'Vận dụng', 'Sắp xếp các bước giải phương trình bậc nhất theo đúng thứ tự.', 'Chuyển vế các hạng tử', 'Thu gọn hai vế', 'Chia hai vế cho hệ số', 'Kết luận nghiệm', '', '', '', '', 40, 100, ''],
    [10, 'Tự luận', 'Vận dụng', 'Trình bày ngắn gọn ý nghĩa của việc bảo vệ rừng.', '', '', '', '', '', '', 'Nêu được 3 ý: khí hậu, đa dạng sinh học, phòng chống thiên tai.', '', 180, 100, ''],
  ];
  const ws = XLSX.utils.aoa_to_sheet([HEADERS, ...triads, ...rows.map(r => [r[0] + triads.length, ...r.slice(1)])]);
  ws['!cols'] = HEADERS.map((h, i) => ({ wch: i === 3 ? 50 : i >= 4 && i <= 9 ? 20 : i === 11 ? 36 : i >= 15 && i <= 17 ? 36 : i >= 18 ? 28 : 14 }));
  const guide = [
    ['HƯỚNG DẪN NHẬP BỘ THẺ – MẬT MÃ 45'],
    [''],
    ['Bộ ba (khuyên dùng)', 'Điền Thẻ 1, Thẻ 2, Thẻ 3 và Kiểu bộ ba (ví dụ: Khái niệm – Định nghĩa – Ví dụ). Ghi chú giải mã ở cột Giải thích. Media URL là ảnh cho Thẻ 1.', 'Thẻ gây nhiễu (không bắt buộc): cách nhau ||, ghi "2: ..." hoặc "3: ..." để chọn loại thẻ'],
    ['Kiểu bộ ba', 'Câu hỏi – Đáp án – Giải thích; Khái niệm – Định nghĩa – Ví dụ; Hình ảnh – Tên gọi – Công dụng; Đoạn mã – Kết quả – Giải thích; Sự kiện – Thời gian – Ý nghĩa; Bài toán – Công thức – Kết quả; Tình huống – Cách xử lý – Lý do', ''],
    ['Dạng khác', 'Câu Một đáp án có lời giải thích được tự chuyển thành bộ ba (câu hỏi – đáp án đúng – giải thích; phương án sai thành thẻ gây nhiễu). Câu Trả lời ngắn / Điền khuyết một chỗ trống có giải thích cũng dùng được.', ''],
    [''],
    ['Dạng câu hỏi', 'Cách điền Phương án', 'Cách điền Đáp án đúng'],
    ['Một đáp án', 'Điền vào Phương án A..F', 'Một chữ cái, ví dụ: B'],
    ['Nhiều đáp án', 'Điền vào Phương án A..F', 'Các chữ cái cách nhau dấu phẩy: A,C'],
    ['Đúng/Sai', 'Để trống', 'Đúng hoặc Sai'],
    ['Tình huống Đ/S', 'Mỗi nhận định một cột', 'Đ/S theo thứ tự: Đ,S,Đ,Đ'],
    ['Trả lời ngắn', 'Để trống', 'Các đáp án chấp nhận cách nhau dấu |'],
    ['Điền khuyết', 'Để trống', 'Đặt đáp án trong [ ] ngay trong câu hỏi, nhiều cách viết dùng |'],
    ['Nối cặp', 'Mỗi cột: Vế trái => Vế phải', 'Để trống'],
    ['Kéo thả', 'Mỗi cột: Mục => Tên nhóm', 'Để trống'],
    ['Sắp xếp', 'Điền các mục theo ĐÚNG thứ tự (hệ thống tự xáo trộn)', 'Để trống'],
    ['Âm thanh/Video', 'Như câu Một đáp án; điền Media URL là tệp .mp3/.mp4', 'Một chữ cái'],
    ['Vị trí trên hình', 'Để trống; Media URL là ảnh', 'Các vùng x,y,bán kính (%) cách nhau dấu ; ví dụ: 40,55,8'],
    ['Tự luận', 'Để trống', 'Ghi tiêu chí chấm (giáo viên chấm tay)'],
    [''],
    ['Mức độ: Nhận biết / Thông hiểu / Vận dụng. Công thức toán đặt trong $...$ (LaTeX). Đoạn mã đặt giữa ``` và ```.'],
  ];
  const ws2 = XLSX.utils.aoa_to_sheet(guide);
  ws2['!cols'] = [{ wch: 22 }, { wch: 55 }, { wch: 60 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Câu hỏi');
  XLSX.utils.book_append_sheet(wb, ws2, 'Hướng dẫn');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

module.exports = { docxToText, parseWorkbook, parseWordText, templateWorkbook, HEADERS };
