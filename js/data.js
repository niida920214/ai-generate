// ツール定義・スタイル・テンプレート・意図の振り分け

export const GROUPS = [
  { id: 'video', name: '動画', icon: 'film' },
  { id: 'image', name: '画像', icon: 'image' },
];

export const TOOLS = [
  { id: 'aivideo', group: 'video', name: 'AI動画生成（Wan）', badge: 'AI動画', icon: 'film', ai: true, paid: true,
    desc: '画像と動きの説明から、Wan が動きのある動画を生成します。fal.ai の従量課金（要アクセスコード）。' },
  { id: 'image2video', group: 'video', name: 'カメラワーク動画', badge: '動画', icon: 'film',
    desc: '1枚の画像にズーム・パンなどのカメラワークを付けて、MP4/WebM動画に書き出します（無料・端末内）。', ai: false },
  { id: 'editor', group: 'image', name: '画像エディター', badge: '編集', icon: 'sliders',
    desc: '明るさ・色味・フィルター・回転・トリミングを、ブラウザ内で調整して保存します。', ai: false },
  { id: 'text2image', group: 'image', name: 'テキストから画像生成', badge: '画像生成', icon: 'sparkle',
    desc: '文章を入力するだけで、AIが画像を生成します。スタイル・縦横比・枚数を選べます。', ai: true },
  { id: 'restore', group: 'image', name: '写真修復', badge: '修復', icon: 'wand',
    desc: '色あせ・ノイズ・ぼやけた古い写真を自動補正し、最大3倍まで拡大します。', ai: false },
];

export const toolById = (id) => TOOLS.find((t) => t.id === id);

export const STYLES = [
  { id: 'none', label: 'なし', suffix: '' },
  { id: 'photo', label: '写真風', suffix: 'photorealistic, ultra detailed, natural lighting, sharp focus' },
  { id: 'cinematic', label: 'シネマ', suffix: 'cinematic still, dramatic lighting, film grain, shallow depth of field' },
  { id: 'anime', label: 'アニメ', suffix: 'anime style, vibrant colors, clean line art, high quality' },
  { id: 'watercolor', label: '水彩', suffix: 'watercolor painting, soft washes, paper texture' },
  { id: 'illustration', label: 'イラスト', suffix: 'flat vector illustration, clean shapes, pastel palette' },
  { id: '3d', label: '3D', suffix: '3D render, soft studio lighting, high detail' },
  { id: 'pixel', label: 'ドット絵', suffix: 'pixel art, 16-bit, crisp pixels' },
];

export const RATIOS = [
  { id: '1:1', label: '1:1', w: 768, h: 768 },
  { id: '4:3', label: '4:3', w: 896, h: 672 },
  { id: '3:4', label: '3:4', w: 672, h: 896 },
  { id: '16:9', label: '16:9', w: 1024, h: 576 },
  { id: '9:16', label: '9:16', w: 576, h: 1024 },
];

export const MODELS = [
  { id: 'flux', label: 'Flux（高品質）' },
  { id: 'turbo', label: 'Turbo（高速）' },
];

export const SAMPLE_PROMPTS = [
  '夕焼けの海辺を歩く柴犬、後ろ姿',
  '雪の積もった温泉街の夜、提灯の灯り',
  '宇宙ステーションの窓から見える地球と一杯のコーヒー',
  '古い図書館の窓際で眠る三毛猫、午後の光',
  '未来都市を走るレトロな路面電車、雨上がり',
  '朝霧の高原に立つ一本の大きな木、鳥の群れ',
  '工房で機械を修理するクマのロボット',
  '桜並木の下を走る自転車、春の風',
];

/** テンプレート: ツールのプリセット。thumbはCSSグラデーション＋絵文字（外部画像は使わない） */
export const TEMPLATES = [
  { id: 'tokyo-rain', tool: 'text2image', title: '雨の夜のネオン東京', emoji: '🌃', colors: ['#312e81', '#ec4899'],
    prompt: '雨上がりのネオンが輝く夜の東京の路地、濡れた路面に反射する光、遠くに人影', style: 'cinematic', ratio: '16:9' },
  { id: 'fuji-sakura', tool: 'text2image', title: '桜と富士山', emoji: '🗻', colors: ['#fb7185', '#60a5fa'],
    prompt: '満開の桜と雪を頂いた富士山、朝焼けの空、静かな湖面', style: 'watercolor', ratio: '4:3' },
  { id: 'motion-zoom', tool: 'image2video', title: 'ゆっくりズームイン', emoji: '🎬', colors: ['#0f766e', '#22d3ee'],
    settings: { motion: 'zoomIn', duration: 6 } },
  { id: 'cat-astronaut', tool: 'text2image', title: '月面の宇宙飛行士ねこ', emoji: '🐱', colors: ['#0ea5e9', '#6366f1'],
    prompt: '宇宙服を着た茶トラ猫が月面でコーヒーを飲んでいる', style: '3d', ratio: '1:1' },
  { id: 'restore-old', tool: 'restore', title: '色あせた写真をよみがえらせる', emoji: '🖼️', colors: ['#92400e', '#fde68a'],
    settings: { preset: 'faded' } },
  { id: 'anime-festival', tool: 'text2image', title: '夏祭りの夜（アニメ風）', emoji: '🎐', colors: ['#f43f5e', '#f59e0b'],
    prompt: '浴衣姿の少女と提灯の並ぶ夏祭りの夜、遠くに花火', style: 'anime', ratio: '3:4' },
  { id: 'ramen', tool: 'text2image', title: '湯気立つラーメン', emoji: '🍜', colors: ['#b45309', '#fbbf24'],
    prompt: '湯気の立つ醤油ラーメンのクローズアップ、木のカウンター、温かい照明', style: 'photo', ratio: '1:1' },
  { id: 'film-look', tool: 'editor', title: 'フィルム風に仕上げる', emoji: '🎞️', colors: ['#44403c', '#d6d3d1'],
    settings: { preset: 'fade' } },
  { id: 'fox-logo', tool: 'text2image', title: 'キツネのロゴ', emoji: '🦊', colors: ['#ea580c', '#fde68a'],
    prompt: 'シンプルでモダンなキツネのロゴマーク、ミニマル、白背景', style: 'illustration', ratio: '1:1' },
  { id: 'ai-video-person', tool: 'aivideo', title: '写真が動き出す（Wan）', emoji: '✨', colors: ['#7e22ce', '#f472b6'],
    settings: { prompt: '人物がゆっくりこちらを向いて微笑む。髪が風でなびき、カメラはゆっくり寄っていく。' } },
  { id: 'ai-video-scenery', tool: 'aivideo', title: '風景に命を吹き込む（Wan）', emoji: '🌊', colors: ['#0369a1', '#34d399'],
    settings: { prompt: '雲がゆっくり流れ、水面がきらきら光る。木々が風で静かに揺れる。' } },
  { id: 'motion-pan', tool: 'image2video', title: '横にパンする風景', emoji: '🎥', colors: ['#1d4ed8', '#a78bfa'],
    settings: { motion: 'panRight', duration: 8 } },
  { id: 'pixel-castle', tool: 'text2image', title: 'ドット絵のお城', emoji: '🏰', colors: ['#7c3aed', '#22d3ee'],
    prompt: '丘の上の城と小さな村、夕暮れ、RPGの背景', style: 'pixel', ratio: '16:9' },
  { id: 'misty-forest', tool: 'text2image', title: '霧の森', emoji: '🌲', colors: ['#064e3b', '#a3e635'],
    prompt: '朝霧に包まれた深い森、木漏れ日、苔むした大木、幻想的', style: 'cinematic', ratio: '9:16' },
  { id: 'old-cafe', tool: 'text2image', title: '雨の日の喫茶店', emoji: '☕', colors: ['#78350f', '#a8a29e'],
    prompt: '雨の日の古い喫茶店の窓際席、湯気の立つコーヒー、やわらかい光', style: 'photo', ratio: '3:4' },
  { id: 'dragon', tool: 'text2image', title: '朝焼けを飛ぶ龍', emoji: '🐉', colors: ['#9a3412', '#facc15'],
    prompt: '朝焼けの空を飛ぶ巨大な龍、雲海、壮大なファンタジー', style: 'cinematic', ratio: '16:9' },
  { id: 'mono-photo', tool: 'editor', title: 'モノクロ写真にする', emoji: '⚫', colors: ['#111827', '#9ca3af'],
    settings: { preset: 'mono' } },
  { id: 'robot', tool: 'text2image', title: 'ヴィンテージロボット', emoji: '🤖', colors: ['#475569', '#f97316'],
    prompt: 'レトロなブリキのロボットが机の上で夕日を眺めている', style: 'illustration', ratio: '1:1' },
];

/**
 * 探索の入力欄: 文章と添付の有無から、どのツールへ送るかを決める。
 * （サーバー側のAIエージェントの代わりに、キーワードで判定する簡易ルーター）
 */
export function routeIntent(text, hasImage, { paid = false } = {}) {
  const t = (text || '').toLowerCase();
  if (hasImage) {
    // ズーム・パン等のカメラワーク指定は無料の端末内ツール。それ以外の「動画にして」は、使えるならAI(Wan)へ
    if (/ズーム|パン|カメラワーク|kenburns/.test(t)) return 'image2video';
    if (/動画|動か|ムービー|アニメーション|カメラ|video|animate|movie/.test(t)) return paid ? 'aivideo' : 'image2video';
    if (/修復|復元|復活|よみがえ|蘇|高画質|鮮明|ぼやけ|ノイズ|色あせ|古い|拡大|restore|enhance|upscale|denoise/.test(t)) return 'restore';
    return 'editor';
  }
  return 'text2image';
}
