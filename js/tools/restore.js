// 写真修復（ブラウザ内の画像処理。AI推論ではなく、レベル補正・ホワイトバランス・ノイズ低減・シャープ化・拡大）
import {
  h, icon, toast, chipGroup, slider, dropzone, isImageFile, loadImageFile,
  canvasToBlob, downloadBlob, makeThumb, formatBytes, clamp,
} from '../ui.js';
import { history, pending } from '../store.js';

const PRESETS = [
  { id: 'auto', label: 'おまかせ', o: { levels: true, wb: false, sat: 112, denoise: 25, sharpen: 35, scale: 1 } },
  { id: 'faded', label: '色あせ復元', o: { levels: true, wb: true, sat: 135, denoise: 25, sharpen: 40, scale: 1 } },
  { id: 'noisy', label: 'ノイズ除去', o: { levels: true, wb: false, sat: 105, denoise: 70, sharpen: 25, scale: 1 } },
  { id: 'blurry', label: 'ぼやけ補正', o: { levels: true, wb: false, sat: 110, denoise: 15, sharpen: 80, scale: 2 } },
];
const SCALES = [{ id: 1, label: '等倍' }, { id: 2, label: '2倍' }, { id: 3, label: '3倍' }];
const MAX_PIXELS = 36e6;

// ---- 画像処理（RGBA の Uint8ClampedArray を直接加工） ----
function autoLevels(d) {
  const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  for (let i = 0; i < d.length; i += 4) { hist[0][d[i]]++; hist[1][d[i + 1]]++; hist[2][d[i + 2]]++; }
  const n = d.length / 4;
  const cut = n * 0.005;
  const los = [0, 0, 0], his = [255, 255, 255];
  for (let c = 0; c < 3; c++) {
    let acc = 0;
    for (let v = 0; v < 256; v++) { acc += hist[c][v]; if (acc > cut) { los[c] = v; break; } }
    acc = 0;
    for (let v = 255; v >= 0; v--) { acc += hist[c][v]; if (acc > cut) { his[c] = v; break; } }
  }
  // 色が極端に変わらないよう、各色の端点を全体の平均と半分ずつ混ぜる（色かぶりはホワイトバランスで直す）
  const avgLo = (los[0] + los[1] + los[2]) / 3, avgHi = (his[0] + his[1] + his[2]) / 3;
  const lut = [];
  for (let c = 0; c < 3; c++) {
    let lo = (los[c] + avgLo) / 2, hi = (his[c] + avgHi) / 2;
    if (hi - lo < 24) { lo = 0; hi = 255; }
    const t = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) {
      const stretched = ((v - lo) / (hi - lo)) * 255;
      t[v] = v + (stretched - v) * 0.9;
    }
    lut.push(t);
  }
  for (let i = 0; i < d.length; i += 4) { d[i] = lut[0][d[i]]; d[i + 1] = lut[1][d[i + 1]]; d[i + 2] = lut[2][d[i + 2]]; }
}

function whiteBalance(d) {
  let r = 0, g = 0, b = 0;
  const n = d.length / 4;
  for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
  r /= n; g /= n; b /= n;
  const avg = (r + g + b) / 3;
  const kr = clamp(avg / (r || 1), 0.7, 1.4), kg = clamp(avg / (g || 1), 0.7, 1.4), kb = clamp(avg / (b || 1), 0.7, 1.4);
  for (let i = 0; i < d.length; i += 4) { d[i] *= kr; d[i + 1] *= kg; d[i + 2] *= kb; }
}

function saturate(d, s) {
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    d[i] = l + (r - l) * s; d[i + 1] = l + (g - l) * s; d[i + 2] = l + (b - l) * s;
  }
}

// 3x3平均との差が小さい（=ノイズらしい）画素だけを平均へ寄せる。輪郭は残る
function denoise(d, w, hh, amt) {
  const src = new Uint8ClampedArray(d);
  const thr = 10 + amt * 50;
  const k = Math.min(1, amt * 2);
  const stride = w * 4;
  for (let y = 1; y < hh - 1; y++) {
    let i = y * stride + 4;
    for (let x = 1; x < w - 1; x++, i += 4) {
      for (let c = 0; c < 3; c++) {
        const j = i + c;
        const v = src[j];
        const m = (src[j - stride - 4] + src[j - stride] + src[j - stride + 4] + src[j - 4] + v + src[j + 4] + src[j + stride - 4] + src[j + stride] + src[j + stride + 4]) / 9;
        const diff = Math.abs(v - m);
        if (diff < thr) d[j] = v + (m - v) * k * (1 - diff / thr);
      }
    }
  }
}

// アンシャープマスク（3x3平均との差を強調）
function sharpen(d, w, hh, amt) {
  const src = new Uint8ClampedArray(d);
  const k = amt * 1.8;
  const stride = w * 4;
  for (let y = 1; y < hh - 1; y++) {
    let i = y * stride + 4;
    for (let x = 1; x < w - 1; x++, i += 4) {
      for (let c = 0; c < 3; c++) {
        const j = i + c;
        const v = src[j];
        const m = (src[j - stride - 4] + src[j - stride] + src[j - stride + 4] + src[j - 4] + v + src[j + 4] + src[j + stride - 4] + src[j + stride] + src[j + stride + 4]) / 9;
        d[j] = v + (v - m) * k;
      }
    }
  }
}

export default {
  title: '写真修復',
  mount(root) {
    const incoming = pending.take() || {};
    let src = null;
    let srcName = 'photo';
    let o = { ...PRESETS[0].o };
    let presetOn = 'auto';
    let timer = 0;
    let fmtJpeg = false;

    const stage = h('div', { class: 'stage' });
    const side = h('div', { class: 'panel scroll' });
    const before = h('canvas');
    const after = h('canvas', { class: 'after' });
    const status = h('span', { class: 'muted small' });
    const cmp = h('div', { class: 'compare' },
      before, after,
      h('span', { class: 'cmp-label l' }, 'BEFORE'), h('span', { class: 'cmp-label r' }, 'AFTER'),
      h('div', { class: 'cmp-line' }, h('span', { class: 'cmp-knob' }, '↔')));

    // 比較スライダー（ドラッグ / クリックで境界を動かす）
    let dragging = false;
    const setPos = (e) => {
      const r = cmp.getBoundingClientRect();
      cmp.style.setProperty('--pos', clamp(((e.clientX - r.left) / r.width) * 100, 0, 100).toFixed(1) + '%');
    };
    cmp.addEventListener('pointerdown', (e) => { dragging = true; cmp.setPointerCapture(e.pointerId); setPos(e); });
    cmp.addEventListener('pointermove', (e) => { if (dragging) setPos(e); });
    cmp.addEventListener('pointerup', () => { dragging = false; });
    cmp.addEventListener('pointercancel', () => { dragging = false; });

    function run() {
      clearTimeout(timer);
      status.textContent = '処理中…';
      timer = setTimeout(() => requestAnimationFrame(process), 350);
    }

    function process() {
      if (!src) return;
      const t0 = performance.now();
      const nw = src.naturalWidth, nh = src.naturalHeight;
      let s = o.scale;
      let note = '';
      if (nw * s * nh * s > MAX_PIXELS) {
        s = Math.sqrt(MAX_PIXELS / (nw * nh));
        note = s < 1 ? '（大きすぎるため縮小して処理）' : '（上限まで拡大）';
      }
      const w = Math.max(1, Math.round(nw * s)), hh = Math.max(1, Math.round(nh * s));
      after.width = w; after.height = hh;
      const ctx = after.getContext('2d', { willReadFrequently: true });
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(src, 0, 0, w, hh);
      const img = ctx.getImageData(0, 0, w, hh);
      const d = img.data;
      if (o.denoise > 0) denoise(d, w, hh, o.denoise / 100);
      if (o.wb) whiteBalance(d);
      if (o.levels) autoLevels(d);
      if (o.sat !== 100) saturate(d, o.sat / 100);
      if (o.sharpen > 0) sharpen(d, w, hh, o.sharpen / 100);
      ctx.putImageData(img, 0, 0);
      // 比較用の元画像は同じ縦横比・同じ解像度で並べる
      before.width = w; before.height = hh;
      const bctx = before.getContext('2d');
      bctx.imageSmoothingQuality = 'high';
      bctx.drawImage(src, 0, 0, w, hh);
      cmp.style.setProperty('--ar', String(w / hh));
      status.textContent = `${w} × ${hh}px ・ ${Math.round(performance.now() - t0)}ms ${note}`;
    }

    const sliderRefs = {};
    const presetG = chipGroup(PRESETS, presetOn, (id) => {
      presetOn = id;
      o = { ...PRESETS.find((x) => x.id === id).o };
      syncUi(); run();
    });
    const scaleG = chipGroup(SCALES, o.scale, (v) => { o.scale = v; presetOn = ''; presetG.set(''); run(); });
    const levelsBox = h('input', { type: 'checkbox' });
    const wbBox = h('input', { type: 'checkbox' });
    const check = (box, label, key, hint) => {
      box.addEventListener('change', () => { o[key] = box.checked; presetOn = ''; presetG.set(''); run(); });
      return h('label', { class: 'check' }, box, h('span', {}, h('b', {}, label), h('small', { class: 'muted' }, hint)));
    };
    function syncUi() {
      levelsBox.checked = o.levels; wbBox.checked = o.wb;
      for (const k of ['sat', 'denoise', 'sharpen']) sliderRefs[k]?.set(o[k]);
      scaleG.set(o.scale); presetG.set(presetOn);
    }
    const mk = (key, label, min, max, unit, def) => {
      const ref = slider({ label, min, max, value: o[key], unit, def, onInput: (v) => { o[key] = v; presetOn = ''; presetG.set(''); run(); } });
      sliderRefs[key] = ref;
      return ref.el;
    };

    function buildSide() {
      side.replaceChildren(
        h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'プリセット'), presetG.el),
        h('div', { class: 'field' },
          check(levelsBox, '自動レベル補正', 'levels', '色あせ・白っぽさを引き締める'),
          check(wbBox, 'ホワイトバランス', 'wb', '全体の色かぶりを中和する')),
        h('div', { class: 'field' },
          mk('sat', '彩度', 50, 200, '%', 100),
          mk('denoise', 'ノイズ除去', 0, 100, '', 0),
          mk('sharpen', 'シャープ', 0, 100, '', 0)),
        h('div', { class: 'field' }, h('span', { class: 'field-label' }, '拡大'), scaleG.el),
        h('div', { class: 'field' }, h('span', { class: 'field-label' }, '保存形式'),
          chipGroup([{ id: 'png', label: 'PNG' }, { id: 'jpg', label: 'JPEG' }], fmtJpeg ? 'jpg' : 'png', (v) => { fmtJpeg = v === 'jpg'; }).el),
        h('div', { class: 'row wrap gap' },
          h('button', { type: 'button', class: 'btn primary', html: icon('download', 18) + '<span>保存</span>', onclick: save }),
          h('button', { type: 'button', class: 'btn', html: icon('film', 16) + '<span>動画にする</span>', onclick: () => sendTo('image2video') }),
          h('button', { type: 'button', class: 'btn', html: icon('sliders', 16) + '<span>編集へ</span>', onclick: () => sendTo('editor') })),
        h('p', { class: 'hint' }, 'AIによる再構成ではなく、色・ノイズ・シャープさを整える画像処理です。大きく傷んだ写真や顔のディテール復元には向きません。'));
      syncUi();
    }

    async function save() {
      try {
        const type = fmtJpeg ? 'image/jpeg' : 'image/png';
        const blob = await canvasToBlob(after, type, fmtJpeg ? 0.93 : undefined);
        const stem = srcName.replace(/\.[^.]+$/, '') || 'photo';
        downloadBlob(blob, `${stem}-restored.${fmtJpeg ? 'jpg' : 'png'}`);
        history.add({ tool: 'restore', meta: `${after.width}×${after.height} · ${fmtJpeg ? 'JPEG' : 'PNG'} · ${formatBytes(blob.size)}`, thumb: makeThumb(after, after.width, after.height) });
        toast('保存しました');
      } catch (e) { toast(e.message, 'err'); }
    }

    async function sendTo(tool) {
      try {
        const blob = await canvasToBlob(after, 'image/png');
        pending.set({ file: new File([blob], 'restored.png', { type: 'image/png' }) });
        location.hash = '#/' + tool;
      } catch (e) { toast(e.message, 'err'); }
    }

    async function openFile(file) {
      if (!isImageFile(file)) return;
      try { src = await loadImageFile(file); } catch (e) { toast(e.message, 'err'); return; }
      srcName = file.name || 'photo';
      buildSide();
      stage.replaceChildren(
        h('div', { class: 'stage-bar' }, status, h('span', { class: 'spacer' }),
          h('span', { class: 'muted small' }, '境目をドラッグして比較'),
          h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { src = null; showDrop(); } }, '別の画像を開く')),
        h('div', { class: 'canvas-wrap' }, cmp));
      cmp.style.setProperty('--pos', '50%');
      status.textContent = '処理中…';
      requestAnimationFrame(() => setTimeout(process, 0));
    }

    function showDrop() {
      clearTimeout(timer);
      side.replaceChildren(h('p', { class: 'muted' }, '写真を開くと、補正メニューがここに表示されます。'));
      stage.replaceChildren(dropzone({ onFile: openFile, title: '修復する写真をドラッグ＆ドロップ' }));
    }

    const pre = incoming.settings?.preset && PRESETS.find((x) => x.id === incoming.settings.preset);
    if (pre) { presetOn = pre.id; o = { ...pre.o }; }

    root.append(h('section', { class: 'tool' },
      h('div', { class: 'tool-head' }, h('h1', { class: 'page-title' }, '写真修復'), h('span', { class: 'local-tag' }, '端末内で処理')),
      h('div', { class: 'tool-layout rev' }, stage, side)));

    showDrop();
    if (pre) stage.prepend(h('p', { class: 'tpl-note' }, `プリセット「${pre.label}」を適用します。写真を選んでください。`));
    if (incoming.file) openFile(incoming.file);

    return () => { clearTimeout(timer); };
  },
};
