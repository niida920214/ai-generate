// 探索: 何を作るか入力すると、内容に応じて各ツールへ振り分ける
import { h, icon, toast, isImageFile } from './ui.js';
import { TOOLS, TEMPLATES, routeIntent, toolById } from './data.js';
import { pending } from './store.js';
import { templateCard, useTemplate } from './tpl.js';
import { probe, canUsePaid } from './api.js';

export default {
  title: '探索',
  mount(root) {
    let file = null;
    let objUrl = null;
    let rec = null;

    const ta = h('textarea', {
      class: 'composer-ta', rows: '3', 'aria-label': 'つくりたいものを説明してください',
      placeholder: '例：夕焼けの海辺を歩く柴犬、水彩画風　／　画像を添付して「この写真を動画にして」',
    });
    const fileInput = h('input', { type: 'file', accept: 'image/*', hidden: true });
    const attachBox = h('div', { class: 'attach', hidden: true });
    const sendBtn = h('button', { type: 'button', class: 'send-btn', 'aria-label': '送信', disabled: true, html: icon('send', 20) });
    const attachBtn = h('button', { type: 'button', class: 'icon-btn sq', 'aria-label': '画像を添付', title: '画像を添付', html: icon('plus', 20) });
    const micBtn = h('button', { type: 'button', class: 'icon-btn sq', 'aria-label': '音声入力', title: '音声入力（ブラウザの音声認識を使います）', html: icon('mic', 20) });
    const hint = h('p', { class: 'route-hint muted' });

    const composer = h('div', { class: 'composer' }, attachBox, ta,
      h('div', { class: 'composer-bar' }, attachBtn, fileInput, h('span', { class: 'spacer' }), micBtn, sendBtn));

    function setFile(f) {
      if (!f) return;
      if (!isImageFile(f)) return;
      clearFile();
      file = f;
      objUrl = URL.createObjectURL(f);
      attachBox.hidden = false;
      attachBox.innerHTML = '';
      attachBox.append(
        h('img', { src: objUrl, alt: '添付した画像' }),
        h('span', { class: 'attach-name' }, f.name || '貼り付けた画像'),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': '添付を外す', html: icon('close', 16), onclick: () => { clearFile(); refresh(); } }));
      refresh();
    }
    function clearFile() {
      if (objUrl) URL.revokeObjectURL(objUrl);
      file = null; objUrl = null;
      attachBox.hidden = true;
      attachBox.innerHTML = '';
    }

    function refresh() {
      ta.style.height = 'auto';
      ta.style.height = Math.min(260, Math.max(84, ta.scrollHeight)) + 'px';
      const text = ta.value.trim();
      sendBtn.disabled = !text && !file;
      if (text || file) {
        const t = toolById(routeIntent(text, !!file, { paid: canUsePaid() }));
        hint.innerHTML = `${icon('arrow', 14)} <b>${t.name}</b> に送ります${t.paid ? '（有料）' : ''}`;
      } else {
        hint.textContent = '文章だけなら画像生成、画像を添付すると内容に応じて動画化・修復・編集へ送ります。';
      }
    }

    function send() {
      const text = ta.value.trim();
      if (!text && !file) return;
      const tool = routeIntent(text, !!file, { paid: canUsePaid() });
      pending.set({ prompt: text, file, autorun: tool === 'text2image' });
      location.hash = '#/' + tool;
    }

    ta.addEventListener('input', refresh);
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); send(); }
    });
    ta.addEventListener('paste', (e) => {
      const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/'));
      if (f) { e.preventDefault(); setFile(f); }
    });
    sendBtn.addEventListener('click', send);
    attachBtn.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => { setFile(fileInput.files[0]); fileInput.value = ''; });
    for (const ev of ['dragenter', 'dragover']) composer.addEventListener(ev, (e) => { e.preventDefault(); composer.classList.add('over'); });
    for (const ev of ['dragleave', 'drop']) composer.addEventListener(ev, () => composer.classList.remove('over'));
    composer.addEventListener('drop', (e) => { e.preventDefault(); setFile(e.dataTransfer.files[0]); });

    // 音声入力（Web Speech API。対応ブラウザのみ）
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) micBtn.hidden = true;
    else micBtn.addEventListener('click', () => {
      if (rec) { rec.stop(); return; }
      rec = new SR();
      rec.lang = 'ja-JP';
      rec.interimResults = false;
      rec.onresult = (e) => {
        const t = [...e.results].map((r) => r[0].transcript).join('');
        ta.value = ta.value ? ta.value + ' ' + t : t;
        refresh();
      };
      rec.onerror = (e) => { if (e.error !== 'aborted' && e.error !== 'no-speech') toast('音声入力を使えませんでした（' + e.error + '）', 'err'); };
      rec.onend = () => { rec = null; micBtn.classList.remove('rec'); };
      try { rec.start(); micBtn.classList.add('rec'); } catch { rec = null; }
    });

    const chips = h('div', { class: 'chips center' },
      TOOLS.map((t) => h('a', { class: 'chip big', href: '#/' + t.id }, h('span', { html: icon(t.icon, 18) }), t.name)),
      h('a', { class: 'chip link', href: '#/tools' }, 'すべてのツール ', h('span', { html: icon('arrow', 16) })));

    root.append(h('section', { class: 'hub' },
      h('h1', { class: 'hub-title' }, '何を作りますか？'),
      composer, hint, chips,
      h('h2', { class: 'section-title' }, 'テンプレート'),
      h('div', { class: 'tpl-grid' }, TEMPLATES.map((t) => templateCard(t, useTemplate)))));
    refresh();
    probe().then(() => { if (root.isConnected) refresh(); });
    const onServer = () => { if (root.isConnected) refresh(); };
    document.addEventListener('aig:server-changed', onServer);
    ta.focus({ preventScroll: true });

    return () => {
      document.removeEventListener('aig:server-changed', onServer);
      if (rec) { try { rec.abort(); } catch { /* noop */ } }
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  },
};
