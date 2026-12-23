// Đồ họa 2.5D (Canvas) của Mật Mã 45: đấu trường công nghệ tương lai với sàn lưới neon phối cảnh, cổng không gian,
// hologram, các bệ cụm phát sáng có nhân vật học sinh, thẻ kiến thức bay – lật – phát sáng, chùm tia kết nối bộ ba,
// mảnh ghép bay về lắp vào khổng lồ (Robot Mật Mã hoặc Rồng Ánh Sáng) và màn nhảy chiến thắng có máy quay tự động.
// Tất cả vẽ bằng mã, nguyên bản; không dùng hình ảnh hay biểu tượng cảm xúc làm nhân vật.
import { hrand, ease, easeOutBack, rrect, star, TAU } from './film.js';
import { sfx } from './audio.js';
import { avatarImage, COLORS } from './art.js';
import { SLOTS } from './shared/cipher.mjs';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;
const seg = (t, a, b) => clamp((t - a) / (b - a), 0, 1);
const E = (t, a, b) => ease(seg(t, a, b));
const W = 1600, H = 900, HORIZON = 470;
const hexA = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
const tint = (hex, f) => { const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255; if (f >= 0) { r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f; } else { r *= 1 + f; g *= 1 + f; b *= 1 + f; } return `rgb(${r | 0},${g | 0},${b | 0})`; };

// ---------------- Mảnh ghép & thẻ kiến thức ----------------
// mảnh ghép xếp hình có tai lồi trên và phải, lõm trái – tô gradient kim loại + viền neon
export function puzzlePath(c, x, y, w, h) {
  const r = Math.min(w, h) * 0.16, tab = Math.min(w, h) * 0.17;
  c.beginPath(); c.moveTo(x + r, y);
  c.lineTo(x + w / 2 - tab, y); c.arc(x + w / 2, y, tab, Math.PI, 0, false); c.lineTo(x + w - r, y);
  c.arcTo(x + w, y, x + w, y + r, r); c.lineTo(x + w, y + h / 2 - tab); c.arc(x + w, y + h / 2, tab, -Math.PI / 2, Math.PI / 2, false);
  c.lineTo(x + w, y + h - r); c.arcTo(x + w, y + h, x + w - r, y + h, r); c.lineTo(x + r, y + h); c.arcTo(x, y + h, x, y + h - r, r);
  c.lineTo(x, y + h / 2 + tab); c.arc(x, y + h / 2, tab, Math.PI / 2, -Math.PI / 2, true); c.lineTo(x, y + r); c.arcTo(x, y, x + r, y, r); c.closePath();
}
export function drawPiece(c, x, y, w, h, color, o = {}) {
  c.save();
  if (o.ghost) {
    puzzlePath(c, x, y, w, h); c.fillStyle = hexA('#5fe3ff', 0.08 + (o.pulse || 0) * 0.08); c.fill();
    c.setLineDash([6, 6]); c.lineWidth = 2; c.strokeStyle = hexA('#7deaff', 0.45); c.stroke(); c.setLineDash([]); c.restore(); return;
  }
  if (o.glow) { c.shadowColor = color; c.shadowBlur = o.glow; }
  puzzlePath(c, x, y, w, h);
  const g = c.createLinearGradient(x, y, x + w * 0.6, y + h); g.addColorStop(0, tint(color, 0.55)); g.addColorStop(0.45, color); g.addColorStop(1, tint(color, -0.45));
  c.fillStyle = g; c.fill(); c.shadowBlur = 0;
  c.lineWidth = Math.max(1.5, w * 0.04); c.strokeStyle = tint(color, 0.75); c.stroke();
  c.globalAlpha = 0.35; c.fillStyle = '#ffffff'; rrect(c, x + w * 0.12, y + h * 0.1, w * 0.5, h * 0.16, h * 0.08); c.fill();
  if (o.golden) { c.globalAlpha = 1; c.fillStyle = '#fff3a0'; star(c, x + w * 0.72, y + h * 0.7, w * 0.16, w * 0.07); c.fill(); }
  c.restore();
}
// biểu tượng của ba loại thẻ (dấu hỏi / chìa khóa / bóng đèn)
export function slotIcon(c, slot, x, y, s, col = '#fff') {
  c.save(); c.translate(x, y); c.strokeStyle = col; c.fillStyle = col; c.lineWidth = s * 0.14; c.lineCap = 'round'; c.lineJoin = 'round';
  if (slot === 0) { c.beginPath(); c.arc(0, -s * 0.18, s * 0.26, Math.PI * 1.05, Math.PI * 0.35); c.quadraticCurveTo(0, s * 0.02, 0, s * 0.18); c.stroke(); c.beginPath(); c.arc(0, s * 0.42, s * 0.08, 0, TAU); c.fill(); }
  else if (slot === 1) { c.beginPath(); c.arc(-s * 0.2, -s * 0.12, s * 0.2, 0, TAU); c.stroke(); c.beginPath(); c.moveTo(-s * 0.06, s * 0.02); c.lineTo(s * 0.36, s * 0.42); c.moveTo(s * 0.16, s * 0.22); c.lineTo(s * 0.28, s * 0.12); c.moveTo(s * 0.26, s * 0.32); c.lineTo(s * 0.36, s * 0.22); c.stroke(); }
  else { c.beginPath(); c.arc(0, -s * 0.1, s * 0.28, Math.PI * 0.8, Math.PI * 2.2); c.lineTo(s * 0.1, s * 0.3); c.lineTo(-s * 0.1, s * 0.3); c.closePath(); c.stroke(); c.beginPath(); c.moveTo(-s * 0.1, s * 0.42); c.lineTo(s * 0.1, s * 0.42); c.stroke(); }
  c.restore();
}
// thẻ kiến thức hologram (mặt trước có biểu tượng; flip 0..1 = lật ngang)
export function drawCard(c, x, y, s, slot, o = {}) {
  const S = SLOTS[slot] || SLOTS[0]; const flip = o.flip ?? 1; const sx = Math.abs(Math.cos((1 - flip) * Math.PI)) || 0.02;
  c.save(); c.translate(x, y); c.rotate(o.rot || 0); c.scale(sx, 1);
  const w = s * 0.72, h = s; const back = flip < 0.5;
  c.shadowColor = S.color; c.shadowBlur = o.glow ?? s * 0.25;
  const g = c.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
  if (back) { g.addColorStop(0, '#1b2a6b'); g.addColorStop(1, '#0c1440'); } else { g.addColorStop(0, tint(S.color, 0.35)); g.addColorStop(1, tint(S.color, -0.35)); }
  rrect(c, -w / 2, -h / 2, w, h, s * 0.1); c.fillStyle = g; c.fill(); c.shadowBlur = 0;
  c.lineWidth = s * 0.03; c.strokeStyle = back ? '#6fd8ff' : tint(S.color, 0.7); c.stroke();
  if (back) { c.globalAlpha = 0.5; c.strokeStyle = '#6fd8ff'; c.lineWidth = s * 0.015; for (let i = -2; i <= 2; i++) { c.beginPath(); c.moveTo(-w * 0.35, i * h * 0.12); c.lineTo(w * 0.35, i * h * 0.12 + h * 0.06); c.stroke(); } }
  else { c.globalAlpha = 0.9; c.fillStyle = 'rgba(255,255,255,.18)'; c.beginPath(); c.arc(0, -h * 0.08, s * 0.24, 0, TAU); c.fill(); slotIcon(c, slot, 0, -h * 0.08, s * 0.38); c.fillStyle = 'rgba(255,255,255,.55)'; rrect(c, -w * 0.3, h * 0.22, w * 0.6, h * 0.06, h * 0.03); c.fill(); }
  c.restore();
}

// ---------------- Khổng lồ ----------------
// Robot: 22 bộ phận (mỗi bộ phận là một mảnh ghép), lắp từ chân lên đầu. Tọa độ theo khổ khổng lồ, gốc ở chân.
const ROBOT = (() => {
  const P = [];
  const add = (g, x, y, w, h) => P.push({ g, x, y, w, h });
  for (const sd of [-1, 1]) { const gl = sd < 0 ? 'legL' : 'legR'; add(gl, sd * 58 - 42, -32, 84, 32); add(gl, sd * 58 - 32, -112, 64, 80); add(gl, sd * 58 - 30, -192, 60, 80); }
  add('body', -90, -244, 180, 52);
  add('body', -105, -330, 105, 86); add('body', 0, -330, 105, 86);
  add('body', -125, -430, 125, 100); add('body', 0, -430, 125, 100);
  for (const sd of [-1, 1]) { const ga = sd < 0 ? 'armL' : 'armR'; add(ga, sd < 0 ? -195 : 125, -440, 70, 66); add(ga, sd < 0 ? -190 : 130, -374, 58, 90); add(ga, sd < 0 ? -192 : 128, -284, 60, 80); add(ga, sd < 0 ? -200 : 126, -204, 70, 52); }
  add('head', -32, -470, 64, 40);
  add('head', -86, -580, 86, 110); add('head', 0, -580, 86, 110);
  add('head', -10, -640, 20, 60);
  return P;
})();
const DRAGON_N = 22;
export const GIANT_PARTS = { robot: ROBOT.length, dragon: DRAGON_N };

function drawRobot(c, x, y, s, filled, colors, t, o = {}) {
  const dance = o.dance || 0; const alive = o.alive || 0;
  const bob = Math.sin(t * 4.2) * 12 * dance, sway = Math.sin(t * 2.1) * 0.07 * dance;
  const armA = { armL: (Math.sin(t * 4.2) * 0.9 + 0.5) * dance, armR: (-Math.sin(t * 4.2 + 0.6) * 0.9 - 0.5) * dance };
  const legUp = { legL: Math.max(0, Math.sin(t * 4.2)) * 24 * dance, legR: Math.max(0, -Math.sin(t * 4.2)) * 24 * dance };
  c.save(); c.translate(x, y); c.scale(s, s);
  // bóng đổ hologram dưới chân
  c.fillStyle = hexA('#5fe3ff', 0.18); c.beginPath(); c.ellipse(0, 4, 200, 34, 0, 0, TAU); c.fill();
  c.rotate(sway);
  const pivot = { armL: [-160, -410], armR: [160, -410] };
  const order = ['legL', 'legR', 'body', 'armL', 'armR', 'head'];
  for (const grp of order) {
    c.save();
    if (grp === 'body' || grp === 'head' || grp.startsWith('arm')) c.translate(0, bob);
    if (grp === 'head') { c.translate(0, -470); c.rotate(Math.sin(t * 3) * 0.12 * dance); c.translate(0, 470); }
    if (grp.startsWith('leg')) c.translate(0, -legUp[grp]);
    if (pivot[grp]) { const [px, py] = pivot[grp]; c.translate(px, py); c.rotate(armA[grp]); c.translate(-px, -py); }
    ROBOT.forEach((p, i) => {
      if (p.g !== grp) return;
      const f = filled[i];
      if (!f) { drawPiece(c, p.x, p.y, p.w, p.h, '#5fe3ff', { ghost: true, pulse: (Math.sin(t * 3 + i) + 1) / 2 }); return; }
      const k = typeof f === 'number' ? f : 1;
      c.save(); c.globalAlpha = k; drawPiece(c, p.x, p.y - (1 - k) * 40, p.w, p.h, colors[i] || '#4cc9f0', { glow: 14 + alive * 14, golden: o.goldenParts && o.goldenParts[i] }); c.restore();
    });
    // mặt robot: kính hologram + mắt sáng + miệng cười
    if (grp === 'head' && filled[ROBOT.length - 2]) {
      c.fillStyle = '#0b1440'; rrect(c, -66, -552, 132, 46, 20); c.fill();
      const blink = Math.sin(t * 1.7) > 0.96 ? 0.2 : 1;
      c.shadowColor = '#7df9ff'; c.shadowBlur = 20 * alive;
      c.fillStyle = alive > 0.1 ? `rgba(125,249,255,${0.4 + alive * 0.6})` : 'rgba(125,249,255,.25)';
      c.beginPath(); c.ellipse(-30, -530, 16, 13 * blink, 0, 0, TAU); c.ellipse(30, -530, 16, 13 * blink, 0, 0, TAU); c.fill(); c.shadowBlur = 0;
      c.strokeStyle = `rgba(125,249,255,${0.3 + alive * 0.7})`; c.lineWidth = 5; c.lineCap = 'round'; c.beginPath(); c.arc(0, -500, 22, 0.2, Math.PI - 0.2); c.stroke();
      if (filled[ROBOT.length - 1]) { c.fillStyle = alive > 0.1 ? (Math.sin(t * 8) > 0 ? '#ff5fa2' : '#ffe14d') : '#7d8cc4'; c.shadowColor = '#ff5fa2'; c.shadowBlur = 24 * alive; c.beginPath(); c.arc(0, -650, 16, 0, TAU); c.fill(); c.shadowBlur = 0; }
    }
    // lõi năng lượng giữa ngực
    if (grp === 'body' && filled[7] && filled[8]) { const pr = 0.6 + Math.sin(t * 5) * 0.4; c.shadowColor = '#ffe14d'; c.shadowBlur = 30 * alive; c.fillStyle = alive > 0.1 ? `rgba(255,225,77,${0.5 + pr * 0.5})` : 'rgba(255,225,77,.3)'; c.beginPath(); c.arc(0, -380, 26, 0, TAU); c.fill(); c.shadowBlur = 0; c.strokeStyle = '#fff6c2'; c.lineWidth = 4; star(c, 0, -380, 18, 8); c.stroke(); }
    c.restore();
  }
  c.restore();
}
function drawDragon(c, x, y, s, filled, colors, t, o = {}) {
  const dance = o.dance || 0, alive = o.alive || 0;
  c.save(); c.translate(x, y); c.scale(s, s);
  c.fillStyle = hexA('#5fe3ff', 0.16); c.beginPath(); c.ellipse(0, 4, 230, 34, 0, 0, TAU); c.fill();
  // thân rồng uốn lượn: đốt 0 = đuôi, đốt cuối = đầu
  const pts = [];
  for (let i = 0; i < DRAGON_N; i++) {
    const k = i / (DRAGON_N - 1);
    const px = lerp(-300, 300, k) + Math.sin(t * 1.6 + k * 4) * 30 * dance;
    const py = -200 - Math.sin(k * Math.PI * 2.2 + t * (1.2 + dance * 2.2)) * (70 + dance * 60) - k * 160 - Math.sin(t * 3) * 20 * dance;
    pts.push([px, py]);
  }
  for (let i = 0; i < DRAGON_N - 1; i++) {
    const [px, py] = pts[i]; const r = 30 + Math.sin(i / DRAGON_N * Math.PI) * 26;
    const f = filled[i];
    if (!f) { c.save(); c.setLineDash([6, 6]); c.strokeStyle = hexA('#7deaff', 0.45); c.lineWidth = 2; c.beginPath(); c.arc(px, py, r, 0, TAU); c.stroke(); c.fillStyle = hexA('#5fe3ff', 0.08); c.fill(); c.restore(); continue; }
    const col = colors[i] || '#4cc9f0'; const kk = typeof f === 'number' ? f : 1;
    c.save(); c.globalAlpha = kk; c.shadowColor = col; c.shadowBlur = 12 + alive * 16;
    const g = c.createRadialGradient(px - r * 0.3, py - r * 0.4, r * 0.1, px, py, r); g.addColorStop(0, tint(col, 0.6)); g.addColorStop(0.6, col); g.addColorStop(1, tint(col, -0.45));
    c.fillStyle = g; c.beginPath(); c.arc(px, py, r, 0, TAU); c.fill(); c.shadowBlur = 0;
    c.strokeStyle = tint(col, 0.7); c.lineWidth = 3; c.stroke();
    c.fillStyle = 'rgba(255,255,255,.35)'; c.beginPath(); c.arc(px, py - r * 0.15, r * 0.45, Math.PI * 1.1, Math.PI * 1.9); c.fill();
    // vây lưng hình mảnh ghép
    c.fillStyle = tint(col, 0.3); c.beginPath(); c.moveTo(px - r * 0.4, py - r * 0.85); c.lineTo(px, py - r * 1.5 - Math.sin(t * 6 + i) * 6 * dance); c.lineTo(px + r * 0.4, py - r * 0.85); c.fill();
    if (o.goldenParts && o.goldenParts[i]) { c.fillStyle = '#fff3a0'; star(c, px, py, r * 0.35, r * 0.15); c.fill(); }
    c.restore();
  }
  // đầu rồng
  const hi = DRAGON_N - 1; const [hx, hy] = pts[hi];
  if (filled[hi]) {
    const col = colors[hi] || '#ffb703';
    c.save(); c.translate(hx, hy); c.rotate(Math.sin(t * 2) * 0.15 * dance);
    c.shadowColor = col; c.shadowBlur = 16 + alive * 20;
    c.fillStyle = col; c.beginPath(); c.ellipse(20, 0, 78, 56, 0, 0, TAU); c.fill(); c.shadowBlur = 0;
    c.fillStyle = tint(col, 0.35); c.beginPath(); c.ellipse(78, 16, 46, 30, 0.1, 0, TAU); c.fill();
    c.strokeStyle = '#fff3a0'; c.lineWidth = 8; c.lineCap = 'round';
    c.beginPath(); c.moveTo(-10, -44); c.quadraticCurveTo(-40, -110, -70, -100); c.moveTo(30, -50); c.quadraticCurveTo(20, -120, -6, -128); c.stroke();
    c.fillStyle = alive > 0.1 ? '#7df9ff' : '#cfe8ff'; c.shadowColor = '#7df9ff'; c.shadowBlur = 20 * alive; c.beginPath(); c.ellipse(38, -14, 13, 15, 0, 0, TAU); c.fill(); c.shadowBlur = 0;
    c.fillStyle = '#0b1440'; c.beginPath(); c.arc(42, -12, 6, 0, TAU); c.fill();
    c.strokeStyle = tint(col, 0.6); c.lineWidth = 4; c.beginPath(); c.moveTo(110, 20); c.quadraticCurveTo(150, 40 + Math.sin(t * 4) * 14, 180, 20); c.moveTo(104, 30); c.quadraticCurveTo(140, 70 + Math.sin(t * 4 + 1) * 14, 170, 64); c.stroke();
    c.strokeStyle = '#0b1440'; c.lineWidth = 5; c.beginPath(); c.arc(84, 22, 20, 0.2, 1.4); c.stroke();
    c.restore();
  } else { c.save(); c.setLineDash([8, 6]); c.strokeStyle = hexA('#7deaff', 0.5); c.lineWidth = 2.5; c.beginPath(); c.ellipse(hx + 20, hy, 78, 56, 0, 0, TAU); c.stroke(); c.restore(); }
  c.restore();
}
export function drawGiant(c, key, x, y, s, filled, colors, t, o) { (key === 'dragon' ? drawDragon : drawRobot)(c, x, y, s, filled, colors, t, o); }
// vị trí (theo khổ 1600×900) của bộ phận i khi khổng lồ đứng tại (gx, gy) với tỉ lệ gs – dùng cho mảnh ghép bay về
function partPos(key, i, gx, gy, gs, t = 0) {
  if (key === 'dragon') { const k = i / (DRAGON_N - 1); return [gx + lerp(-300, 300, k) * gs, gy + (-200 - Math.sin(k * Math.PI * 2.2 + t * 1.2) * 70 - k * 160) * gs]; }
  const p = ROBOT[i] || ROBOT[0]; return [gx + (p.x + p.w / 2) * gs, gy + (p.y + p.h / 2) * gs];
}

// ---------------- Khung cảnh ----------------
function drawSpace(c, t, o = {}) {
  const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#05081f'); g.addColorStop(0.45, '#121a52'); g.addColorStop(1, '#2a1356');
  c.fillStyle = g; c.fillRect(-400, -300, W + 800, H + 600);
  // tinh vân
  for (let i = 0; i < 5; i++) {
    const x = hrand(i, 3) * W, y = 80 + hrand(i, 4) * 300, r = 200 + hrand(i, 5) * 260; const col = ['#7b2ff7', '#00c2ff', '#ff3fa4', '#3a86ff', '#22d3ee'][i];
    const ng = c.createRadialGradient(x, y, 10, x, y, r); ng.addColorStop(0, hexA(col, 0.22 * (o.dim ?? 1))); ng.addColorStop(1, hexA(col, 0)); c.fillStyle = ng; c.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 120; i++) { const tw = 0.4 + 0.6 * Math.abs(Math.sin(t * (0.6 + hrand(i, 7)) + i)); c.fillStyle = `rgba(255,255,255,${0.25 + 0.55 * tw * hrand(i, 8)})`; c.fillRect(hrand(i, 1) * W, hrand(i, 2) * HORIZON, 2, 2); }
  // vòm hologram
  c.save(); c.strokeStyle = hexA('#5fe3ff', 0.12); c.lineWidth = 2;
  for (let i = 0; i < 6; i++) { c.beginPath(); c.ellipse(800, HORIZON + 30, 760 - i * 40, 420 - i * 52, 0, Math.PI, TAU); c.stroke(); }
  c.restore();
}
function drawFloor(c, t, o = {}) {
  const fg = c.createLinearGradient(0, HORIZON, 0, H); fg.addColorStop(0, '#1a1050'); fg.addColorStop(1, '#090c2e'); c.fillStyle = fg; c.fillRect(-400, HORIZON, W + 800, H - HORIZON + 300);
  c.save(); c.lineWidth = 1.5;
  const col = o.col || '#38e1ff';
  for (let i = -16; i <= 16; i++) { const a = 0.18 + 0.12 * (1 - Math.abs(i) / 16); c.strokeStyle = hexA(col, a); c.beginPath(); c.moveTo(800 + i * 22, HORIZON); c.lineTo(800 + i * 170, H + 200); c.stroke(); }
  const scroll = (t * 0.25) % 1;
  for (let k = 0; k < 14; k++) { const z = (k + scroll) / 14; const y = HORIZON + Math.pow(z, 2.2) * (H + 200 - HORIZON); c.strokeStyle = hexA(col, 0.08 + z * 0.3); c.beginPath(); c.moveTo(-400, y); c.lineTo(W + 400, y); c.stroke(); }
  c.restore();
  const hg = c.createLinearGradient(0, HORIZON - 40, 0, HORIZON + 40); hg.addColorStop(0, hexA(col, 0)); hg.addColorStop(0.5, hexA(col, 0.45)); hg.addColorStop(1, hexA(col, 0)); c.fillStyle = hg; c.fillRect(-400, HORIZON - 40, W + 800, 80);
}
function drawPortal(c, x, y, r, t, k = 1) {
  c.save(); c.translate(x, y);
  for (let i = 0; i < 3; i++) {
    c.save(); c.strokeStyle = hexA(['#5fe3ff', '#c77dff', '#ff5fa2'][i], 0.55 * k); c.lineWidth = 6 - i;
    c.setLineDash([40 + i * 20, 18]); c.lineDashOffset = t * (60 + i * 30) * (i % 2 ? -1 : 1); const rr = r - i * 18; c.beginPath(); c.ellipse(0, 0, rr, rr * 0.32, 0, 0, TAU); c.stroke(); c.restore();
  }
  const g = c.createRadialGradient(0, 0, 4, 0, 0, r); g.addColorStop(0, hexA('#ffffff', 0.35 * k)); g.addColorStop(0.3, hexA('#7df9ff', 0.2 * k)); g.addColorStop(1, hexA('#7df9ff', 0)); c.fillStyle = g; c.beginPath(); c.ellipse(0, 0, r, r * 0.32, 0, 0, TAU); c.fill();
  // cột sáng
  const bg = c.createLinearGradient(0, -520, 0, 0); bg.addColorStop(0, hexA('#7df9ff', 0)); bg.addColorStop(1, hexA('#7df9ff', 0.18 * k)); c.fillStyle = bg; c.fillRect(-r * 0.7, -520, r * 1.4, 520);
  c.restore();
}
function drawPod(c, x, y, s, color, t, o = {}) {
  c.save(); c.translate(x, y); c.scale(s, s);
  c.fillStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.ellipse(0, 18, 150, 34, 0, 0, TAU); c.fill();
  const g = c.createLinearGradient(0, -20, 0, 30); g.addColorStop(0, '#2b3a8f'); g.addColorStop(1, '#10164a');
  c.fillStyle = g; c.beginPath(); c.ellipse(0, 10, 140, 34, 0, 0, Math.PI); c.lineTo(-140, 0); c.ellipse(0, 0, 140, 34, 0, Math.PI, 0, true); c.closePath(); c.fill();
  c.fillStyle = '#18225e'; c.beginPath(); c.ellipse(0, 0, 140, 34, 0, 0, TAU); c.fill();
  c.shadowColor = color; c.shadowBlur = 18 + (o.flash || 0) * 30; c.strokeStyle = color; c.lineWidth = 4; c.beginPath(); c.ellipse(0, 0, 140, 34, 0, 0, TAU); c.stroke(); c.shadowBlur = 0;
  c.strokeStyle = hexA(color, 0.4); c.lineWidth = 2; c.setLineDash([10, 8]); c.lineDashOffset = -t * 30; c.beginPath(); c.ellipse(0, 0, 112, 26, 0, 0, TAU); c.stroke(); c.setLineDash([]);
  if (o.flash) { c.fillStyle = hexA(color, 0.3 * o.flash); c.beginPath(); c.ellipse(0, 0, 140, 34, 0, 0, TAU); c.fill(); const bg = c.createLinearGradient(0, -260, 0, 0); bg.addColorStop(0, hexA(color, 0)); bg.addColorStop(1, hexA(color, 0.35 * o.flash)); c.fillStyle = bg; c.fillRect(-120, -260, 240, 260); }
  c.restore();
}
function confetti(c, t, n, seed = 0, k = 1) {
  for (let i = 0; i < n; i++) {
    const x = (hrand(i, seed) * W + Math.sin(t * 1.3 + i) * 40), y = ((hrand(i, seed + 1) * H * 1.4 + t * (120 + hrand(i, 3) * 160)) % (H + 100)) - 60;
    c.save(); c.translate(x, y); c.rotate(t * 3 + i); c.globalAlpha = k; c.fillStyle = ['#ff5fa2', '#ffe14d', '#5fe3ff', '#7ee06a', '#c77dff', '#ff8a3d'][i % 6]; c.fillRect(-6, -3, 12, 6); c.restore();
  }
}
function firework(c, x, y, t, col) {
  if (t < 0 || t > 1.6) return; const k = ease(clamp(t / 0.8, 0, 1)); const a = 1 - clamp((t - 0.6) / 1, 0, 1);
  c.save(); c.globalAlpha = a; c.fillStyle = col; c.shadowColor = col; c.shadowBlur = 12;
  for (let i = 0; i < 18; i++) { const an = i / 18 * TAU; const r = 20 + k * 130; c.beginPath(); c.arc(x + Math.cos(an) * r, y + Math.sin(an) * r + t * t * 30, 4, 0, TAU); c.fill(); }
  c.restore();
}

// ---------------- Lớp hiển thị ----------------
export class ArenaView {
  constructor(canvas, o = {}) {
    this.cv = canvas; this.c = canvas.getContext('2d'); this.mode = o.mode || 'host'; this.sound = !!o.sound;
    this.serverNow = o.serverNow || (() => Date.now());
    this.shot = { kind: 'lobby', startAt: Date.now() }; this.clusters = []; this.crew = []; this.giant = o.giant || 'robot';
    this.links = 0; this.planned = 1; this.pieces = []; this.flights = []; this.sparks = []; this.flashes = new Map(); this.glitch = 0; this.colors = []; this.golden = [];
    this.cam = { x: 800, y: 450, z: 1 }; this.camT = { x: 800, y: 450, z: 1 }; this.focus = null;
    this.prevT = -1; this.last = performance.now(); this.alive = true;
    this.resize(); this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(canvas);
    this.raf = requestAnimationFrame(() => this.loop());
  }
  destroy() { this.alive = false; cancelAnimationFrame(this.raf); this.ro.disconnect(); }
  resize() { const r = this.cv.getBoundingClientRect(); this.dpr = Math.min(this.mode === 'phone' ? 1.5 : 1.75, window.devicePixelRatio || 1); this.w = Math.max(10, r.width); this.h = Math.max(10, r.height); this.cv.width = Math.round(this.w * this.dpr); this.cv.height = Math.round(this.h * this.dpr); }
  set(shot) { if (this.shot && shot.kind === this.shot.kind && shot.startAt === this.shot.startAt) return; this.shot = { ...shot }; this.prevT = -1; if (shot.giant) this.giant = shot.giant; }
  setGiant(k) { if (k) this.giant = k; }
  setCrew(list) { this.crew = (list || []).slice(0, 60).map(p => ({ ...p, img: avatarImage(p.avatar, COLORS[(p.color ?? 0) % 8], p.items || []) })); }
  // cụm của vòng hiện tại (từ máy chủ – không có nội dung thẻ)
  setClusters(list) {
    const n = (list || []).length;
    this.clusters = (list || []).map((cl, i) => {
      const k = n === 1 ? 0.5 : i / (n - 1); const x = n === 1 ? 800 : lerp(n <= 2 ? 470 : n <= 3 ? 400 : 230, n <= 2 ? 1130 : n <= 3 ? 1200 : 1370, k);
      const y = 700 + Math.pow(Math.abs(k - 0.5) * 2, 1.6) * 60; const s = n > 6 ? 0.7 : n > 4 ? 0.82 : 1;
      return { ...cl, x, y, s, members: (cl.members || []).map(m => ({ ...m, img: avatarImage(m.avatar, COLORS[(m.color ?? 0) % 8], []) })) };
    });
  }
  // số mảnh ghép dự kiến (để khổng lồ đầy dần theo tiến độ) và số bộ ba đã liên kết
  setProgress(links, planned, colors = [], golden = []) { this.links = links; this.planned = Math.max(1, planned); this.colors = colors; this.golden = golden; }
  parts() { return GIANT_PARTS[this.giant] || 22; }
  filledCount() { return Math.min(this.parts(), Math.round(this.links / this.planned * this.parts())); }
  // một bộ ba vừa liên kết: chùm tia + mảnh ghép bay từ bệ cụm về khổng lồ
  onLink(l) {
    const cl = this.clusters.find(c => c.idx === l.cluster); const from = cl ? [cl.x, cl.y - 120 * cl.s] : [800, 760];
    this.flashes.set(l.cluster, performance.now());
    const target = Math.min(this.parts() - 1, this.filledCount());
    this.flights.push({ from, part: target, color: l.color || '#5fe3ff', golden: !!l.golden, start: performance.now(), dur: 1500 });
    for (let i = 0; i < 26; i++) this.sparks.push({ x: from[0], y: from[1], vx: (Math.random() - 0.5) * 420, vy: -Math.random() * 380 - 60, life: 1, col: l.golden ? '#ffe14d' : l.color || '#5fe3ff' });
    if (this.mode === 'host' && cl) { this.focus = { x: lerp(800, cl.x, 0.45), y: cl.y - 200, z: 1.15, until: performance.now() + 2300 }; }
    if (this.sound) { sfx.linked(); if (l.golden) setTimeout(() => sfx.jingle(), 500); }
  }
  onAttempt(ev) {
    const cl = this.clusters.find(c => c.idx === ev.cluster); if (!cl) return;
    const m = cl.members.find(x => x.id === ev.id); const pos = m && m.pos ? m.pos : [cl.x, cl.y - 60];
    for (let i = 0; i < (ev.correct ? 14 : 5); i++) this.sparks.push({ x: pos[0], y: pos[1], vx: (Math.random() - 0.5) * 200, vy: -Math.random() * 200, life: 0.8, col: ev.correct ? '#7ee06a' : '#ffb703' });
  }
  onTwist() { this.glitch = performance.now(); if (this.sound) sfx.glitch(); }
  time() { return (this.serverNow() - (this.shot.startAt || 0)) / 1000; }
  cue(at, fn) { if (this.sound && this.prevT < at && this.curT >= at && this.curT - at < 1.2) fn(); }

  loop() {
    if (!this.alive) return; this.raf = requestAnimationFrame(() => this.loop());
    if (document.hidden) return;
    const nowP = performance.now(); const dt = Math.min(0.05, (nowP - this.last) / 1000); this.last = nowP;
    const t = Math.max(0, this.time()); this.curT = t;
    this.camFor(t, nowP);
    const k = 1 - Math.pow(0.03, dt); for (const key of ['x', 'y', 'z']) this.cam[key] = lerp(this.cam[key], this.camT[key], k);
    if (this.prevKind !== this.shot.kind + this.shot.startAt) { this.prevKind = this.shot.kind + this.shot.startAt; if (this.shot.kind !== 'hunt') Object.assign(this.cam, this.camT); }
    for (const s of this.sparks) { s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 500 * dt; s.life -= dt * 1.1; }
    this.sparks = this.sparks.filter(s => s.life > 0).slice(-400);
    this.draw(t, dt, nowP); this.prevT = t;
  }
  camFor(t, nowP) {
    const kind = this.shot.kind; let c = { x: 800, y: 450, z: 1 };
    if (kind === 'lobby') c = { x: 800 + Math.sin(t * 0.15) * 70, y: 450, z: 1.02 + Math.sin(t * 0.11) * 0.04 };
    else if (kind === 'intro') { const k = E(t, 0, 4); c = { x: 800, y: lerp(330, 450, k), z: lerp(1.6, 1, k) }; if (t > 9) c = { x: 800 + Math.sin((t - 9) * 0.5) * 120, y: 460, z: 1.05 }; }
    else if (kind === 'deal') c = { x: 800, y: 470, z: 1 };
    else if (kind === 'hunt') {
      if (this.focus && nowP < this.focus.until) c = this.focus;
      else { const shots = [{ x: 800, y: 455, z: 1 }, { x: 740, y: 480, z: 1.06 }, { x: 860, y: 480, z: 1.06 }, { x: 800, y: 420, z: 1.04 }]; c = shots[Math.floor(t / 8) % shots.length]; }
    } else if (kind === 'recap') c = { x: 800, y: 420, z: 0.96 };
    else if (kind === 'finale') {
      if (t < 3) c = { x: 800, y: 430, z: 0.9 };
      else if (t < 22) c = { x: 800, y: lerp(560, 330, E(t, 3, 22)), z: 1.05 };
      else if (t < 26) c = { x: 800, y: 260, z: 1.7 };                 // cận mặt khi khổng lồ thức tỉnh
      else if (t < 32) c = { x: 800 + Math.sin(t * 0.8) * 160, y: 400, z: 1.1 };
      else if (t < 38) c = { x: 640, y: 360, z: 1.35 };
      else c = { x: 800, y: 420, z: 0.95 };
    } else if (kind === 'results') c = { x: 800, y: 430, z: 0.95 };
    this.camT = c;
  }
  draw(t, dt, nowP) {
    const c = this.c; const w = this.w, h = this.h; const kind = this.shot.kind;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); c.clearRect(0, 0, w, h);
    // khổ thiết kế 1600×900 phủ kín khung (cắt bớt mép) + máy quay
    const base = Math.max(w / W, h / H); const z = base * this.cam.z;
    c.setTransform(this.dpr * z, 0, 0, this.dpr * z, this.dpr * (w / 2 - this.cam.x * z), this.dpr * (h / 2 - this.cam.y * z));
    const dim = kind === 'finale' ? 1 - 0.5 * E(t, 0, 2) + 0.5 * E(t, 22, 24) : 1;
    drawSpace(c, t, { dim });
    drawFloor(c, t, { col: kind === 'finale' && t > 22 ? ['#38e1ff', '#ff5fa2', '#ffe14d', '#7ee06a'][Math.floor(t * 2) % 4] : '#38e1ff' });
    // khổng lồ (giữa phía sau) + cổng không gian
    const gx = 800, gy = kind === 'finale' || kind === 'results' ? 650 : 520;
    const gs = kind === 'finale' || kind === 'results' ? 0.82 : this.mode === 'phone' ? 0.5 : 0.48;
    drawPortal(c, gx, gy + 6, kind === 'finale' ? 260 : 220, t, kind === 'lobby' || kind === 'intro' ? 1 : 0.7);
    const P = this.parts();
    let filled = [], dance = 0, alive = 0;
    if (kind === 'finale') {
      // mảnh ghép của cả lớp bay về từ nhiều hướng rồi lắp vào; phần còn thiếu được ánh sáng hologram lấp đầy
      const real = Math.min(P, Math.round((this.shot.rate ?? 0) * P)); const per = 16 / Math.max(1, P);
      for (let i = 0; i < P; i++) {
        const at = 3 + i * per;
        if (i < real) filled[i] = clamp((t - at - 0.6) / 0.4, 0, 1) || (t > at + 1 ? 1 : 0);
        else filled[i] = t >= 20.5 ? clamp((t - 20.5) / 1.2, 0, 1) : 0;
        if (i < real) this.cue(at + 0.9, () => { if (i % 2 === 0) sfx.assemble(); });
      }
      for (let i = 0; i < real; i++) { const at = 3 + i * per; const kf = seg(t, at, at + 1); if (kf > 0 && kf < 1) { const [tx, ty] = partPos(this.giant, i, gx, gy, gs, t); const ang = hrand(i, 9) * TAU; const sx = 800 + Math.cos(ang) * 1100, sy = 450 + Math.sin(ang) * 700; const kk = ease(kf); const x = lerp(sx, tx, kk), y = lerp(sy, ty, kk) - Math.sin(kk * Math.PI) * 120; drawPiece(c, x - 22, y - 22, 44, 44, this.colors[i] || ['#5fe3ff', '#ff5fa2', '#ffe14d', '#7ee06a', '#c77dff'][i % 5], { glow: 20 }); } }
      alive = E(t, 21, 23.5); dance = E(t, 24, 25.5) * (t > 40 ? 0.5 : 1);
      this.cue(0.2, () => sfx.drumroll(2.5)); this.cue(20.6, () => sfx.shimmer()); this.cue(22, () => sfx.robotboot()); this.cue(24, () => { sfx.robotdance(); sfx.fireworks(); });
      this.cue(28, () => sfx.cheer(2.5)); this.cue(33, () => sfx.fireworks()); this.cue(36, () => sfx.robotdance()); this.cue(40.5, () => { sfx.victory(); sfx.applause(3); });
    } else if (kind === 'results') { for (let i = 0; i < P; i++) filled[i] = 1; alive = 1; dance = 0.45; }
    else { const n = this.filledCount(); for (let i = 0; i < P; i++) filled[i] = i < n ? 1 : 0; alive = 0.15; }
    const golden = this.golden;
    // các tia đèn sân khấu
    if (kind === 'finale' && t > 22 || kind === 'results') {
      for (let i = 0; i < 4; i++) { const a = Math.sin(t * (0.7 + i * 0.2) + i) * 0.5; c.save(); c.translate(200 + i * 400, -40); c.rotate(a); const sg = c.createLinearGradient(0, 0, 0, 900); const col = ['#5fe3ff', '#ff5fa2', '#ffe14d', '#c77dff'][i]; sg.addColorStop(0, hexA(col, 0.35)); sg.addColorStop(1, hexA(col, 0)); c.fillStyle = sg; c.beginPath(); c.moveTo(-14, 0); c.lineTo(14, 0); c.lineTo(160, 900); c.lineTo(-160, 900); c.fill(); c.restore(); }
    }
    drawGiant(c, this.giant, gx, gy, gs, filled, this.colors, t, { dance, alive, goldenParts: golden });
    if (kind === 'finale' && t > 20.4 && t < 23) { c.save(); c.globalAlpha = (1 - seg(t, 20.4, 23)) * 0.8; c.fillStyle = '#e8fdff'; c.fillRect(-400, -300, W + 800, H + 600); c.restore(); }
    // bệ cụm + nhân vật
    if (['hunt', 'deal', 'recap'].includes(kind)) this.drawPods(c, t, nowP, kind);
    if (kind === 'lobby' || (kind === 'intro' && t < 9)) this.drawCrew(c, t);
    if (kind === 'intro') this.drawIntro(c, t);
    if (kind === 'deal') this.drawDeal(c, t);
    if (kind === 'hunt' || kind === 'lobby') this.drawFloating(c, t);
    // mảnh ghép đang bay về khổng lồ
    for (const f of this.flights) {
      const k = (nowP - f.start) / f.dur; if (k >= 1) { f.done = true; continue; }
      const [tx, ty] = partPos(this.giant, f.part, gx, gy, gs, t); const kk = ease(k);
      const x = lerp(f.from[0], tx, kk), y = lerp(f.from[1], ty, kk) - Math.sin(kk * Math.PI) * 220;
      c.save(); c.globalAlpha = 0.5; c.strokeStyle = f.color; c.lineWidth = 6; c.beginPath(); c.moveTo(f.from[0], f.from[1]); c.quadraticCurveTo((f.from[0] + tx) / 2, Math.min(f.from[1], ty) - 260, x, y); c.stroke(); c.restore();
      drawPiece(c, x - 28, y - 28, 56, 56, f.color, { glow: 30, golden: f.golden });
    }
    this.flights = this.flights.filter(f => !f.done);
    for (const s of this.sparks) { c.globalAlpha = clamp(s.life, 0, 1); c.fillStyle = s.col; c.beginPath(); c.arc(s.x, s.y, 4, 0, TAU); c.fill(); }
    c.globalAlpha = 1;
    if (kind === 'finale' && t > 24 || kind === 'results') { confetti(c, t, kind === 'results' ? 40 : 90, 3, kind === 'results' ? 0.6 : 1); for (let i = 0; i < 6; i++) { const ft = (t - 24 - i * 1.7) % 6; if (t > 24) firework(c, 260 + hrand(i, 4) * 1080, 120 + hrand(i, 5) * 200, ft, ['#ffe14d', '#ff5fa2', '#5fe3ff', '#7ee06a', '#c77dff', '#ff8a3d'][i]); } }
    // nhiễu hologram (tình huống "thẻ đảo vị trí")
    const gk = (nowP - this.glitch) / 1000;
    if (this.glitch && gk < 1.4) {
      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      for (let i = 0; i < 14; i++) { const y = Math.random() * h; c.fillStyle = `rgba(${Math.random() < 0.5 ? '95,227,255' : '255,95,162'},${0.25 * (1 - gk / 1.4)})`; c.fillRect(0, y, w, 4 + Math.random() * 18); }
    }
  }
  drawPods(c, t, nowP, kind) {
    for (const cl of this.clusters) {
      const fl = this.flashes.get(cl.idx); const flash = fl ? clamp(1 - (nowP - fl) / 1600, 0, 1) : 0;
      // bệ cụm bay vào khi phát thẻ
      const enter = kind === 'deal' ? easeOutBack(seg(t, cl.idx * 0.15, cl.idx * 0.15 + 1)) : 1;
      const y = cl.y + (1 - enter) * 300;
      drawPod(c, cl.x, y, cl.s, cl.color, t, { flash });
      // nhân vật đứng trên bệ (tối đa 12 bạn, 2 hàng)
      const ms = cl.members.slice(0, 12); const row = Math.ceil(ms.length / 2);
      ms.forEach((m, i) => {
        const r = i < row ? 0 : 1; const j = r ? i - row : i; const cnt = r ? ms.length - row : row;
        const px = cl.x + (j - (cnt - 1) / 2) * 42 * cl.s * (r ? 1.1 : 1), py = y - (r ? 6 : 34) * cl.s; m.pos = [px, py - 40 * cl.s];
        const bob = Math.sin(t * 3 + i) * 3 + (m.state === 'linked' ? -Math.abs(Math.sin(t * 6 + i)) * 10 : 0); const sz = 54 * cl.s;
        c.save(); if (m.state === 'out' || !m.connected) c.globalAlpha = 0.45;
        if (m.state === 'linked' || m.state === 'correct') { c.shadowColor = m.state === 'linked' ? '#ffe14d' : '#7ee06a'; c.shadowBlur = 22; c.fillStyle = hexA(m.state === 'linked' ? '#ffe14d' : '#7ee06a', 0.35); c.beginPath(); c.arc(px, py - sz * 0.45 + bob, sz * 0.56, 0, TAU); c.fill(); c.shadowBlur = 0; }
        if (m.state === 'trying') { c.strokeStyle = hexA('#ffb703', 0.5 + 0.5 * Math.sin(t * 6 + i)); c.lineWidth = 3; c.beginPath(); c.arc(px, py - sz * 0.45 + bob, sz * 0.55, 0, TAU); c.stroke(); }
        if (m.img && m.img.complete) c.drawImage(m.img, px - sz / 2, py - sz + bob, sz, sz);
        c.restore();
        // thẻ nhỏ lơ lửng trên đầu (mặt sau – không lộ nội dung)
        if (kind !== 'recap') { const fk = kind === 'deal' ? seg(t, 1.2 + i * 0.05, 1.8 + i * 0.05) : 1; if (fk > 0) drawCard(c, px, py - sz - 20 * cl.s + Math.sin(t * 2 + i) * 4, 26 * cl.s, (i + cl.idx) % 3, { flip: kind === 'deal' ? fk * 0.4 : 0.2, glow: 8 }); }
      });
      // tên cụm + tiến độ
      c.save(); c.font = `800 ${Math.round(26 * cl.s)}px "Baloo 2", sans-serif`; c.textAlign = 'center';
      c.fillStyle = cl.color; c.shadowColor = cl.color; c.shadowBlur = 10; c.fillText(`Cụm ${cl.name}`, cl.x, y + 62 * cl.s); c.shadowBlur = 0;
      const tot = cl.total || 0, lk = (cl.linked || []).length;
      for (let k = 0; k < tot; k++) drawPiece(c, cl.x + (k - (tot - 1) / 2) * 30 * cl.s - 11 * cl.s, y + 72 * cl.s, 22 * cl.s, 22 * cl.s, cl.color, k < lk ? { glow: 10, golden: cl.linked[k]?.golden } : { ghost: true });
      c.restore();
    }
  }
  drawCrew(c, t) {
    const n = this.crew.length; const per = Math.max(10, Math.ceil(n / 3));
    this.crew.forEach((p, i) => {
      const r = Math.floor(i / per), j = i % per; const cnt = Math.min(per, n - r * per);
      const s = 1 - r * 0.12; const x = 800 + (j - (cnt - 1) / 2) * 92 * s, y = 640 + r * 90 + Math.sin(t * 2.4 + i) * 4;
      if (p.img && p.img.complete) c.drawImage(p.img, x - 36 * s, y - 72 * s, 72 * s, 72 * s);
    });
  }
  drawFloating(c, t) {
    for (let i = 0; i < 9; i++) {
      const x = 120 + hrand(i, 11) * 1360, y = 140 + hrand(i, 12) * 260 + Math.sin(t * 0.8 + i) * 18;
      drawCard(c, x, y, 34 + hrand(i, 13) * 20, i % 3, { flip: (Math.sin(t * 0.9 + i) + 1) / 2, rot: Math.sin(t * 0.5 + i) * 0.2, glow: 14 });
    }
  }
  drawIntro(c, t) {
    // khối mật mã tách thành ba thẻ: câu hỏi – đáp án – giải thích
    const k = E(t, 2.5, 5);
    for (let s = 0; s < 3; s++) {
      const x = lerp(800, 800 + (s - 1) * 300, k), y = lerp(330, 300, k) + Math.sin(t * 2 + s) * 10;
      const out = E(t, 9.5, 11.5); const fx = lerp(x, [260, 800, 1340][s], out), fy = lerp(y, 760, out);
      drawCard(c, fx, fy, lerp(180, 110, out), s, { flip: seg(t, 3 + s * 0.4, 4 + s * 0.4), rot: (1 - k) * (s - 1) * 0.3 + Math.sin(t + s) * 0.05, glow: 40 });
    }
    if (t < 3.2) { const a = 1 - seg(t, 2.4, 3.2); c.save(); c.globalAlpha = a; c.translate(800, 330); c.rotate(t * 0.8); drawPiece(c, -90, -90, 180, 180, '#5fe3ff', { glow: 50 }); c.restore(); }
    // các tia nối ba thẻ khi "kết nối"
    if (t > 5.5 && t < 9.5) {
      const a = seg(t, 5.5, 6.5) * (1 - seg(t, 8.8, 9.5)); c.save(); c.globalAlpha = a; c.strokeStyle = '#ffe14d'; c.lineWidth = 8; c.shadowColor = '#ffe14d'; c.shadowBlur = 24;
      c.beginPath(); c.moveTo(500, 300); c.lineTo(800, 300); c.lineTo(1100, 300); c.stroke(); c.restore();
      this.cue(5.6, () => sfx.connect()); this.cue(6.4, () => sfx.linked());
    }
    this.cue(0.3, () => sfx.scan()); this.cue(3, () => sfx.deal(3)); this.cue(10, () => sfx.whoosh());
  }
  drawDeal(c, t) {
    // thẻ bay từ cổng không gian về từng cụm
    for (const cl of this.clusters) {
      for (let i = 0; i < Math.min(9, cl.members.length); i++) {
        const st = 0.3 + cl.idx * 0.15 + i * 0.07; const k = seg(t, st, st + 0.9); if (k <= 0 || k >= 1) continue;
        const kk = ease(k); const x = lerp(800, cl.x + (i - 4) * 20, kk), y = lerp(520, cl.y - 120, kk) - Math.sin(kk * Math.PI) * 200;
        drawCard(c, x, y, 40, i % 3, { flip: kk, rot: kk * TAU, glow: 18 });
      }
    }
    this.cue(0.3, () => sfx.deal(6));
  }
}
