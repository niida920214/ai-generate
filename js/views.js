// すべてのツール / 生成履歴
import { h, icon, toast, formatDate } from './ui.js';
import { TOOLS } from './data.js';
import { history, pending } from './store.js';

export const toolsView = {
  title: 'すべてのツール',
  mount(root) {
    root.append(h('section', {},
      h('h1', { class: 'page-title' }, 'すべてのツール'),
      h('p', { class: 'muted' }, '「AI」と付いたものは外部の生成サービスを使います（「有料」は fal.ai の従量課金で、アクセスコードが必要）。それ以外はブラウザの中だけで動作し、画像は外部へ送信されません。'),
      h('div', { class: 'tool-grid' }, TOOLS.map((t) =>
        h('a', { class: 'tool-card', href: '#/' + t.id },
          h('span', { class: 'tool-ic', html: icon(t.icon, 26) }),
          h('h3', {}, t.name, t.ai ? h('span', { class: 'ai-tag' }, 'AI') : null, t.paid ? h('span', { class: 'paid-tag' }, '有料') : null),
          h('p', { class: 'muted' }, t.desc))))));
  },
};

const FILTERS = [{ id: 'all', label: 'すべて' }, ...TOOLS.map((t) => ({ id: t.id, label: t.badge }))];

export const historyView = {
  title: '生成履歴',
  mount(root) {
    let filter = 'all';
    const bar = h('div', { class: 'chips' });
    const grid = h('div', { class: 'hist-grid' });
    const clearBtn = h('button', { type: 'button', class: 'btn ghost sm', html: icon('trash', 16) + '<span>すべて削除</span>' });

    function render() {
      const all = history.list();
      const list = filter === 'all' ? all : all.filter((x) => x.tool === filter);
      bar.innerHTML = '';
      for (const f of FILTERS) {
        bar.append(h('button', { type: 'button', class: 'chip' + (f.id === filter ? ' on' : ''), onclick: () => { filter = f.id; render(); } }, f.label));
      }
      clearBtn.hidden = all.length === 0;
      grid.innerHTML = '';
      if (!list.length) {
        grid.append(h('div', { class: 'empty' }, all.length ? 'この種類の履歴はありません。' : 'まだ履歴がありません。「探索」から何か作ってみましょう。'));
        return;
      }
      for (const it of list) {
        const tool = TOOLS.find((t) => t.id === it.tool);
        const src = it.url || it.thumb;
        grid.append(h('article', { class: 'hist' },
          h('div', { class: 'hist-img' }, src ? h('img', { src, alt: it.prompt || tool?.name || '', loading: 'lazy' }) : null),
          h('div', { class: 'hist-body' },
            h('div', { class: 'hist-meta' }, h('span', { class: 'tpl-badge solid' }, tool?.badge || it.tool), h('span', { class: 'muted' }, formatDate(it.ts))),
            h('p', { class: 'clamp2' }, it.prompt || it.meta || ''),
            it.prompt && it.meta ? h('p', { class: 'muted small' }, it.meta) : null,
            h('div', { class: 'hist-actions' },
              it.href ? h('a', { class: 'btn sm', href: it.href, target: '_blank', rel: 'noopener' }, '開く') : null,
              it.tool === 'text2image' && it.prompt
                ? h('button', { type: 'button', class: 'btn sm', onclick: () => { pending.set({ prompt: it.prompt, ...(it.opts || {}) }); location.hash = '#/text2image'; } }, 'この条件で再利用') : null,
              h('button', { type: 'button', class: 'icon-btn', 'aria-label': '削除', title: '削除', html: icon('trash', 16), onclick: () => { history.remove(it.id); render(); } })))));
      }
    }

    clearBtn.addEventListener('click', () => {
      if (confirm('履歴をすべて削除します。よろしいですか？（元に戻せません）')) { history.clear(); render(); toast('履歴を削除しました'); }
    });

    root.append(h('section', {},
      h('div', { class: 'page-head' }, h('h1', { class: 'page-title' }, '生成履歴'), h('span', { class: 'spacer' }), clearBtn),
      h('p', { class: 'muted' }, 'このブラウザの中にだけ保存されています（最大60件）。端末内で作った動画・編集・修復は縮小サムネイルのみ残り、ファイル本体は保存されません。AI動画は fal.ai 上のURL（期限あり）を保存しています。'),
      bar, grid));
    render();
  },
};
