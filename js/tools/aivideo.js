// AI動画生成（Wan・fal.ai）。画像 + 動きの説明 → 動画。サーバー(/api)経由の有料機能
import {
  h, icon, toast, chipGroup, slider, dropzone, isImageFile, loadImageFile,
  downloadBlob, urlToBlob, makeThumb,
} from '../ui.js';
import { history, pending } from '../store.js';
import { probe, info, paidAvailable, canUsePaid, ensurePaid, runJob, ApiError, openSettings } from '../api.js';
import { FAL_MODELS, VIDEO_MODEL_KEYS, MAX_PROMPT, planRequest, usd } from '../catalog.js';

const CONFIRM_OVER_USD = 0.25;
const MAX_SIDE = 1280;

/** 送信前にブラウザ内で縮小してJPEGのデータURIにする（転送量と費用の無駄を避ける） */
function prepareImage(img) {
  const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * k));
  c.height = Math.max(1, Math.round(img.naturalHeight * k));
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.88);
}

const STATUS_TEXT = { IN_QUEUE: '順番待ち', IN_PROGRESS: '生成中' };

export default {
  title: 'AI動画生成（Wan）',
  mount(root) {
    const incoming = pending.take() || {};
    const st = { model: 'wan-3.0-prime', resolution: '720p', duration: 5, aspect: 'adaptive', audio: true };
    let img = null;
    let dataUri = '';
    let srcName = 'video';
    let controller = null;
    let running = false;
    const model = () => FAL_MODELS[st.model];

    const stage = h('div', { class: 'stage' });
    const side = h('div', { class: 'panel scroll' });
    const notice = h('div', { class: 'notice', hidden: true });
    const resultBox = h('div', { class: 'video-result', hidden: true });

    const ta = h('textarea', {
      rows: '4', maxlength: String(MAX_PROMPT), 'aria-label': '動きの説明',
      placeholder: '動きを説明してください（空欄でもOK）\n例：人物がゆっくりこちらを向いて微笑む。髪が風でなびき、カメラはゆっくり寄る',
    });
    ta.value = incoming.settings?.prompt || incoming.prompt || '';

    const descEl = h('p', { class: 'hint' }, model().desc);
    const modelG = chipGroup(VIDEO_MODEL_KEYS.map((k) => ({ id: k, label: FAL_MODELS[k].label })), st.model, (v) => {
      st.model = v; fixParams(); rebuildOptions(); descEl.textContent = model().desc; refresh();
    });
    const optBox = h('div', {});
    const estimateEl = h('p', { class: 'est' });
    const statusEl = h('p', { class: 'muted small', hidden: true });
    const genBtn = h('button', { type: 'button', class: 'btn primary lg block', html: icon('film', 20) + '<span class="gen-label">動画を生成する</span>' });
    const stopBtn = h('button', { type: 'button', class: 'btn block', hidden: true, html: icon('stop', 18) + '<span>待つのをやめる</span>' });

    // 選択中のモデルで使えない値を直す
    function fixParams() {
      const m = model();
      if (!m.resolutions.includes(st.resolution)) st.resolution = m.defaultResolution;
      if (!m.aspects) st.aspect = 'adaptive';
    }

    function rebuildOptions() {
      const m = model();
      optBox.replaceChildren(
        h('div', { class: 'field' }, h('span', { class: 'field-label' }, '解像度'),
          chipGroup(m.resolutions.map((r) => ({ id: r, label: r })), st.resolution, (v) => { st.resolution = v; refresh(); }).el),
        slider({ label: '長さ', min: m.durations[0], max: m.durations[1], value: st.duration, unit: '秒', def: 5, onInput: (v) => { st.duration = v; refresh(); } }).el,
        ...(m.aspects ? [h('div', { class: 'field' }, h('span', { class: 'field-label' }, '縦横比'),
          chipGroup(m.aspects.map((a) => ({ id: a, label: a === 'adaptive' ? '元画像に合わせる' : a })), st.aspect, (v) => { st.aspect = v; }).el)] : []),
        ...(m.audio ? [h('label', { class: 'check' },
          h('input', { type: 'checkbox', checked: st.audio, onchange: (e) => { st.audio = e.target.checked; } }),
          h('span', {}, h('b', {}, '音声も生成する'), h('small', { class: 'muted' }, '効果音やBGMが付くことがあります')))] : []));
    }

    const cost = () => planRequest({ model: st.model, resolution: st.resolution, duration: st.duration, prompt: '' }, { estimate: true }).cost;

    function refresh() {
      estimateEl.innerHTML = `<b>目安 ${usd(cost())}</b>（${st.resolution} · ${st.duration}秒 · 1秒 ${usd(model().perSecond[st.resolution])}）`
        + (info.spent != null ? `<br><span class="muted small">本日の利用 ${usd(info.spent)} / 上限 ${usd(info.budget)}</span>` : '');
      genBtn.disabled = running || !img;
      genBtn.querySelector('.gen-label').textContent = running ? '生成中…' : `動画を生成する（約 ${usd(cost())}）`;
      stopBtn.hidden = !running;
      // サーバー側の状況
      if (info.state === 'unknown') { notice.hidden = true; return; }
      let msg = '';
      let withButton = false;
      if (!paidAvailable()) msg = info.state === 'none'
        ? 'この環境にはAPIサーバーがないため、AI動画は使えません。Vercel版（APIキーを設定したサイト）で使えます。'
        : 'サーバーの設定（FAL_KEY / ACCESS_CODE / 使用量の保存先）が未完了です。';
      else if (!canUsePaid()) { msg = 'AI動画の利用にはアクセスコードが必要です。'; withButton = true; }
      notice.hidden = !msg;
      notice.replaceChildren(msg, ...(withButton ? [' ', h('button', { type: 'button', class: 'btn sm', onclick: openSettings }, '設定を開く')] : []));
    }

    async function generate() {
      if (running || !img) return;
      if (!(await ensurePaid())) { toast('AI動画を使うには、設定でアクセスコードを入力してください', 'err'); refresh(); return; }
      const params = { model: st.model, prompt: ta.value.trim(), image: dataUri, resolution: st.resolution, duration: st.duration, aspect: st.aspect, audio: st.audio };
      let plan;
      try { plan = planRequest(params); } catch (e) { toast(e.message, 'err'); return; }
      if (plan.cost >= CONFIRM_OVER_USD && !window.confirm(`${model().label} で約 ${usd(plan.cost)} かかります。実行しますか？\n（生成には数十秒〜数分かかります）`)) return;

      running = true;
      let ok = false;
      controller = new AbortController();
      resultBox.hidden = true;
      statusEl.hidden = false;
      statusEl.textContent = '送信中…';
      refresh();
      try {
        const out = await runJob(params, {
          signal: controller.signal,
          onTick: (s, ms) => {
            const label = STATUS_TEXT[s.status] || s.status;
            statusEl.textContent = `${label}${s.queuePosition != null && s.status === 'IN_QUEUE' ? `（${s.queuePosition}番目）` : ''} … ${Math.round(ms / 1000)}秒`;
          },
        });
        showResult(out);
        ok = true;
        toast(`完了: 約${usd(out.cost)}（本日 ${usd(info.spent)} / 上限 ${usd(info.budget)}）`);
      } catch (e) {
        if (e.name !== 'AbortError') {
          toast(e.message, 'err');
          statusEl.textContent = e.message;
          if (e instanceof ApiError && (e.code === 'bad_code' || e.code === 'locked')) await ensurePaid();
        } else { statusEl.textContent = '待つのをやめました（fal.ai側で処理が進んでいれば、料金は発生することがあります）'; }
      } finally {
        running = false;
        if (ok) statusEl.hidden = true;
        refresh();
      }
    }

    function showResult(out) {
      const url = out.video.url;
      const stem = srcName.replace(/\.[^.]+$/, '') || 'video';
      const video = h('video', { src: url, controls: true, loop: true, autoplay: true, muted: true, playsinline: true });
      const fallback = h('p', { class: 'hint warn', hidden: true }, 'ここでは再生できませんでした。下のリンクから開いてください。');
      video.addEventListener('error', () => { fallback.hidden = false; });
      resultBox.hidden = false;
      resultBox.replaceChildren(
        video, fallback,
        h('div', { class: 'row wrap gap' },
          h('button', {
            type: 'button', class: 'btn primary', html: icon('download', 18) + '<span>動画を保存</span>',
            onclick: async () => {
              try { downloadBlob(await urlToBlob(url), `${stem}-${st.model}.mp4`); } catch { window.open(url, '_blank', 'noopener'); }
            },
          }),
          h('a', { class: 'btn', href: url, target: '_blank', rel: 'noopener' }, '新しいタブで開く'),
          h('span', { class: 'muted small' }, `${model().label} · ${st.resolution} · ${st.duration}秒 · 約${usd(out.cost)}`)),
        h('p', { class: 'hint' }, '動画のURLは一定期間で無効になることがあります。必要なものは保存してください。'));
      history.add({
        tool: 'aivideo', prompt: ta.value.trim(), href: url,
        meta: `${model().label} · ${st.resolution} · ${st.duration}秒 · 約${usd(out.cost)}`,
        thumb: makeThumb(img, img.naturalWidth, img.naturalHeight),
      });
      resultBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    async function openFile(file) {
      if (!isImageFile(file)) return;
      try { img = await loadImageFile(file); } catch (e) { toast(e.message, 'err'); return; }
      srcName = file.name || 'video';
      dataUri = prepareImage(img);
      const preview = h('img', { class: 'src-preview', src: dataUri, alt: '元の画像' });
      stage.replaceChildren(
        h('div', { class: 'stage-bar' },
          h('span', { class: 'muted small' }, `元画像 ${img.naturalWidth}×${img.naturalHeight}（送信時は長辺${MAX_SIDE}px以下に縮小）`),
          h('span', { class: 'spacer' }),
          h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { if (!running) { img = null; resultBox.hidden = true; showDrop(); refresh(); } } }, '別の画像を開く')),
        h('div', { class: 'canvas-wrap' }, preview),
        resultBox);
      refresh();
    }

    function showDrop() {
      stage.replaceChildren(dropzone({ onFile: openFile, title: '動画にする画像をドラッグ＆ドロップ' }));
    }

    genBtn.addEventListener('click', generate);
    stopBtn.addEventListener('click', () => {
      if (window.confirm('待つのをやめても、すでに処理が進んでいる分の料金は発生することがあります。やめますか？')) controller?.abort();
    });

    fixParams();
    rebuildOptions();
    side.append(
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'モデル'), modelG.el, descEl),
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, '動きの説明'), ta),
      optBox, estimateEl, genBtn, stopBtn, statusEl,
      h('p', { class: 'hint' }, '有料: fal.ai の従量課金です。料金は目安で、実際の請求は fal.ai の公開料金に従います。生成には数十秒〜数分かかります。'));

    root.append(h('section', { class: 'tool' },
      h('div', { class: 'tool-head' }, h('h1', { class: 'page-title' }, 'AI動画生成（Wan）'), h('span', { class: 'ai-tag' }, 'AI'), h('span', { class: 'paid-tag lg' }, '有料')),
      notice,
      h('div', { class: 'tool-layout rev' }, stage, side)));

    showDrop();
    refresh();
    probe().then(() => { if (root.isConnected) refresh(); });
    const onServer = () => refresh();
    document.addEventListener('aig:server-changed', onServer);
    if (incoming.file) openFile(incoming.file);

    return () => { controller?.abort(); document.removeEventListener('aig:server-changed', onServer); };
  },
};
