// 画像から動画生成（Canvasでカメラワークを描画し、MediaRecorderでMP4/WebMに書き出す。端末内で処理）
import {
  h, icon, toast, chipGroup, slider, dropzone, isImageFile, loadImageFile,
  downloadBlob, makeThumb, formatBytes, clamp, sleep,
} from '../ui.js';
import { history, pending } from '../store.js';

const MOTIONS = [
  { id: 'zoomIn', label: 'ズームイン' },
  { id: 'zoomOut', label: 'ズームアウト' },
  { id: 'panRight', label: '右へパン' },
  { id: 'panLeft', label: '左へパン' },
  { id: 'panUp', label: '上へパン' },
  { id: 'panDown', label: '下へパン' },
  { id: 'drift', label: 'ゆるやかに斜め' },
  { id: 'sway', label: 'ゆらゆら' },
];

const ASPECTS = [
  { id: 'src', label: '元の比率' },
  { id: '16:9', label: '16:9', w: 1280, h: 720 },
  { id: '9:16', label: '9:16', w: 720, h: 1280 },
  { id: '1:1', label: '1:1', w: 960, h: 960 },
  { id: '4:3', label: '4:3', w: 1024, h: 768 },
];

const ease = (t) => 0.5 - 0.5 * Math.cos(Math.PI * t);
const even = (n) => Math.max(2, Math.round(n / 2) * 2);

function pickMime() {
  if (typeof MediaRecorder === 'undefined') return null;
  const list = [
    'video/mp4;codecs=avc1.42E01E', 'video/mp4',
    'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm',
  ];
  return list.find((m) => MediaRecorder.isTypeSupported(m)) || null;
}

export default {
  title: '画像から動画生成',
  mount(root) {
    const incoming = pending.take() || {};
    const st = { motion: 'zoomIn', duration: 6, aspect: '16:9', zoom: 25, fade: true };
    if (incoming.settings?.motion && MOTIONS.some((m) => m.id === incoming.settings.motion)) st.motion = incoming.settings.motion;
    if (incoming.settings?.duration) st.duration = clamp(Number(incoming.settings.duration), 3, 12);

    const canvas = h('canvas', { class: 'video-canvas' });
    const ctx = canvas.getContext('2d');
    const stage = h('div', { class: 'stage' });
    const side = h('div', { class: 'panel scroll' });
    const resultBox = h('div', { class: 'video-result', hidden: true });
    const progress = h('div', { class: 'progress', hidden: true }, h('div', { class: 'progress-bar' }));
    const bar = progress.firstChild;

    let img = null;
    let srcName = 'image';
    let srcCanvas = null;
    let W = 1280, H = 720, bw = 0, bh = 0;
    let previewId = 0;
    let recId = 0;
    let recording = false;
    let activeRec = null;
    let resultUrl = null;
    const mime = pickMime();
    const canRecord = !!mime && typeof canvas.captureStream === 'function';

    function layout() {
      const a = ASPECTS.find((x) => x.id === st.aspect);
      if (a.id === 'src') {
        const k = 1280 / Math.max(img.naturalWidth, img.naturalHeight);
        W = even(img.naturalWidth * k); H = even(img.naturalHeight * k);
      } else { W = a.w; H = a.h; }
      canvas.width = W; canvas.height = H;
      const base = Math.max(W / img.naturalWidth, H / img.naturalHeight);
      bw = img.naturalWidth * base; bh = img.naturalHeight * base;
      // 描画用に、必要以上に大きくならないよう事前に縮小したソースを作る
      const k = Math.min(1, base * (1 + st.zoom / 100));
      srcCanvas = document.createElement('canvas');
      srcCanvas.width = Math.max(1, Math.round(img.naturalWidth * k));
      srcCanvas.height = Math.max(1, Math.round(img.naturalHeight * k));
      const c = srcCanvas.getContext('2d');
      c.imageSmoothingQuality = 'high';
      c.drawImage(img, 0, 0, srcCanvas.width, srcCanvas.height);
    }

    function draw(t) {
      const z = st.zoom / 100;
      const e = ease(t);
      let s = 1, cx = 0.5, cy = 0.5;
      switch (st.motion) {
        case 'zoomIn': s = 1 + z * e; break;
        case 'zoomOut': s = 1 + z * (1 - e); break;
        case 'panRight': s = 1 + z; cx = e; break;
        case 'panLeft': s = 1 + z; cx = 1 - e; break;
        case 'panDown': s = 1 + z; cy = e; break;
        case 'panUp': s = 1 + z; cy = 1 - e; break;
        case 'drift': s = 1 + z * e; cx = 0.2 + 0.6 * e; cy = 0.3 + 0.4 * e; break;
        case 'sway': s = 1 + z; cx = 0.5 + 0.4 * Math.sin(t * Math.PI * 2); cy = 0.5 + 0.2 * Math.sin(t * Math.PI * 4); break;
        default: break;
      }
      const sw = bw * s, sh = bh * s;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      ctx.drawImage(srcCanvas, -(sw - W) * cx, -(sh - H) * cy, sw, sh);
      if (st.fade) {
        const edge = Math.min(0.12, 0.5 / st.duration);
        const a = Math.max(0, 1 - Math.min(t, 1 - t) / edge);
        if (a > 0) { ctx.fillStyle = `rgba(0,0,0,${a.toFixed(3)})`; ctx.fillRect(0, 0, W, H); }
      }
    }

    function startPreview() {
      stopPreview();
      let t0 = performance.now();
      let lastDur = st.duration;
      const tick = (now) => {
        if (lastDur !== st.duration) { t0 = now; lastDur = st.duration; }
        draw(((now - t0) / (st.duration * 1000)) % 1);
        previewId = requestAnimationFrame(tick);
      };
      previewId = requestAnimationFrame(tick);
    }
    function stopPreview() { if (previewId) cancelAnimationFrame(previewId); previewId = 0; }

    function clearResult() {
      if (resultUrl) URL.revokeObjectURL(resultUrl);
      resultUrl = null;
      resultBox.hidden = true;
      resultBox.replaceChildren();
    }

    async function exportVideo() {
      if (recording || !img) return;
      if (!canRecord) { toast('このブラウザは動画の書き出しに対応していません', 'err'); return; }
      recording = true;
      clearResult();
      stopPreview();
      exportBtn.disabled = true;
      exportBtn.querySelector('span:last-child').textContent = '書き出し中…（このタブを開いたままに）';
      progress.hidden = false;
      bar.style.width = '0%';
      try {
        const stream = canvas.captureStream(30);
        const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 });
        activeRec = rec;
        const chunks = [];
        rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
        const stopped = new Promise((res) => { rec.onstop = res; });
        draw(0);
        rec.start(250);
        const dur = st.duration * 1000;
        const t0 = performance.now();
        await new Promise((res) => {
          const tick = (now) => {
            const t = clamp((now - t0) / dur, 0, 1);
            draw(t);
            bar.style.width = (t * 100).toFixed(0) + '%';
            if (t < 1) recId = requestAnimationFrame(tick); else res();
          };
          recId = requestAnimationFrame(tick);
        });
        await sleep(200);
        rec.stop();
        await stopped;
        stream.getTracks().forEach((tr) => tr.stop());
        const type = mime.split(';')[0];
        const blob = new Blob(chunks, { type });
        const ext = type === 'video/mp4' ? 'mp4' : 'webm';
        resultUrl = URL.createObjectURL(blob);
        const stem = srcName.replace(/\.[^.]+$/, '') || 'video';
        resultBox.hidden = false;
        resultBox.replaceChildren(
          h('video', { src: resultUrl, controls: true, loop: true, autoplay: true, muted: true, playsinline: true }),
          h('div', { class: 'row wrap gap' },
            h('button', { type: 'button', class: 'btn primary', html: icon('download', 18) + `<span>動画を保存（.${ext}）</span>`, onclick: () => downloadBlob(blob, `${stem}-${st.motion}.${ext}`) }),
            h('span', { class: 'muted small' }, `${W}×${H} · ${st.duration}秒 · ${formatBytes(blob.size)}`)));
        history.add({ tool: 'image2video', meta: `${MOTIONS.find((m) => m.id === st.motion).label} · ${st.duration}秒 · ${W}×${H} · ${ext.toUpperCase()}`, thumb: makeThumb(srcCanvas, srcCanvas.width, srcCanvas.height) });
        resultBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } catch (e) {
        console.error(e);
        toast('動画の書き出しに失敗しました: ' + e.message, 'err');
      } finally {
        recording = false;
        progress.hidden = true;
        exportBtn.disabled = false;
        exportBtn.querySelector('span:last-child').textContent = '動画を書き出す';
        if (img) startPreview();
      }
    }

    const exportBtn = h('button', { type: 'button', class: 'btn primary lg block', html: icon('film', 20) + '<span>動画を書き出す</span>', onclick: exportVideo });

    function buildSide() {
      side.replaceChildren(
        h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'カメラワーク'),
          chipGroup(MOTIONS, st.motion, (v) => { st.motion = v; }).el),
        slider({ label: '長さ', min: 3, max: 12, value: st.duration, unit: '秒', def: 6, onInput: (v) => { st.duration = v; } }).el,
        slider({ label: '動きの大きさ', min: 10, max: 60, value: st.zoom, unit: '%', def: 25, onInput: (v) => { st.zoom = v; if (img) layout(); } }).el,
        h('div', { class: 'field' }, h('span', { class: 'field-label' }, '画面の比率'),
          chipGroup(ASPECTS, st.aspect, (v) => { st.aspect = v; if (img) layout(); }).el),
        h('label', { class: 'check' },
          h('input', { type: 'checkbox', checked: st.fade, onchange: (e) => { st.fade = e.target.checked; } }),
          h('span', {}, h('b', {}, 'フェードイン／アウト'), h('small', { class: 'muted' }, '最初と最後を黒からなじませる'))),
        exportBtn,
        progress,
        ...(canRecord ? [] : [h('p', { class: 'hint warn' }, 'このブラウザはキャンバスの動画書き出しに対応していません。Chrome / Edge / Firefox / Safari の最新版をお使いください。')]),
        h('p', { class: 'hint' }, '書き出しは実時間で行われます（長さと同じ秒数）。完了までタブを切り替えないでください。映像のみで音声は付きません。'));
    }

    async function openFile(file) {
      if (!isImageFile(file)) return;
      try { img = await loadImageFile(file); } catch (e) { toast(e.message, 'err'); return; }
      srcName = file.name || 'image';
      clearResult();
      layout();
      buildSide();
      stage.replaceChildren(
        h('div', { class: 'stage-bar' }, h('span', { class: 'muted small' }, 'プレビュー（ループ再生）'), h('span', { class: 'spacer' }),
          h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { stopPreview(); clearResult(); img = null; showDrop(); } }, '別の画像を開く')),
        h('div', { class: 'canvas-wrap' }, canvas),
        resultBox);
      startPreview();
    }

    function showDrop() {
      side.replaceChildren(h('p', { class: 'muted' }, '画像を開くと、カメラワークの設定がここに表示されます。'));
      stage.replaceChildren(dropzone({ onFile: openFile, title: '動画にする画像をドラッグ＆ドロップ' }));
      if (incoming.settings?.motion) {
        const m = MOTIONS.find((x) => x.id === st.motion);
        stage.prepend(h('p', { class: 'tpl-note' }, `「${m.label}」・${st.duration}秒で作ります。画像を選んでください。`));
      }
    }

    root.append(h('section', { class: 'tool' },
      h('div', { class: 'tool-head' }, h('h1', { class: 'page-title' }, '画像から動画生成'), h('span', { class: 'local-tag' }, '端末内で処理')),
      h('div', { class: 'tool-layout rev' }, stage, side)));

    showDrop();
    if (incoming.file) openFile(incoming.file);

    return () => {
      stopPreview();
      if (recId) cancelAnimationFrame(recId);
      if (activeRec && activeRec.state !== 'inactive') { try { activeRec.stop(); } catch { /* noop */ } }
      if (resultUrl) URL.revokeObjectURL(resultUrl);
    };
  },
};
