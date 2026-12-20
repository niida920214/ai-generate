// テキストから画像生成
//  - 無料: 外部の生成サービス（初期設定: Pollinations・キー不要）
//  - 有料: Seedream（fal.ai）。サーバー(/api)経由。キーはサーバーにだけある
import { h, icon, toast, chipGroup, downloadBlob, urlToBlob, sleep } from '../ui.js';
import { STYLES, RATIOS, MODELS, SAMPLE_PROMPTS, TEMPLATES } from '../data.js';
import { settings, history, pending } from '../store.js';
import { templateCard } from '../tpl.js';
import { probe, info, paidAvailable, ensurePaid, runJob, ApiError } from '../api.js';
import { FAL_MODELS, IMAGE_MODEL_KEYS, IMAGE_RES, planRequest, imageUnitPrice, imageSize, usd } from '../catalog.js';

const MAX_PROMPT = 800;
const CONFIRM_OVER_USD = 0.25;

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
      el.style.aspectRatio = '';
      const btn = (ic, label, fn) => h('button', { type: 'button', class: 'icon-btn glass', title: label, 'aria-label': label, html: icon(ic, 18), onclick: fn });
      el.replaceChildren(
        h('a', { href: url, target: '_blank', rel: 'noopener', title: '原寸で開く' }, h('img', { src: url, alt })),
        h('div', { class: 'rcard-actions' },
          btn('download', 'ダウンロード', actions.download),
          btn('film', '動画にする', actions.video),
          btn('sliders', '画像エディターで編集', actions.edit),
          btn('refresh', '同じ条件でもう一度', actions.redo)));
    },
    fail(retry, message) {
      stop();
      el.className = 'rcard failed';
      el.replaceChildren(
        h('p', {}, message || '生成できませんでした。'),
        retry ? h('p', { class: 'muted small' }, '無料の生成サービスが混み合っている可能性があります。少し待ってからお試しください。') : null,
        retry ? h('button', { type: 'button', class: 'btn sm', onclick: retry }, '再試行') : null);
    },
    cancel() {
      stop();
      el.className = 'rcard failed';
      el.replaceChildren(h('span', { class: 'muted' }, '停止しました'));
    },
  };
}

const FREE_MODELS = MODELS.map((m) => ({ ...m, label: m.label.replace('（', '・無料（') }));

export default {
  title: 'テキストから画像生成',
  mount(root) {
    const st = { style: 'none', ratio: '1:1', model: 'flux', count: 1, res: '1K' };
    const incoming = pending.take() || {};
    if (incoming.style && STYLES.some((s) => s.id === incoming.style)) st.style = incoming.style;
    if (incoming.ratio && RATIOS.some((r) => r.id === incoming.ratio)) st.ratio = incoming.ratio;
    if (incoming.model && (MODELS.some((m) => m.id === incoming.model) || FAL_MODELS[incoming.model])) st.model = incoming.model;

    let controller = null;
    let running = false;
    const isPaid = () => Boolean(FAL_MODELS[st.model]);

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
    const ratioG = chipGroup(RATIOS, st.ratio, (v) => { st.ratio = v; refreshPaidUi(); });
    const modelG = chipGroup(modelItems(), st.model, (v) => { st.model = v; refreshPaidUi(); });
    const resG = chipGroup(IMAGE_RES.map((r) => ({ id: r, label: r })), st.res, (v) => { st.res = v; refreshPaidUi(); });
    const countG = chipGroup([1, 2, 3, 4].map((n) => ({ id: n, label: n + '枚' })), st.count, (v) => { st.count = v; refreshPaidUi(); });
    const seedInput = h('input', { type: 'number', min: '0', max: '999999999', placeholder: '空欄でランダム', 'aria-label': 'シード' });

    function modelItems() {
      const paid = paidAvailable() ? IMAGE_MODEL_KEYS.map((k) => ({ id: k, label: `${FAL_MODELS[k].label}・有料` })) : [];
      return [...FREE_MODELS, ...paid];
    }

    const genBtn = h('button', { type: 'submit', class: 'btn primary lg' }, h('span', { html: icon('sparkle', 20) }), h('span', { class: 'gen-label' }, '生成する'));
    const stopBtn = h('button', { type: 'button', class: 'btn lg', hidden: true, html: icon('stop', 18) + '<span>停止</span>' });
    const sampleBtn = h('button', { type: 'button', class: 'btn ghost sm', html: icon('dice', 16) + '<span>例を入れる</span>' });
    sampleBtn.addEventListener('click', () => {
      ta.value = SAMPLE_PROMPTS[Math.floor(Math.random() * SAMPLE_PROMPTS.length)];
      updateCounter();
      ta.focus();
    });

    const estimateEl = h('p', { class: 'est', hidden: true });
    const modelNote = h('p', { class: 'hint' });
    const resField = h('div', { class: 'field', hidden: true }, h('span', { class: 'field-label' }, '解像度（有料モデル）'), resG.el);
    const seedField = h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'シード'), seedInput);

    const field = (label, ...body) => h('div', { class: 'field' }, h('span', { class: 'field-label' }, label), ...body);
    const form = h('form', { class: 'panel', autocomplete: 'off' },
      incoming.fromTemplate ? h('p', { class: 'tpl-note' }, `テンプレート「${incoming.fromTemplate}」を読み込みました`) : null,
      field('プロンプト', ta, h('div', { class: 'row' }, sampleBtn, h('span', { class: 'spacer' }), counter)),
      field('モデル', modelG.el, modelNote),
      field('スタイル', styleG.el),
      field('縦横比', ratioG.el),
      resField,
      field('枚数', countG.el),
      seedField,
      estimateEl,
      h('div', { class: 'row gap' }, genBtn, stopBtn),
      h('p', { class: 'hint', id: 't2i-hint' }));
    const hint = form.querySelector('#t2i-hint');

    // 有料モデルの有無・選択に応じて表示を切り替える
    function refreshPaidUi() {
      const paid = isPaid();
      resField.hidden = !paid;
      seedField.hidden = paid;
      estimateEl.hidden = !paid;
      if (paid) {
        const m = FAL_MODELS[st.model];
        const unit = imageUnitPrice(st.model, st.ratio, st.res);
        const { width, height } = imageSize(st.ratio, st.res);
        const total = planRequest({ model: st.model, ratio: st.ratio, res: st.res, count: st.count }, { estimate: true }).cost;
        estimateEl.innerHTML = `<b>目安 ${usd(total)}</b>（${width}×${height} · 1枚 ${usd(unit)} × ${st.count}）`;
        genBtn.querySelector('.gen-label').textContent = running ? '生成中…' : `生成する（約 ${usd(total)}）`;
        modelNote.textContent = `${m.desc}${info.spent != null ? ` 本日の利用 ${usd(info.spent)} / 上限 ${usd(info.budget)}` : ''}`;
        hint.textContent = '有料: fal.ai の従量課金です。料金は目安で、実際の請求は fal.ai の公開料金に従います。';
      } else {
        genBtn.querySelector('.gen-label').textContent = running ? '生成中…' : '生成する';
        modelNote.textContent = '無料の生成サービスを使います。';
        hint.textContent = 'プロンプトは外部の生成サービスに送信されます。無料のため、混雑時は時間がかかったり失敗することがあります。画像に生成サービスの透かしが入る場合があります。';
      }
    }

    // サーバーの有無が分かったら、有料モデルの選択肢を出す
    const syncServer = () => {
      if (!root.isConnected) return;
      if (isPaid() && !paidAvailable()) { st.model = 'flux'; modelG.set('flux'); }
      modelG.setItems(modelItems());
      refreshPaidUi();
    };
    probe().then(syncServer);
    document.addEventListener('aig:server-changed', syncServer);

    const results = h('div', { class: 'results' }, h('div', { class: 'empty' }, 'ここに生成した画像が表示されます。左のフォームにプロンプトを入力して「生成する」を押してください。'));

    const tplPane = h('div', { class: 'tpl-grid compact', hidden: true },
      TEMPLATES.filter((t) => t.tool === 'text2image').map((t) => templateCard(t, applyTemplate)));

    const tabG = chipGroup([{ id: 'results', label: '結果' }, { id: 'templates', label: 'テンプレート' }], 'results', showTab, 'tabs');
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
      refreshPaidUi();
      toast(`「${t.title}」を読み込みました`);
      ta.scrollIntoView({ block: 'nearest' });
      ta.focus({ preventScroll: true });
    }

    function setBusy(b) {
      running = b;
      genBtn.disabled = b;
      stopBtn.hidden = !b;
      refreshPaidUi();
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

    async function download(url, name) {
      try {
        const blob = await urlToBlob(url);
        downloadBlob(blob, `${name}.${extOf(blob.type)}`);
      } catch {
        window.open(url, '_blank', 'noopener');
        toast('直接保存できなかったため、新しいタブで開きました', 'err');
      }
    }

    // ---- 無料モデル ----
    async function runFreeCard(card, p, signal) {
      card.loading();
      const url = buildUrl(p);
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          await preload(url, signal);
          card.done(url, p.raw, {
            download: () => download(url, `ai-generate-${p.seed}`),
            video: () => sendToTool(url, 'image2video'),
            edit: () => sendToTool(url, 'editor'),
            redo: () => {
              const again = { ...p, seed: Math.floor(Math.random() * 1e9) };
              const c = makeCard(p.width, p.height);
              card.el.after(c.el);
              runFreeCard(c, again, new AbortController().signal);
            },
          });
          history.add({
            tool: 'text2image', prompt: p.raw, url,
            meta: `${p.width}×${p.height} · seed ${p.seed}`,
            opts: { style: p.styleId, ratio: p.ratioId, model: p.model },
          });
          return;
        } catch (e) {
          if (e.name === 'AbortError') { card.cancel(); return; }
          if (attempt === 0) {
            try { await sleep(2500, signal); } catch { card.cancel(); return; }
          }
        }
      }
      card.fail(() => runFreeCard(card, p, new AbortController().signal));
    }

    function startBatch(raw, summary, count, w, hh) {
      results.querySelector('.empty')?.remove();
      tabG.set('results'); showTab('results');
      const grid = h('div', { class: 'result-grid c' + count });
      const batch = h('section', { class: 'batch' },
        h('div', { class: 'batch-head' }, h('p', { class: 'batch-prompt clamp2' }, raw), h('p', { class: 'muted small' }, summary)),
        grid);
      results.prepend(batch);
      if (window.matchMedia('(max-width: 1060px)').matches) batch.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const cards = Array.from({ length: count }, () => { const c = makeCard(w, hh); grid.append(c.el); return c; });
      return cards;
    }

    async function generateFree(raw, full, style, ratio) {
      const modelLabel = MODELS.find((m) => m.id === st.model).label.replace(/（.*）/, '');
      const baseSeed = seedInput.value !== '' ? Math.abs(Math.floor(Number(seedInput.value))) : null;
      const cards = startBatch(raw, `${style.label} · ${ratio.label} · ${modelLabel} · ${st.count}枚`, st.count, ratio.w, ratio.h);
      cards.forEach((c) => c.waiting());
      controller = new AbortController();
      const { signal } = controller;
      setBusy(true);
      for (let i = 0; i < cards.length; i++) {
        if (signal.aborted) { cards[i].cancel(); continue; }
        const seed = baseSeed != null ? baseSeed + i : Math.floor(Math.random() * 1e9);
        await runFreeCard(cards[i], {
          raw, prompt: full, width: ratio.w, height: ratio.h, seed, model: st.model, styleId: st.style, ratioId: st.ratio,
        }, signal);
      }
      setBusy(false);
    }

    // ---- 有料モデル（Seedream） ----
    async function generatePaid(raw, full, style, ratio) {
      const model = FAL_MODELS[st.model];
      const params = { model: st.model, prompt: full, ratio: st.ratio, res: st.res, count: st.count };
      const plan = planRequest(params);
      if (!(await ensurePaid())) { toast('有料モデルを使うには、設定でアクセスコードを入力してください', 'err'); return; }
      if (plan.cost >= CONFIRM_OVER_USD && !window.confirm(`${model.label} で約 ${usd(plan.cost)} かかります。実行しますか？`)) return;

      const { width, height } = imageSize(st.ratio, st.res);
      const cards = startBatch(raw, `${model.label} · ${st.res} · ${ratio.label} · ${st.count}枚 · 約${usd(plan.cost)}`, st.count, width, height);
      cards.forEach((c) => c.loading());
      controller = new AbortController();
      setBusy(true);
      try {
        const out = await runJob(params, { signal: controller.signal });
        out.images.forEach((img, i) => {
          const card = cards[i];
          if (!card) return;
          card.done(img.url, raw, {
            download: () => download(img.url, `ai-generate-${st.model}-${i + 1}`),
            video: () => sendToTool(img.url, 'aivideo'),
            edit: () => sendToTool(img.url, 'editor'),
            redo: () => generate(),
          });
          history.add({
            tool: 'text2image', prompt: raw, url: img.url,
            meta: `${model.label} · ${img.width || width}×${img.height || height} · 約${usd(out.cost / out.images.length)}`,
            opts: { style: st.style, ratio: st.ratio, model: st.model },
          });
        });
        cards.slice(out.images.length).forEach((c) => c.fail(null, '結果が返りませんでした'));
        toast(`完了: 約${usd(out.cost)}（本日 ${usd(info.spent)} / 上限 ${usd(info.budget)}）`);
      } catch (e) {
        if (e.name === 'AbortError') cards.forEach((c) => c.cancel());
        else {
          cards.forEach((c) => c.fail(null, e.message));
          toast(e.message, 'err');
          if (e instanceof ApiError && (e.code === 'bad_code' || e.code === 'locked')) await ensurePaid();
        }
      } finally {
        setBusy(false);
      }
    }

    async function generate() {
      if (running) return;
      const raw = ta.value.trim();
      if (!raw) { toast('プロンプトを入力してください', 'err'); ta.focus(); return; }
      const style = STYLES.find((s) => s.id === st.style);
      const ratio = RATIOS.find((r) => r.id === st.ratio);
      const full = style.suffix ? `${raw}, ${style.suffix}` : raw;
      if (isPaid()) await generatePaid(raw, full, style, ratio);
      else await generateFree(raw, full, style, ratio);
    }

    form.addEventListener('submit', (e) => { e.preventDefault(); generate(); });
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) { e.preventDefault(); generate(); }
    });
    stopBtn.addEventListener('click', () => {
      if (isPaid() && !window.confirm('停止しても、すでに fal.ai で処理が進んでいる分の料金は発生することがあります。停止しますか？')) return;
      controller?.abort();
    });

    root.append(h('section', { class: 'tool' },
      h('div', { class: 'tool-head' }, h('h1', { class: 'page-title' }, 'テキストから画像生成'), h('span', { class: 'ai-tag' }, 'AI')),
      h('div', { class: 'tool-layout' },
        form,
        h('div', { class: 'stage-col' }, tabG.el, results, tplPane))));

    refreshPaidUi();
    if (incoming.autorun && ta.value.trim() && !isPaid()) generate();
    else ta.focus({ preventScroll: true });

    return () => { controller?.abort(); document.removeEventListener('aig:server-changed', syncServer); };
  },
};
