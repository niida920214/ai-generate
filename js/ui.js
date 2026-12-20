// 小さなDOMヘルパー・アイコン・共通UI部品

const ICONS = {
  compass: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/><path d="M12 7v5l3 2"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-9 9"/>',
  sparkle: '<path d="M11 3l1.9 5.6L18.5 10.5l-5.6 1.9L11 18l-1.9-5.6L3.5 10.5l5.6-1.9z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
  sliders: '<path d="M4 7h9M19 7h1M4 17h3M13 17h7"/><circle cx="16" cy="7" r="2.2"/><circle cx="10" cy="17" r="2.2"/>',
  wand: '<path d="M5 19L16 8"/><path d="M14 4l1.2 2.6L18 8l-2.8 1.4L14 12l-1.2-2.6L10 8l2.8-1.4z"/><path d="M19 14l.6 1.4L21 16l-1.4.6L19 18l-.6-1.4L17 16l1.4-.6z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  send: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  play: '<path d="M8 5v14l11-7z"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/>',
  rotl: '<path d="M4 12a8 8 0 1 1 2.6 5.9"/><path d="M4 6v6h6"/>',
  rotr: '<path d="M20 12a8 8 0 1 0-2.6 5.9"/><path d="M20 6v6h-6"/>',
  flipH: '<path d="M12 3v18"/><path d="M8 7L3 12l5 5z"/><path d="M16 7l5 5-5 5z"/>',
  flipV: '<path d="M3 12h18"/><path d="M7 8l5-5 5 5z"/><path d="M7 16l5 5 5-5z"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="9" cy="9" r="1"/><circle cx="15" cy="15" r="1"/><circle cx="15" cy="9" r="1"/><circle cx="9" cy="15" r="1"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  expand: '<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  upload: '<path d="M12 16V5M7 9l5-5 5 5M5 20h14"/>',
};

export function icon(name, size = 20) {
  return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

const PROPS = new Set(['value', 'checked', 'disabled', 'hidden', 'selected', 'min', 'max', 'step']);

/** h('div', {class:'x', onclick(){}}, 'text', childEl, [..]) */
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (PROPS.has(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const sleep = (ms, signal) =>
  new Promise((res, rej) => {
    const t = setTimeout(res, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); rej(new DOMException('aborted', 'AbortError')); }, { once: true });
  });

export function toast(msg, kind = '') {
  const box = document.getElementById('toasts');
  const el = h('div', { class: 'toast ' + kind, role: 'status' }, msg);
  box.append(el);
  setTimeout(() => el.classList.add('out'), 3200);
  setTimeout(() => el.remove(), 3700);
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function urlToBlob(url) {
  const r = await fetch(url, { mode: 'cors' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.blob();
}

export function canvasToBlob(canvas, type = 'image/png', quality) {
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('書き出しに失敗しました'))), type, quality));
}

export function loadImage(src) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('画像を読み込めませんでした（対応形式: JPEG / PNG / WebP / GIF）'));
    img.src = src;
  });
}

export async function loadImageFile(file) {
  const url = URL.createObjectURL(file);
  try {
    return await loadImage(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** 画像/キャンバス/ビデオから小さなJPEGサムネイル(dataURL)を作る */
export function makeThumb(source, w, h2, max = 240) {
  const s = Math.min(1, max / Math.max(w, h2));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * s));
  c.height = Math.max(1, Math.round(h2 * s));
  c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.7);
}

export function formatBytes(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB';
  return (n / 1024 / 1024).toFixed(1) + ' MB';
}

export function formatDate(ts) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** ラジオ風のチップ群。items: [{id,label}] */
export function chipGroup(items, current, onChange, cls = '') {
  const wrap = h('div', { class: 'chips ' + cls, role: 'radiogroup' });
  const render = () => {
    wrap.innerHTML = '';
    for (const it of items) {
      const on = it.id === current;
      wrap.append(
        h('button', {
          type: 'button', class: 'chip' + (on ? ' on' : ''), role: 'radio', 'aria-checked': String(on),
          onclick: () => { current = it.id; render(); onChange(it.id); },
        }, it.label),
      );
    }
  };
  render();
  return { el: wrap, set(v) { current = v; render(); }, setItems(next) { items = next; render(); } };
}

/** ラベル付きスライダー。戻り値 {el, set(v)} */
export function slider({ label, min, max, step = 1, value, unit = '', onInput, def }) {
  const out = h('span', { class: 'slider-val' });
  const input = h('input', { type: 'range', min, max, step, value });
  const show = () => { out.textContent = input.value + unit; };
  show();
  input.addEventListener('input', () => { show(); onInput(Number(input.value)); });
  input.addEventListener('dblclick', () => { if (def != null) { input.value = def; show(); onInput(def); } });
  const el = h('label', { class: 'slider' }, h('span', { class: 'slider-head' }, h('span', {}, label), out), input);
  return { el, set(v) { input.value = v; show(); } };
}

/** ドラッグ＆ドロップ / クリックで画像を受け取る領域 */
export function dropzone({ onFile, accept = 'image/*', title = '画像をドラッグ＆ドロップ', sub = 'またはクリックして選択（JPEG / PNG / WebP / GIF）' }) {
  const input = h('input', { type: 'file', accept, hidden: true });
  const box = h('div', { class: 'dropzone', tabindex: '0', role: 'button', 'aria-label': title },
    h('div', { class: 'dz-ic', html: icon('upload', 30) }),
    h('strong', {}, title),
    h('span', { class: 'muted' }, sub),
    input);
  const pick = (f) => { if (f) onFile(f); };
  box.addEventListener('click', (e) => { if (e.target !== input) input.click(); });
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  input.addEventListener('change', () => { pick(input.files[0]); input.value = ''; });
  for (const ev of ['dragenter', 'dragover']) box.addEventListener(ev, (e) => { e.preventDefault(); box.classList.add('over'); });
  for (const ev of ['dragleave', 'drop']) box.addEventListener(ev, () => box.classList.remove('over'));
  box.addEventListener('drop', (e) => { e.preventDefault(); pick(e.dataTransfer.files[0]); });
  return box;
}

/** 画像ファイルかどうか確認し、違えばトーストを出す */
export function isImageFile(file) {
  if (file && file.type.startsWith('image/')) return true;
  toast('画像ファイルを選んでください', 'err');
  return false;
}
