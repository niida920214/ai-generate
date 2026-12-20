// 画像エディター（ブラウザ内のCanvasだけで処理。画像は外部へ送信されません）
import {
  h, icon, toast, chipGroup, slider, dropzone, isImageFile, loadImageFile,
  canvasToBlob, downloadBlob, makeThumb, formatBytes,
} from '../ui.js';
import { history, pending } from '../store.js';

const DEF = { brightness: 100, contrast: 100, saturate: 100, hue: 0, blur: 0, grayscale: 0, sepia: 0, invert: 0 };

const SLIDERS = [
  { key: 'brightness', label: '明るさ', min: 40, max: 180, unit: '%' },
  { key: 'contrast', label: 'コントラスト', min: 40, max: 200, unit: '%' },
  { key: 'saturate', label: '彩度', min: 0, max: 250, unit: '%' },
  { key: 'hue', label: '色相', min: -180, max: 180, unit: '°' },
  { key: 'blur', label: 'ぼかし', min: 0, max: 20, unit: '' },
  { key: 'grayscale', label: 'モノクロ', min: 0, max: 100, unit: '%' },
  { key: 'sepia', label: 'セピア', min: 0, max: 100, unit: '%' },
  { key: 'invert', label: '反転', min: 0, max: 100, unit: '%' },
];

const PRESETS = [
  { id: 'original', label: 'オリジナル', v: {} },
  { id: 'mono', label: 'モノクロ', v: { grayscale: 100, contrast: 115 } },
  { id: 'sepia', label: 'セピア', v: { sepia: 85, contrast: 105, brightness: 104 } },
  { id: 'vivid', label: 'ビビッド', v: { saturate: 150, contrast: 112 } },
  { id: 'warm', label: 'ウォーム', v: { sepia: 22, saturate: 125, brightness: 104 } },
  { id: 'cool', label: 'クール', v: { hue: -12, saturate: 105, brightness: 102, contrast: 105 } },
  { id: 'fade', label: 'フェード', v: { contrast: 86, brightness: 110, saturate: 80, sepia: 12 } },
  { id: 'drama', label: 'ドラマ', v: { contrast: 140, brightness: 92, saturate: 112 } },
];

const CROPS = [
  { id: 'none', label: 'なし' }, { id: '1:1', label: '1:1' }, { id: '4:3', label: '4:3' },
  { id: '3:4', label: '3:4' }, { id: '16:9', label: '16:9' }, { id: '9:16', label: '9:16' },
];

const SIZES = [
  { id: 1024, label: '1024px' }, { id: 2048, label: '2048px' }, { id: 4096, label: '4096px' },
];

const FORMATS = [
  { id: 'image/png', label: 'PNG', ext: 'png' },
  { id: 'image/jpeg', label: 'JPEG', ext: 'jpg' },
  { id: 'image/webp', label: 'WebP', ext: 'webp' },
];

const supportsFilter = (() => {
  try { return 'filter' in document.createElement('canvas').getContext('2d'); } catch { return false; }
})();

const cssFilter = (v, scale = 1) =>
  `brightness(${v.brightness}%) contrast(${v.contrast}%) saturate(${v.saturate}%) hue-rotate(${v.hue}deg) ` +
  `blur(${(v.blur * scale).toFixed(2)}px) grayscale(${v.grayscale}%) sepia(${v.sepia}%) invert(${v.invert}%)`;

export default {
  title: '画像エディター',
  mount(root) {
    const incoming = pending.take() || {};
    let p = { ...DEF };
    const geo = { rot: 0, flipH: false, flipV: false, crop: 'none', maxSide: 2048 };
    let src = null;
    let srcName = 'image';
    let base = null;
    let raf = 0;
    let fmt = FORMATS[0];
    let quality = 92;

    const canvas = h('canvas', { class: 'edit-canvas' });
    const ctx = canvas.getContext('2d');
    const stage = h('div', { class: 'stage' });
    const side = h('div', { class: 'panel scroll' });
    const sliderRefs = {};

    function buildBase() {
      const nw = src.naturalWidth, nh = src.naturalHeight;
      const s = Math.min(1, geo.maxSide / Math.max(nw, nh));
      const w = Math.max(1, Math.round(nw * s)), hh = Math.max(1, Math.round(nh * s));
      const swap = geo.rot % 180 !== 0;
      base = document.createElement('canvas');
      base.width = swap ? hh : w;
      base.height = swap ? w : hh;
      const c = base.getContext('2d');
      c.translate(base.width / 2, base.height / 2);
      c.scale(geo.flipH ? -1 : 1, geo.flipV ? -1 : 1);
      c.rotate((geo.rot * Math.PI) / 180);
      c.drawImage(src, -w / 2, -hh / 2, w, hh);
    }

    function cropRect() {
      const W = base.width, H = base.height;
      if (geo.crop === 'none') return [0, 0, W, H];
      const [a, b] = geo.crop.split(':').map(Number);
      const target = a / b;
      let w = W, hh = W / target;
      if (hh > H) { hh = H; w = H * target; }
      return [(W - w) / 2, (H - hh) / 2, w, hh].map(Math.round);
    }

    function render() {
      raf = 0;
      if (!base) return;
      const [sx, sy, sw, sh] = cropRect();
      if (canvas.width !== sw || canvas.height !== sh) { canvas.width = sw; canvas.height = sh; }
      ctx.clearRect(0, 0, sw, sh);
      ctx.filter = supportsFilter ? cssFilter(p, sw / 1000) : 'none';
      ctx.drawImage(base, sx, sy, sw, sh, 0, 0, sw, sh);
      ctx.filter = 'none';
      info.textContent = `${sw} × ${sh}px`;
    }
    const schedule = () => { if (!raf) raf = requestAnimationFrame(render); };

    function syncSliders() { for (const s of SLIDERS) sliderRefs[s.key].set(p[s.key]); }
    function geometryChanged() { buildBase(); schedule(); }

    const info = h('span', { class: 'muted small' });
    const presetRow = h('div', { class: 'preset-row' });
    let presetOn = 'original';
    function renderPresets(thumb) {
      presetRow.innerHTML = '';
      for (const pr of PRESETS) {
        presetRow.append(h('button', {
          type: 'button', class: 'preset' + (pr.id === presetOn ? ' on' : ''),
          onclick: () => { p = { ...DEF, ...pr.v }; presetOn = pr.id; syncSliders(); renderPresets(thumb); schedule(); },
        }, h('img', { src: thumb, alt: '', style: { filter: cssFilter({ ...DEF, ...pr.v }, 0) } }), h('span', {}, pr.label)));
      }
    }

    function buildSide() {
      side.innerHTML = '';
      side.append(h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'フィルター'), presetRow));
      const sl = h('div', { class: 'field' }, h('span', { class: 'field-label' }, '調整（ダブルクリックでリセット）'));
      for (const s of SLIDERS) {
        const ref = slider({
          label: s.label, min: s.min, max: s.max, value: p[s.key], unit: s.unit, def: DEF[s.key],
          onInput: (v) => { p[s.key] = v; presetOn = ''; schedule(); },
        });
        sliderRefs[s.key] = ref;
        sl.append(ref.el);
      }
      side.append(sl);

      const btn = (ic, label, fn) => h('button', { type: 'button', class: 'btn sm', html: icon(ic, 16) + `<span>${label}</span>`, onclick: fn });
      side.append(
        h('div', { class: 'field' }, h('span', { class: 'field-label' }, '回転・反転'),
          h('div', { class: 'row wrap gap' },
            btn('rotl', '左へ', () => { geo.rot = (geo.rot + 270) % 360; geometryChanged(); }),
            btn('rotr', '右へ', () => { geo.rot = (geo.rot + 90) % 360; geometryChanged(); }),
            btn('flipH', '左右反転', () => { geo.flipH = !geo.flipH; geometryChanged(); }),
            btn('flipV', '上下反転', () => { geo.flipV = !geo.flipV; geometryChanged(); }))),
        h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'トリミング（中央を切り出し）'),
          chipGroup(CROPS, geo.crop, (v) => { geo.crop = v; schedule(); }).el),
        h('div', { class: 'field' }, h('span', { class: 'field-label' }, '最大サイズ（長辺）'),
          chipGroup(SIZES, geo.maxSide, (v) => { geo.maxSide = v; geometryChanged(); }).el),
        h('div', { class: 'field' }, h('span', { class: 'field-label' }, '保存形式'),
          chipGroup(FORMATS, fmt.id, (v) => { fmt = FORMATS.find((f) => f.id === v); qWrap.hidden = v === 'image/png'; }).el),
      );
      const q = slider({ label: '画質', min: 50, max: 100, value: quality, unit: '%', onInput: (v) => { quality = v; } });
      qWrap.replaceChildren(q.el);
      qWrap.hidden = fmt.id === 'image/png';
      side.append(qWrap,
        h('div', { class: 'row wrap gap' },
          h('button', { type: 'button', class: 'btn primary', html: icon('download', 18) + '<span>保存</span>', onclick: save }),
          h('button', { type: 'button', class: 'btn', onclick: reset }, 'リセット')),
        h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'この画像を他のツールで使う'),
          h('div', { class: 'row wrap gap' },
            h('button', { type: 'button', class: 'btn sm', html: icon('film', 16) + '<span>動画にする</span>', onclick: () => sendTo('image2video') }),
            h('button', { type: 'button', class: 'btn sm', html: icon('wand', 16) + '<span>写真修復へ</span>', onclick: () => sendTo('restore') }))));
      if (!supportsFilter) {
        side.prepend(h('p', { class: 'hint warn' }, 'このブラウザはキャンバスのフィルターに対応していないため、色調整が反映されません。Chrome / Edge / Firefox の最新版をお使いください。'));
      }
    }
    const qWrap = h('div', { class: 'field' });

    function reset() {
      p = { ...DEF }; presetOn = 'original';
      Object.assign(geo, { rot: 0, flipH: false, flipV: false, crop: 'none' });
      buildBase(); buildSide(); renderPresets(thumbUrl); syncSliders(); schedule();
    }

    async function save() {
      try {
        const blob = await canvasToBlob(canvas, fmt.id, fmt.id === 'image/png' ? undefined : quality / 100);
        const stem = srcName.replace(/\.[^.]+$/, '') || 'image';
        downloadBlob(blob, `${stem}-edited.${fmt.ext}`);
        history.add({ tool: 'editor', meta: `${canvas.width}×${canvas.height} · ${fmt.label} · ${formatBytes(blob.size)}`, thumb: makeThumb(canvas, canvas.width, canvas.height) });
        toast('保存しました');
      } catch (e) { toast(e.message, 'err'); }
    }

    async function sendTo(tool) {
      try {
        const blob = await canvasToBlob(canvas, 'image/png');
        pending.set({ file: new File([blob], 'edited.png', { type: 'image/png' }) });
        location.hash = '#/' + tool;
      } catch (e) { toast(e.message, 'err'); }
    }

    let thumbUrl = '';
    async function openFile(file) {
      if (!isImageFile(file)) return;
      try {
        src = await loadImageFile(file);
      } catch (e) { toast(e.message, 'err'); return; }
      srcName = file.name || 'image';
      p = { ...DEF }; presetOn = 'original';
      Object.assign(geo, { rot: 0, flipH: false, flipV: false, crop: 'none' });
      thumbUrl = makeThumb(src, src.naturalWidth, src.naturalHeight, 96);
      if (incoming.settings?.preset) {
        const pr = PRESETS.find((x) => x.id === incoming.settings.preset);
        if (pr) { p = { ...DEF, ...pr.v }; presetOn = pr.id; }
        incoming.settings = null;
      }
      buildBase();
      buildSide();
      renderPresets(thumbUrl);
      stage.replaceChildren(
        h('div', { class: 'stage-bar' }, info, h('span', { class: 'spacer' }),
          h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { src = null; base = null; showDrop(); } }, '別の画像を開く')),
        h('div', { class: 'canvas-wrap' }, canvas));
      render();
    }

    function showDrop() {
      side.innerHTML = '';
      side.append(h('p', { class: 'muted' }, '画像を開くと、フィルターや調整のメニューがここに表示されます。'));
      stage.replaceChildren(dropzone({ onFile: openFile, title: '編集する画像をドラッグ＆ドロップ' }));
      if (incoming.settings?.preset) {
        const pr = PRESETS.find((x) => x.id === incoming.settings.preset);
        if (pr) stage.prepend(h('p', { class: 'tpl-note' }, `プリセット「${pr.label}」を適用します。画像を選んでください。`));
      }
    }

    root.append(h('section', { class: 'tool' },
      h('div', { class: 'tool-head' }, h('h1', { class: 'page-title' }, '画像エディター'), h('span', { class: 'local-tag' }, '端末内で処理')),
      h('div', { class: 'tool-layout rev' }, stage, side)));

    showDrop();
    if (incoming.file) openFile(incoming.file);

    return () => { if (raf) cancelAnimationFrame(raf); };
  },
};
