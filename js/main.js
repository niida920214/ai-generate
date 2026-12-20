// アプリ本体: サイドバー・ルーター・設定ダイアログ
import { h, icon, toast, $ } from './ui.js';
import { GROUPS, TOOLS } from './data.js';
import { settings, DEFAULT_ENDPOINT } from './store.js';
import hub from './hub.js';
import { toolsView, historyView } from './views.js';
import text2image from './tools/text2image.js';
import editor from './tools/editor.js';
import restore from './tools/restore.js';
import image2video from './tools/image2video.js';

const VIEWS = { '': hub, tools: toolsView, history: historyView, text2image, editor, restore, image2video };
const mq = window.matchMedia('(max-width: 860px)');
const app = $('#app');

const LOGO = `<svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8b5cf6"/><stop offset="1" stop-color="#ec4899"/></linearGradient></defs><rect width="32" height="32" rx="9" fill="url(#lg)"/><path d="M16 6l2.2 6.6L25 15l-6.8 2.4L16 24l-2.2-6.6L7 15l6.8-2.4z" fill="#fff"/></svg>`;

function toggleNav() {
  app.classList.toggle(mq.matches ? 'nav-open' : 'nav-hidden');
}

function navItem(route, ic, label, sub = false) {
  return h('a', { class: 'nav-item' + (sub ? ' sub' : ''), href: '#/' + route, 'data-route': route },
    sub ? null : h('span', { class: 'nav-ic', html: icon(ic, 19) }), h('span', {}, label));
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
      const sub = h('div', { class: 'nav-sub' }, TOOLS.filter((t) => t.group === g.id).map((t) => navItem(t.id, t.icon, t.name, true)));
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

function setupSettings() {
  const dlg = $('#settingsDlg');
  const input = $('#endpointInput');
  $('#settingsBtn').innerHTML = icon('settings', 18) + '<span>設定</span>';
  $('#settingsBtn').addEventListener('click', () => { input.value = settings.get().endpoint; dlg.showModal(); });
  $('#settingsCancel').addEventListener('click', () => dlg.close());
  $('#settingsReset').addEventListener('click', () => { input.value = DEFAULT_ENDPOINT; });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  $('#settingsForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (!/^https:\/\/\S+$/.test(v) || !v.includes('{prompt}')) {
      toast('https:// で始まり、{prompt} を含むURLを入力してください', 'err');
      return;
    }
    if (v === DEFAULT_ENDPOINT) settings.reset(); else settings.set({ endpoint: v });
    dlg.close();
    toast('設定を保存しました');
  });
}

$('#menuBtn').innerHTML = icon('menu', 22);
$('#scrim').addEventListener('click', () => app.classList.remove('nav-open'));
buildSidebar();
setupSettings();
window.addEventListener('hashchange', route);
route();
