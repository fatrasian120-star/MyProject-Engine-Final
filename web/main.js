'use strict';
// ============================================================================
// main.js — menjalankan scene: aktor, kamera, props, overlay. Dipanggil oleh render.js (Playwright)
// ============================================================================
const FRAME_W = 2.9, wx = x => (x - .5) * FRAME_W;
let ST, WORLD, SB, CHARS = {}, STARTS = [], SCENEPROPS = {}, FXCTX;
const $ = id => document.getElementById(id);

window.boot = (sb) => {
  SB = sb; ST = new Stage($('gl'), 720, 1280); WORLD = buildSawah(ST.gx); ST.renderShadowStatic(WORLD);
  FXCTX = $('fxc').getContext('2d'); let acc = 0; STARTS = sb.scenes.map(s => { const a = acc; acc += s.durasi; return a; });
  for (const id in sb.tokoh) CHARS[id] = new Char(ST.gx, sb.tokoh[id], id);
  return { tris: WORLD.statics.reduce((a, n) => a + n.mesh.count / 3, 0), chunks: WORLD.statics.length, clumps: WORLD.clumps, samples: ST.samples };
};

function scenePropsFor(si) {
  if (SCENEPROPS[si]) return SCENEPROPS[si];
  const s = SB.scenes[si], arr = []; (s.props || []).forEach((p, i) => { if (p.jenis === 'teks') return; arr.push(makeProp(ST.gx, p, si * 10 + i)); });
  return (SCENEPROPS[si] = arr);
}

function cameraFor(si, t, s, focusPos) {
  const dur = s.durasi, p = ease(t / dur), cam = s.kamera || ['geser-kanan', 'geser-kiri'][si % 2];
  if (typeof cam === 'object' && cam.orbit) {   // kamera mengorbit: {c:[x,y,z] pusat, r, h, a0, a1 (derajat), t0, t1 (target), fov, aper}
    const o = cam.orbit, u = clamp(t / dur), k = u * .85 + ease(u) * .15, a = lerp(o.a0, o.a1, k) * PI / 180;
    return { pos: [o.c[0] + o.r * Math.sin(a), o.h + Math.sin(t * 1.1) * .015, o.c[2] - o.r * Math.cos(a)], target: o.t0.map((v, j) => lerp(v, (o.t1 || o.t0)[j], k)), fov: o.fov ?? 40, aper: o.aper ?? .8 };
  }
  if (typeof cam === 'object') {   // kamera kunci-frame: [{t:0..1, pos:[x,y,z], target:[x,y,z], fov, aper}, ...]
    const ks = cam.kunci, u = t / dur; let i = 0; while (i < ks.length - 2 && u > ks[i + 1].t) i++;
    const A = ks[i], B = ks[Math.min(i + 1, ks.length - 1)], k = B.t === A.t ? 1 : ease((u - A.t) / (B.t - A.t));
    const L = (a, b) => a.map((v, j) => lerp(v, b[j], k));
    const o = { pos: L(A.pos, B.pos), target: L(A.target, B.target), fov: lerp(A.fov ?? 40, B.fov ?? 40, k), aper: lerp(A.aper ?? .8, B.aper ?? .8, k) };
    o.pos[0] += Math.sin(t * .8 + si) * .02; o.pos[1] += Math.sin(t * 1.1 + si * 2) * .012; return o;
  }
  let cx = 0, cy = 1.30, cz = 6.4, tx = 0, ty = 1.22, tz = 0, fov = 40, aper = .8;
  if (cam === 'geser-kanan') { cx = -.55 + 1.1 * p; tx = cx * .6; }
  else if (cam === 'geser-kiri') { cx = .55 - 1.1 * p; tx = cx * .6; }
  else if (cam === 'zoom-in') { cz = 7.0 - 1.7 * p; }
  else if (cam === 'zoom-out') { cz = 5.2 + 1.7 * p; }
  else if (cam === 'dekat') {
    const k = ease(t / .55), f = focusPos || [0, 1.5, 0];
    cx = lerp(0, f[0] + .35, k); cy = lerp(1.30, f[1] + .05, k); cz = lerp(6.4, 2.35, k); tx = lerp(0, f[0], k); ty = lerp(1.22, f[1] - .02, k); fov = lerp(38, 33, k); aper = lerp(.8, 2.4, k);
  }
  if (si > 0 && cam !== 'dekat') cx += (1 - ease(t / .4)) * (si % 2 ? .5 : -.5);
  cx += Math.sin(t * .8 + si) * .035; cy += Math.sin(t * 1.1 + si * 2) * .02;
  if (s.efek === 'guncang' || s.efek === 'puing') { const q = Math.max(0, 1 - t / .9); cx += Math.sin(t * 60) * .07 * q; cy += Math.cos(t * 53) * .05 * q; }
  return { pos: [cx, cy, cz], target: [tx, ty, tz], fov, aper };
}

window.drawFrame = (si, t) => {
  const s = SB.scenes[si], dur = s.durasi, gt = STARTS[si] + t; UI.begin();
  const present = new Set(), info = {}, W = { wx, levY: WORLD.levY, waterY: 0, chars: CHARS, info, dur };
  let focusPos = null;
  for (const a of (s.aktor || [])) {
    const ch = CHARS[a.id]; if (!ch) continue; present.add(a.id);
    const x0 = a.x ?? .5, x1 = a.jalan_ke ?? x0, wk = clamp((t / dur - (a.mulai || 0)) / Math.max(a.lama ?? .85, .05));
    const walking = x1 !== x0, mv = walking ? wk : 0, mj = a.maju ? ease(clamp((t / dur - (a.maju_mulai || 0)) / ((a.maju_akhir || 1) - (a.maju_mulai || 0)))) : 0, ax = lerp(x0, x1, mv) + (a.maju || 0) * mj;   // jalan: kecepatan konstan
    let act = a.aksi || 'diam', mt = t; const sw = (a.ganti ?? .6) * dur;
    // fase langkah mengikuti jarak tempuh (1 siklus = 1.36 m) -> kaki tidak "meluncur" & tidak jalan di tempat
    const dist = Math.abs(ax - x0) * FRAME_W, ph = dist / 1.36 * 2 * PI;
    const amp = walking ? Math.min(1, Math.min(wk, 1 - wk) / .07) : 0;
    if (act === 'jalan') act = 'diam';
    let P;
    if (a.aksi_akhir && t > sw) { act = a.aksi_akhir; mt = t - sw; const k = clamp(mt / .22); P = lerpPose(poseOf(a.aksi && a.aksi !== 'jalan' ? a.aksi : 'diam', gt, t), poseOf(act, gt, mt), ease(k)); }
    else P = poseOf(act, gt, mt);
    if (amp > 0) { const B = P; P = lerpPose(P, poseOf('jalan', gt, mt, ph), Math.min(1, amp)); for (const k of ['tool', 'hand', 'spray', 'pour', 'lift']) if (B[k] !== undefined) P[k] = B[k]; act = 'jalan'; }
    if (a.maju && act === 'gali' && mj > 0 && mj < 1) { const st = Math.abs((a.maju || 0) * mj) * FRAME_W / .62 * 2 * PI; P.lL = .32 + Math.sin(st) * .26; P.lR = -.26 - Math.sin(st) * .26; }
    if (a.geleng) { const g = clamp((t - (a.geleng.mulai ?? 0) * dur) / .25); const G = poseOf('geleng', gt, mt); for (const k of ['hy', 'hx', 'smile', 'browA', 'eye', 'mo']) P[k] = lerp(P[k], G[k], g); }
    if (a.noleh) { const g = ease(clamp((t - (a.noleh.mulai ?? 0) * dur) / .5)); P.hy = lerp(P.hy, (x1 >= x0 ? 1 : -1) * .95, g); P.hx = lerp(P.hx, .05, g); P.smile = lerp(P.smile, .1, g); P.browL = lerp(P.browL, .3, g); P.browR = lerp(P.browR, .3, g); }
    let face = a.hadap ?? (x1 >= x0 ? 1 : -1); if (amp > 0) face = x1 >= x0 ? 1 : -1;
    ch.spec.hadap = face; ch.setTransform(wx(ax), a.z ?? 0, (amp > .5 ? face * 1.15 : (a.yaw !== undefined && act !== 'jalan' ? (a.yaw_akhir !== undefined ? lerp(a.yaw, a.yaw_akhir, ease((t - sw) / .4)) : a.yaw) : face * .5)), a.skala ? .92 * a.skala : .92); ch.root.p[1] = WORLD.levY;
    { // lip-sync: mulut mengikuti amplitudo suara narasi (hero = narator; Pak Haji saat mengucap kutipan bubble)
      const env = (window.ENVA && ENVA[Math.min(ENVA.length - 1, Math.max(0, Math.round(gt * 60)))]) || 0;
      const bsp = s.bubble && s.bubble.oleh === a.id && t >= (s.bubble.mulai ?? .15) * dur;
      const narr = a.id === 'hero' && !(s.bubble && s.bubble.oleh !== 'hero'), calm = ['diam', 'bicara', 'tunjuk', 'jalan', 'tolak', 'pikir', 'sombong', 'duduk', 'jongkok_diam'].includes(act);
      if (window.ENVA && calm && (bsp || narr)) { const e = Math.min(1, env * 1.25); P.mo = e > .12 ? .15 + e * .75 : 0; P.mw = .9 + e * .25; P.smile = P.mo ? .1 : Math.max(P.smile, .3); }
      else if (window.ENVA && act === 'bicara') P.mo = 0; }
    if (!P.lookx) { const o = (s.aktor || []).find(q => q !== a && CHARS[q.id]); if (o) { const ox = o.jalan_ke !== undefined ? lerp(o.x ?? .5, o.jalan_ke, clamp((t / dur - (o.mulai || 0)) / Math.max(o.lama ?? .85, .05))) : (o.x ?? .5); P.lookx = Math.sign(ox - ax) * .45; } }
    ch.apply(P, gt); ch.root.update(null); info[a.id] = { act, mt, ax, a, P };
    if (a.id === (s.fokus || (s.bubble || {}).oleh) || !focusPos) focusPos = [wx(ax), WORLD.levY + 1.5, 0];
  }
  const props = scenePropsFor(si); const dyn = [];
  for (const id in CHARS) { CHARS[id].root.visible = present.has(id); dyn.push(CHARS[id].root); }
  for (const p of props) { p.update(gt, t, W); dyn.push(p.node); for (const e of (p.extra || [])) dyn.push(e); }
  const cam = cameraFor(si, t, s, focusPos), dist = V.len(V.sub(cam.pos, cam.target));
  if (s.sawah === 'kering') { if (!window.MUD) { const mn = new Node(ST.gx.cached('mud', () => box(240, .04, 90))); mn.tint = [.36, .25, .17]; mn.noShadow = true; mn.p = [0, .0, -46.3]; window.MUD = mn; } dyn.push(window.MUD); }
  ST.renderFrame({ world: (s.sawah === 'kering' || s.kabut !== undefined) ? Object.assign({}, WORLD, s.sawah === 'kering' ? { water: [] } : {}, s.kabut !== undefined ? { look: Object.assign({}, WORLD.look, { fogD: WORLD.look.fogD * s.kabut }) } : {}) : WORLD, dyn, cam, time: gt, focus: dist, aper: cam.aper, maxR: 7, bloom: .30, rays: .38, skyCoc: .22, flash: s.efek === 'kilat' ? (t >= (s.kilatT || 0) * dur ? Math.max(0, 1 - (t - (s.kilatT || 0) * dur) / .25) * .8 : 0) : 0 });
  // ------- overlay
  const scr = (id, dy = 0) => { const h = CHARS[id].headWorld(); h[1] += dy; return ST.project(h); };
  for (const a of (s.aktor || [])) {
    const inf = info[a.id]; if (!inf) continue; const [sx, sy] = scr(a.id, .18);
    if (a.label) UI.label(a.id, a.label, sx, sy - 30, a.warnaLabel);
    const k = clamp(inf.mt / .25);
    if (inf.act === 'tertawa') UI.emote('ha' + a.id, (Math.floor(gt * 4) % 2) ? 'HA HA!' : 'HA HA', sx + (info[a.id].a.hadap < 0 ? -190 : 190), sy + 10, 1, Math.sin(gt * 9) * 7, 'ha');
    if (inf.act === 'kaget') UI.emote('ex' + a.id, '!', sx, sy - 70, k, Math.sin(gt * 30) * 5, 'ex');
    if (inf.act === 'pikir') UI.thought(a.id, sx, sy, gt);
  }
  if (s.bubble && info[s.bubble.oleh]) { const [sx, sy] = scr(s.bubble.oleh, .08); UI.bubble(s.bubble.teks.replace(/^["“]|["”]$/g, ''), sx, sy, (t - dur * (s.bubble.mulai ?? .15)) / .35); }
  (s.props || []).forEach((p, i) => { if (p.jenis === 'teks') UI.card({ jenis: 'starburst', teks: p.teks, sub: p.sub, mulai: p.mulai ?? .2, x: .5, y: .3 }, t, dur, 100 + i); });
  (s.kartu || []).forEach((c, i) => UI.card(c.tahan ? Object.assign({}, c, { akhir: (dur + c.tahan) / dur }) : c, t, dur, i));
  for (let sj = Math.max(0, si - 2); sj < si; sj++) { const dj = SB.scenes[sj].durasi; (SB.scenes[sj].kartu || []).forEach((c, i) => { if (c.tahan && gt < STARTS[sj] + dj + c.tahan) UI.card(Object.assign({}, c, { akhir: (dj + c.tahan) / dj }), gt - STARTS[sj], dj, i); }); }   // kartu bertahan sampai scene berikutnya
  UI.caption(s.narasi, t, dur); UI.hide(); UI.fx(FXCTX, gt, si);
  return true;
};
