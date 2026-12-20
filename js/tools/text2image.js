// テキストから画像生成（外部の生成サービスを呼び出す。初期設定: Pollinations・キー不要）
import { h, icon, toast, chipGroup, downloadBlob, urlToBlob, sleep } from '../ui.js';
import { STYLES, RATIOS, MODELS, SAMPLE_PROMPTS, TEMPLATES } from '../data.js';
import { settings, history, pending } from '../store.js';
import { templateCard } from '../tpl.js';

const MAX_PROMPT = 800;

function buildUrl({ prompt, width, height, seed, model }) {
  const vals = { prompt: encodeURIComponent(prompt), width, height, seed, model };
  return settings.get().endpoint.replace(/\{(\w+)\}/g, (m, k) => (k in vals ? vals[k] : m));
}

function preload(url, signal, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    let timer;
    const cleanup = () => {
      clearTimeout(timer);
      img.onload = img.onerror = null;
      signal?.removeEventListener('abort', onAbort);
    };
    const fail = (err) => { cleanup(); img.src = ''; reject(err); };
    const onAbort = () => fail(new DOMException('aborted', 'AbortError'));
    timer = setTimeout(() => fail(new Error('timeout')), timeoutMs);
    img.onload = () => { cleanup(); resolve(img); };
    img.onerror = () => fail(new Error('load'));
    if (signal?.aborted) { onAbort(); return; }
    signal?.addEventListener('abort', onAbort, { once: true });
    img.src = url;
  });
}

const extOf = (type) => ({ 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }[type] || 'jpg');

function makeCard(w, hh) {
  const el = h('div', { class: 'rcard', style: { aspectRatio: `${w} / ${hh}` } });
  let timer = null;
  const stop = () => { clearInterval(timer); timer = null; };
  return {
    el,
    waiting() {
      el.className = 'rcard waiting';
      el.replaceChildren(h('span', { class: 'muted' }, '順番待ち…'));
    },
    loading() {
      stop();
      let s = 0;
      el.className = 'rcard loading';
      const label = h('span', {}, '生成中… 0秒');
      el.replaceChildren(h('div', { class: 'spinner' }), label);
      timer = setInterval(() => { if (!el.isConnected) { stop(); return; } s += 1; label.textContent = `生成中… ${s}秒`; }, 1000);
    },
    done(url, alt, actions) {
      stop();
      el.className = 'rcard done';
      const btn = (ic, label, fn) => h('button', { type: 'button', class: 'icon-btn glass', title: label, 'aria-label': label, html: icon(ic, 18), onclick: fn });
      el.replaceChildren(
        h('a', { href: url, target: '_blank', rel: 'noopener', title: '原寸で開く' }, h('img', { src: url, alt })),
        h('div', { class: 'rcard-actions' },
          btn('download', 'ダウンロード', actions.download),
          btn('film', '動画にする', actions.video),
          btn('sliders', '画像エディターで編集', actions.edit),
          btn('refresh', '同じ条件で別の絵を生成', actions.redo)));
    },
    fail(retry) {
      stop();
      el.className = 'rcard failed';
      el.replaceChildren(
        h('p', {}, '生成できませんでした。'),
        h('p', { class: 'muted small' }, '無料の生成サービスが混み合っている可能性があります。少し待ってからお試しください。'),
        h('button', { type: 'button', class: 'btn sm', onclick: retry }, '再試行'));
    },
    cancel() {
      stop();
      el.className = 'rcard failed';
      el.replaceChildren(h('span', { class: 'muted' }, '停止しました'));
    },
  };
}

export default {
  title: 'テキストから画像生成',
  mount(root) {
    const st = { style: 'none', ratio: '1:1', model: 'flux', count: 1 };
    const incoming = pending.take() || {};
    if (incoming.style && STYLES.some((s) => s.id === incoming.style)) st.style = incoming.style;
    if (incoming.ratio && RATIOS.some((r) => r.id === incoming.ratio)) st.ratio = incoming.ratio;

    let controller = null;
    let running = false;

    const ta = h('textarea', {
      rows: '5', maxlength: String(MAX_PROMPT), 'aria-label': 'プロンプト',
      placeholder: '見たいものを説明してください（日本語でOK）\n例：夕焼けの海辺を歩く柴犬、後ろ姿',
    });
    ta.value = incoming.prompt || '';
    const counter = h('span', { class: 'muted small' });
    const updateCounter = () => { counter.textContent = `${ta.value.length}/${MAX_PROMPT}`; };
    ta.addEventListener('input', updateCounter);
    updateCounter();

    const styleG = chipGroup(STYLES, st.style, (v) => { st.style = v; });
    const ratioG = chipGroup(RATIOS, st.ratio, (v) => { st.ratio = v; });
    const modelG = chipGroup(MODELS, st.model, (v) => { st.model = v; });
    const countG = chipGroup([1, 2, 3, 4].map((n) => ({ id: n, label: n + '枚' })), st.count, (v) => { st.count = v; });
    const seedInput = h('input', { type: 'number', min: '0', max: '999999999', placeholder: '空欄でランダム', 'aria-label': 'シード' });

    const genBtn = h('button', { type: 'submit', class: 'btn primary lg' }, h('span', { html: icon('sparkle', 20) }), h('span', { class: 'gen-label' }, '生成する'));
    const stopBtn = h('button', { type: 'button', class: 'btn lg', hidden: true, html: icon('stop', 18) + '<span>停止</span>' });
    const sampleBtn = h('button', { type: 'button', class: 'btn ghost sm', html: icon('dice', 16) + '<span>例を入れる</span>' });
    sampleBtn.addEventListener('click', () => {
      ta.value = SAMPLE_PROMPTS[Math.floor(Math.random() * SAMPLE_PROMPTS.length)];
      updateCounter();
      ta.focus();
    });

    const field = (label, ...body) => h('div', { class: 'field' }, h('span', { class: 'field-label' }, label), ...body);
    const form = h('form', { class: 'panel', autocomplete: 'off' },
      incoming.fromTemplate ? h('p', { class: 'tpl-note' }, `テンプレート「${incoming.fromTemplate}」を読み込みました`) : null,
      field('プロンプト', ta, h('div', { class: 'row' }, sampleBtn, h('span', { class: 'spacer' }), counter)),
      field('スタイル', styleG.el),
      field('縦横比', ratioG.el),
      field('モデル', modelG.el),
      field('枚数', countG.el),
      field('シード', seedInput),
      h('div', { class: 'row gap' }, genBtn, stopBtn),
      h('p', { class: 'hint' }, 'プロンプトは外部の生成サービスに送信されます。無料のため、混雑時は時間がかかったり失敗することがあります。画像に生成サービスの透かしが入る場合があります。'));

    const results = h('div', { class: 'results' }, h('div', { class: 'empty' }, 'ここに生成した画像が表示されます。左のフォームにプロンプトを入力して「生成する」を押してください。'));

    const tplPane = h('div', { class: 'tpl-grid compact', hidden: true },
      TEMPLATES.filter((t) => t.tool === 'text2image').map((t) => templateCard(t, applyTemplate)));

    const tabs = [
      { id: 'results', label: '結果' },
      { id: 'templates', label: 'テンプレート' },
    ];
    const tabG = chipGroup(tabs, 'results', showTab, 'tabs');
    function showTab(id) {
      results.hidden = id !== 'results';
      tplPane.hidden = id !== 'templates';
    }
    function applyTemplate(t) {
      ta.value = t.prompt;
      updateCounter();
      st.style = t.style; styleG.set(t.style);
      st.ratio = t.ratio; ratioG.set(t.ratio);
      tabG.set('results'); showTab('results');
      toast(`「${t.title}」を読み込みました`);
      ta.scrollIntoView({ block: 'nearest' });
      ta.focus({ preventScroll: true });
    }

    function setBusy(b) {
      running = b;
      genBtn.disabled = b;
      genBtn.querySelector('.gen-label').textContent = b ? '生成中…' : '生成する';
      stopBtn.hidden = !b;
    }

    async function sendToTool(url, tool) {
      try {
        const blob = await urlToBlob(url);
        pending.set({ file: new File([blob], `generated.${extOf(blob.type)}`, { type: blob.type }) });
        location.hash = '#/' + tool;
      } catch {
        toast('この画像は他のツールに渡せませんでした（取得が許可されていません）', 'err');
      }
    }

    async function download(url, seed) {
      try {
        const blob = await urlToBlob(url);
        downloadBlob(blob, `ai-generate-${seed}.${extOf(blob.type)}`);
      } catch {
        window.open(url, '_blank', 'noopener');
        toast('直接保存できなかったため、新しいタブで開きました', 'err');
      }
    }

    async function runCard(card, p, signal) {
      card.loading();
      const url = buildUrl(p);
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          await preload(url, signal);
          card.done(url, p.raw, {
            download: () => download(url, p.seed),
            video: () => sendToTool(url, 'image2video'),
            edit: () => sendToTool(url, 'editor'),
            redo: () => {
              const again = { ...p, seed: Math.floor(Math.random() * 1e9) };
              const c = makeCard(p.width, p.height);
              card.el.after(c.el);
              runCard(c, again, new AbortController().signal);
            },
          });
          history.add({
            tool: 'text2image', prompt: p.raw, url,
            meta: `${p.width}×${p.height} · seed ${p.seed}`,
            opts: { style: p.styleId, ratio: p.ratioId, fromHistory: true },
          });
          return;
        } catch (e) {
          if (e.name === 'AbortError') { card.cancel(); return; }
          if (attempt === 0) {
            try { await sleep(2500, signal); } catch { card.cancel(); return; }
          }
        }
      }
      card.fail(() => runCard(card, p, new AbortController().signal));
    }

    async function generate() {
      if (running) return;
      const raw = ta.value.trim();
      if (!raw) { toast('プロンプトを入力してください', 'err'); ta.focus(); return; }
      const style = STYLES.find((s) => s.id === st.style);
      const ratio = RATIOS.find((r) => r.id === st.ratio);
      const modelLabel = MODELS.find((m) => m.id === st.model).label.replace(/（.*）/, '');
      const full = style.suffix ? `${raw}, ${style.suffix}` : raw;
      const baseSeed = seedInput.value !== '' ? Math.abs(Math.floor(Number(seedInput.value))) : null;

      results.querySelector('.empty')?.remove();
      tabG.set('results'); showTab('results');
      const grid = h('div', { class: 'result-grid c' + st.count });
      const batch = h('section', { class: 'batch' },
        h('div', { class: 'batch-head' },
          h('p', { class: 'batch-prompt clamp2' }, raw),
          h('p', { class: 'muted small' }, `${style.label} · ${ratio.label} · ${modelLabel} · ${st.count}枚`)),
        grid);
      results.prepend(batch);
      // 1カラム表示（スマホ等）では、結果が見える位置までスクロールする
      if (window.matchMedia('(max-width: 1060px)').matches) batch.scrollIntoView({ behavior: 'smooth', block: 'start' });

      const cards = Array.from({ length: st.count }, () => {
        const c = makeCard(ratio.w, ratio.h);
        c.waiting();
        grid.append(c.el);
        return c;
      });

      controller = new AbortController();
      const { signal } = controller;
      setBusy(true);
      for (let i = 0; i < cards.length; i++) {
        if (signal.aborted) { cards[i].cancel(); continue; }
        const seed = baseSeed != null ? baseSeed + i : Math.floor(Math.random() * 1e9);
        await runCard(cards[i], {
          raw, prompt: full, width: ratio.w, height: ratio.h, seed, model: st.model,
          styleId: st.style, ratioId: st.ratio,
        }, signal);
      }
      setBusy(false);
    }

    form.addEventListener('submit', (e) => { e.preventDefault(); generate(); });
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) { e.preventDefault(); generate(); }
    });
    stopBtn.addEventListener('click', () => controller?.abort());

    root.append(h('section', { class: 'tool' },
      h('div', { class: 'tool-head' }, h('h1', { class: 'page-title' }, 'テキストから画像生成'), h('span', { class: 'ai-tag' }, 'AI')),
      h('div', { class: 'tool-layout' },
        form,
        h('div', { class: 'stage-col' }, tabG.el, results, tplPane))));

    if (incoming.autorun && ta.value.trim()) generate();
    else ta.focus({ preventScroll: true });

    return () => { controller?.abort(); };
  },
};
