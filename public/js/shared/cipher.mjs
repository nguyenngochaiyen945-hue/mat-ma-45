// Mật Mã 45 – Cuộc Truy Tìm Đồng Đội: dữ liệu và luật dùng chung cho trình duyệt và máy chủ.
// Mỗi bộ kiến thức gồm ba thẻ (ví dụ câu hỏi – đáp án – giải thích). Học sinh được chia thành các cụm nhỏ,
// mỗi bạn giữ một thẻ bí mật và phải tìm hai thẻ còn lại của bộ ba. Thiếu người thì hệ thống bổ sung thẻ,
// không bao giờ tạo học sinh giả.

export const DEFAULTS = {
  joinSec: 60, introSec: 15,
  dealSec: 5, huntSec: 55, recapSec: 10,       // một vòng = 70 giây → 3 vòng = 210 giây
  finaleSec: 45, resultsSec: 30,
  rounds: 3, clusterSize: 9, attempts: 3,
};
export const MAX_ROUNDS = 6;
export const roundSec = (huntSec = DEFAULTS.huntSec) => DEFAULTS.dealSec + huntSec + DEFAULTS.recapSec;
export function estimateSec(rounds = DEFAULTS.rounds, huntSec = DEFAULTS.huntSec) {
  return DEFAULTS.joinSec + DEFAULTS.introSec + rounds * roundSec(huntSec) + DEFAULTS.finaleSec + DEFAULTS.resultsSec;
}
export function suggestRounds(minutes = 6, huntSec = DEFAULTS.huntSec) {
  const play = minutes * 60 - DEFAULTS.joinSec - DEFAULTS.introSec - DEFAULTS.finaleSec - DEFAULTS.resultsSec;
  return clamp(Math.round(play / roundSec(huntSec)), 1, MAX_ROUNDS);
}

export const PHASES = {
  lobby: 'Phòng chờ', intro: 'Hướng dẫn', deal: 'Phát thẻ', hunt: 'Truy tìm đồng đội', recap: 'Giải mã',
  finale: 'Lắp ráp khổng lồ', results: 'Kết quả', ended: 'Đã kết thúc',
};

// ---------------- Bảy kiểu bộ ba ----------------
export const KINDS = {
  qa: { name: 'Câu hỏi – Đáp án – Giải thích', slots: ['Câu hỏi', 'Đáp án', 'Giải thích'] },
  concept: { name: 'Khái niệm – Định nghĩa – Ví dụ', slots: ['Khái niệm', 'Định nghĩa', 'Ví dụ'] },
  image: { name: 'Hình ảnh – Tên gọi – Công dụng', slots: ['Hình ảnh', 'Tên gọi', 'Công dụng'] },
  code: { name: 'Đoạn mã – Kết quả – Giải thích', slots: ['Đoạn mã', 'Kết quả', 'Giải thích'] },
  event: { name: 'Sự kiện – Thời gian – Ý nghĩa', slots: ['Sự kiện', 'Thời gian', 'Ý nghĩa'] },
  math: { name: 'Bài toán – Công thức – Kết quả', slots: ['Bài toán', 'Công thức', 'Kết quả'] },
  case: { name: 'Tình huống – Cách xử lý – Lý do', slots: ['Tình huống', 'Cách xử lý', 'Lý do'] },
};
export const KIND_KEYS = Object.keys(KINDS);
// ba loại thẻ: màu và biểu tượng (giống nhau cho mọi kiểu bộ ba)
export const SLOTS = [
  { key: 'ask', name: 'Thẻ câu hỏi', color: '#3fa9f5', glow: '#9ad8ff', icon: 'ask' },
  { key: 'key', name: 'Thẻ đáp án', color: '#2fd17f', glow: '#a5f5c9', icon: 'key' },
  { key: 'why', name: 'Thẻ giải thích', color: '#a77bff', glow: '#dac8ff', icon: 'bulb' },
];
export const slotName = (kind, slot) => (KINDS[kind] || KINDS.qa).slots[slot];

// ---------------- Tình huống bất ngờ ----------------
// Không tình huống nào làm mất lựa chọn đã gửi hay trừ điểm kiến thức.
export const TWISTS = {
  none: { name: 'Khởi động', desc: 'Tìm hai thẻ còn lại của bộ ba.' },
  mystery: { name: 'Mảnh ghép bí ẩn', desc: 'Một số thẻ là hình ảnh hoặc đoạn mã – hãy giải mã thật kỹ!' },
  noise: { name: 'Nhiễu tín hiệu', desc: 'Có thẻ gây nhiễu trông rất hợp lý. Hãy phân biệt bằng kiến thức!' },
  shuffle: { name: 'Thẻ đảo vị trí', desc: 'Hologram chập chờn: danh sách thẻ sẽ đổi chỗ giữa chừng.' },
  golden: { name: 'Bộ ba đặc biệt', desc: 'Mỗi cụm có một bộ ba vàng – tìm ra để mở khóa mảnh ghép đặc biệt và nhận ×1,5 điểm!' },
};
// Lên lịch tình huống cho các vòng: vòng đầu dễ, vòng cuối luôn có bộ ba đặc biệt.
export function planTwists(rounds, seed, { hasMystery = false, noise = true } = {}) {
  const r = rng(seed); const out = [];
  const middle = ['noise', 'shuffle']; if (hasMystery) middle.push('mystery');
  if (!noise) middle.splice(middle.indexOf('noise'), 1);
  for (let i = 0; i < rounds; i++) {
    if (i === 0) out.push(rounds === 1 ? 'golden' : hasMystery && r() < 0.35 ? 'mystery' : 'none');
    else if (i === rounds - 1) out.push('golden');
    else out.push(middle.length ? middle[(i - 1 + Math.floor(r() * middle.length)) % middle.length] : 'none');
  }
  return out;
}

// ---------------- Chia cụm và số bộ ba ----------------
// 45 học sinh, cụm 9 → 5 cụm × 9 bạn × 3 bộ ba. Số cụm luôn ≥ 1, cỡ cụm chênh nhau tối đa 1.
export function clusterSizes(n, target = DEFAULTS.clusterSize) {
  if (n <= 0) return [];
  const k = Math.max(1, Math.round(n / clamp(target, 3, 15)));
  const base = Math.floor(n / k); const extra = n % k;
  return [...Array(k)].map((_, i) => base + (i < extra ? 1 : 0));
}
// Số bộ ba của một cụm: đủ chỗ cho mọi thành viên, tối thiểu 2 bộ ba để luôn phải lựa chọn.
export const triadsFor = (size) => Math.max(2, Math.ceil(size / 3));
export const CLUSTER_NAMES = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Omega', 'Sigma', 'Nova', 'Pixel', 'Orion', 'Vega', 'Lyra', 'Zeta', 'Quasar', 'Neon', 'Comet', 'Aurora', 'Titan', 'Echo', 'Photon', 'Rigel'];
export const CLUSTER_COLORS = ['#22d3ee', '#f472b6', '#facc15', '#4ade80', '#a78bfa', '#fb923c', '#60a5fa', '#f87171', '#2dd4bf', '#e879f9', '#a3e635', '#fbbf24'];

// Điểm kiến thức theo lần thử (lần 1 trọn điểm). Chọn sai không bị trừ điểm.
export const ATTEMPT_FACTOR = [1, 0.7, 0.4, 0.25, 0.15];
export const attemptFactor = (n) => ATTEMPT_FACTOR[clamp(n - 1, 0, ATTEMPT_FACTOR.length - 1)];

// ---------------- Khổng lồ cuối trận ----------------
export const GIANTS = {
  robot: { name: 'Robot Mật Mã', title: 'ROBOT MẬT MÃ THỨC TỈNH!' },
  dragon: { name: 'Rồng Ánh Sáng', title: 'RỒNG ÁNH SÁNG CẤT CÁNH!' },
};
export function pickGiant(pref, seed) { return GIANTS[pref] ? pref : rng(seed)() < 0.5 ? 'robot' : 'dragon'; }
// danh hiệu tập thể theo tỉ lệ bộ ba đã liên kết
export function classTitle(rate) {
  if (rate >= 0.9) return 'Đội hình huyền thoại';
  if (rate >= 0.7) return 'Liên minh siêu kết nối';
  if (rate >= 0.45) return 'Đội giải mã ăn ý';
  return 'Nhà thám hiểm mật mã';
}

// ---------------- Nhân vật học sinh ----------------
export const AVATARS = {
  bunny: { name: 'Thỏ Bông', color: '#ffb3d1' }, bear: { name: 'Gấu Mật', color: '#c98a52' }, cat: { name: 'Mèo Mây', color: '#ffcf6b' },
  pup: { name: 'Cún Nhí', color: '#f4e1c1' }, frog: { name: 'Ếch Xanh', color: '#7ad96b' }, chick: { name: 'Gà Con', color: '#ffe14d' },
  panda: { name: 'Gấu Trúc', color: '#f5f5f5' }, fox: { name: 'Cáo Lửa', color: '#ff8a3d' },
};
export const AVATAR_KEYS = Object.keys(AVATARS);
// mỗi lần chọn đúng → nhận một món trang bị giải mã
export const ITEMS = {
  helmet: { name: 'Ăng-ten tín hiệu' }, goggles: { name: 'Kính hologram' }, badge: { name: 'Huy hiệu giải mã' },
  medal: { name: 'Huy chương đồng đội' }, star: { name: 'Ngôi sao kết nối' }, crown: { name: 'Vương miện mật mã' },
};
export const ITEM_ORDER = ['goggles', 'helmet', 'badge', 'medal', 'star', 'crown'];

// mã thẻ ngắn để các bạn gọi nhau: "Ai giữ thẻ K-27?"
const CODE_LETTERS = 'ABCDEFGHKLMNPQRSTUVXYZ';
export function cardCodes(count, seed) {
  const r = rng(seed); const used = new Set(); const out = [];
  while (out.length < count) {
    const c = CODE_LETTERS[Math.floor(r() * CODE_LETTERS.length)] + '-' + (10 + Math.floor(r() * 90));
    if (!used.has(c)) { used.add(c); out.push(c); }
  }
  return out;
}

// chuẩn hoá văn bản để phát hiện thẻ trùng nội dung
export function normCard(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd')
    .replace(/```[a-z]*\n?|`|\$|\*\*/g, '').replace(/\s+/g, ' ').replace(/\s*([^a-z0-9 ])\s*/g, '$1').replace(/[.。!]+$/, '').trim();
}

// ---------------- Tiện ích ----------------
export function hashSeed(...xs) { let h = 2166136261; for (const x of xs) { const s = String(x); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } h ^= 0x9e37; } return h >>> 0; }
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function shuffled(arr, r) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
