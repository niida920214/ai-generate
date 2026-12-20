// テンプレートカード（探索画面・各ツール画面で共通）
import { h } from './ui.js';
import { toolById, STYLES } from './data.js';
import { pending } from './store.js';

/** テンプレートを該当ツールへ引き継いで開く（プロンプト等は入力済みになる） */
export function useTemplate(tpl) {
  pending.set({ prompt: tpl.prompt, style: tpl.style, ratio: tpl.ratio, settings: tpl.settings, fromTemplate: tpl.title });
  location.hash = '#/' + tpl.tool;
}

export function templateCard(tpl, onUse) {
  const tool = toolById(tpl.tool);
  const style = STYLES.find((s) => s.id === tpl.style);
  const sub = tpl.prompt || tpl.settings?.prompt || (tpl.tool === 'image2video' ? '画像をアップロードして動画に' : '画像をアップロードして適用');
  return h('article', { class: 'tpl' },
    h('div', { class: 'tpl-thumb', style: { background: `linear-gradient(135deg, ${tpl.colors[0]}, ${tpl.colors[1]})` } },
      h('span', { class: 'tpl-emoji', 'aria-hidden': 'true' }, tpl.emoji),
      h('div', { class: 'tpl-badges' },
        h('span', { class: 'tpl-badge' }, tool.badge),
        tool.paid ? h('span', { class: 'tpl-badge paid' }, '有料') : null,
        style && style.id !== 'none' ? h('span', { class: 'tpl-badge' }, style.label) : null)),
    h('div', { class: 'tpl-body' },
      h('h3', {}, tpl.title),
      h('p', { class: 'muted clamp2' }, sub),
      h('button', { type: 'button', class: 'btn primary sm', onclick: () => onUse(tpl) }, 'テンプレートを試す')));
}
