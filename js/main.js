// アプリ本体: サイドバー・ルーター・設定ダイアログ
import { h, icon, toast, $ } from './ui.js';
import { GROUPS, TOOLS } from './data.js';
import { settings, DEFAULT_ENDPOINT } from './store.js';
import { probe, info, getCode, setCode } from './api.js';
import { usd } from './catalog.js';
import hub from './hub.js';
import { toolsView, historyView } from './views.js';
import text2image from './tools/text2image.js';
import editor from './tools/editor.js';
import restore from './tools/restore.js';
import image2video from './tools/image2video.js';
import aivideo from './tools/aivideo.js';

const VIEWS = { '': hub, tools: toolsView, history: historyView, text2image, editor, restore, image2video, aivideo };
const mq = window.matchMedia('(max-width: 860px)');
const app = $('#app');

const LOGO = `<svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8b5cf6"/><stop offset="1" stop-color="#ec4899"/></linearGradient></defs><rect width="32" height="32" rx="9" fill="url(#lg)"/><path d="M16 6l2.2 6.6L25 15l-6.8 2.4L16 24l-2.2-6.6L7 15l6.8-2.4z" fill="#fff"/></svg>`;

function toggleNav() {
  app.classList.toggle(mq.matches ? 'nav-open' : 'nav-hidden');
}

function navItem(route, ic, label, sub = false, paid = false) {
  return h('a', { class: 'nav-item' + (sub ? ' sub' : ''), href: '#/' + route, 'data-route': route },
    sub ? null : h('span', { class: 'nav-ic', html: icon(ic, 19) }), h('span', {}, label),
    paid ? h('span', { class: 'paid-tag' }, '有料') : null);
}

function buildSidebar() {
  const sb = $('#sidebar');
  sb.innerHTML = '';
  sb.append(
    h('div', { class: 'brand' },
      h('a', { href: '#/', class: 'logo', html: LOGO + '<span>AI Generate</span>' }),
      h('button', { type: 'button', class: 'icon-btn rot', 'aria-label': 'サイドバーを閉じる', html: icon('chevron', 18), onclick: toggleNav })),
    navItem('', 'compass', '探索'),
    navItem('history', 'history', '生成履歴'),
    navItem('tools', 'grid', 'すべてのツール'),
    ...GROUPS.map((g) => {
      const sub = h('div', { class: 'nav-sub' }, TOOLS.filter((t) => t.group === g.id).map((t) => navItem(t.id, t.icon, t.name, true, t.paid)));
      const head = h('button', { type: 'button', class: 'nav-group-head', 'aria-expanded': 'true' },
        h('span', { class: 'nav-ic', html: icon(g.icon, 19) }), h('span', {}, g.name),
        h('span', { class: 'caret', html: icon('chevron', 16) }));
      head.addEventListener('click', () => {
        const open = head.getAttribute('aria-expanded') !== 'true';
        head.setAttribute('aria-expanded', String(open));
        sub.hidden = !open;
      });
      return h('div', { class: 'nav-group' }, head, sub);
    }),
    h('div', { class: 'sidebar-foot' },
      h('p', {}, '画像生成のプロンプトは外部の生成サービス（初期設定: Pollinations）に送信されます。アップロードした画像はこの端末の中だけで処理され、送信されません。'),
      h('p', {}, '履歴はこのブラウザにのみ保存されます。')));
}

let cleanup = null;
function route() {
  const name = location.hash.replace(/^#\/?/, '').split('?')[0];
  const key = Object.prototype.hasOwnProperty.call(VIEWS, name) ? name : '';
  const view = VIEWS[key];
  if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } cleanup = null; }
  const root = $('#view');
  root.innerHTML = '';
  try {
    cleanup = view.mount(root) || null;
  } catch (e) {
    console.error(e);
    root.append(h('div', { class: 'empty' }, '画面の表示中にエラーが起きました: ' + e.message));
  }
  document.title = `${view.title ? view.title + ' — ' : ''}AI Generate`;
  for (const a of document.querySelectorAll('.nav-item')) a.classList.toggle('active', a.dataset.route === key);
  app.classList.remove('nav-open');
  window.scrollTo(0, 0);
  root.focus({ preventScroll: true });
}

function serverStatusText() {
  if (info.state === 'unknown') return '確認中…';
  if (info.state === 'none') return 'この環境にはAPIサーバーがありません（有料モデルは Vercel 版で使えます）。';
  if (!info.ready) return 'サーバーの設定（FAL_KEY / ACCESS_CODE / 使用量の保存先）が未完了です。';
  if (info.authed) return `接続OK ・ 本日の利用 ${usd(info.spent ?? 0)} / 上限 ${usd(info.budget)}（1回の上限 ${usd(info.maxRequest)}）`;
  if (info.authError === 'locked') return '失敗が続いたため、約15分ほど時間をおいてからお試しください。';
  return getCode() ? 'アクセスコードが違います。' : 'アクセスコードを入力すると有料モデルが使えます。';
}

function setupSettings() {
  const dlg = $('#settingsDlg');
  const input = $('#endpointInput');
  const code = $('#codeInput');
  const status = $('#serverStatus');
  const open = async () => {
    input.value = settings.get().endpoint;
    code.value = getCode();
    status.textContent = serverStatusText();
    if (!dlg.open) dlg.showModal();
    await probe(true);
    status.textContent = serverStatusText();
  };
  $('#settingsBtn').innerHTML = icon('settings', 18) + '<span>設定</span>';
  $('#settingsBtn').addEventListener('click', open);
  document.addEventListener('aig:open-settings', open);
  $('#settingsCancel').addEventListener('click', () => dlg.close());
  $('#settingsReset').addEventListener('click', () => { input.value = DEFAULT_ENDPOINT; });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  $('#settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (!/^https:\/\/\S+$/.test(v) || !v.includes('{prompt}')) {
      toast('https:// で始まり、{prompt} を含むURLを入力してください', 'err');
      return;
    }
    if (v === DEFAULT_ENDPOINT) settings.reset(); else settings.set({ endpoint: v });
    const changed = code.value.trim() !== getCode();
    setCode(code.value.trim());
    if (changed) await probe(true);
    if (changed && info.state === 'ready' && info.ready && code.value.trim() && !info.authed) {
      status.textContent = serverStatusText();
      toast(serverStatusText(), 'err');
      return; // ダイアログは開いたまま
    }
    dlg.close();
    toast('設定を保存しました');
    document.dispatchEvent(new Event('aig:server-changed')); // 開いている画面に、有料モデルの状態の更新を知らせる
  });
}

$('#menuBtn').innerHTML = icon('menu', 22);
$('#scrim').addEventListener('click', () => app.classList.remove('nav-open'));
buildSidebar();
setupSettings();
window.addEventListener('hashchange', route);
route();
probe(); // 中継API(/api)の有無と状態を確認（無ければ無料機能のみ）
