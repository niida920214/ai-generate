// 有料モデル(fal.ai)の定義。ブラウザとサーバー(api/*)の両方から読み込む（Node/ブラウザ共通のコードだけを書くこと）。
// 料金は fal.ai が公開している目安（2026-12-20 確認）。変わる可能性があるので、UIでも「目安」と表示する。

export const RATIO_LIST = ['1:1', '4:3', '3:4', '16:9', '9:16'];
export const IMAGE_RES = ['1K', '2K'];

// Seedream は総画素数 921,600〜 の範囲。縦横比ごとの代表サイズ。
const IMAGE_SIZES = {
  '1K': { '1:1': [1024, 1024], '4:3': [1152, 864], '3:4': [864, 1152], '16:9': [1360, 768], '9:16': [768, 1360] },
  '2K': { '1:1': [2048, 2048], '4:3': [2304, 1728], '3:4': [1728, 2304], '16:9': [2720, 1536], '9:16': [1536, 2720] },
};

export const FAL_MODELS = {
  'seedream-5.5': {
    kind: 'image', label: 'Seedream 5.5', vendor: 'ByteDance',
    endpoint: 'bytedance/seedream/v5.5/text-to-image',
    desc: '写実性と編集の安定感。1K/2K。',
    // 1枚あたり。総画素数の上限ごとの単価(USD)
    tiers: [[2601123, 0.03], [4624220, 0.0525], [8294400, 0.1185]],
    maxImages: 4,
  },
  'seedream-5-pro': {
    kind: 'image', label: 'Seedream 5 Pro', vendor: 'ByteDance',
    endpoint: 'bytedance/seedream/v5/pro/text-to-image',
    desc: '最上位。文字やレイアウトの再現に強い。※料金は暫定',
    tiers: [[1536 * 1536, 0.0675], [2048 * 2048, 0.135]],
    maxImages: 4,
  },
  'wan-2.7': {
    kind: 'video', label: 'Wan 2.7', vendor: 'Alibaba',
    endpoint: 'fal-ai/wan/v2.7/image-to-video', imageField: 'image_url',
    desc: '画像から動画。滑らかな動きと安定した画づくり。',
    perSecond: { '720p': 0.10, '1080p': 0.15 },
    resolutions: ['720p', '1080p'], defaultResolution: '720p',
    durations: [2, 10], defaultDuration: 5,
    aspects: null, audio: false,
  },
  'wan-3.0-prime': {
    kind: 'video', label: 'Wan 3.0 Prime', vendor: 'Alibaba',
    endpoint: 'alibaba/wan-3.0-prime/image-to-video', imageField: 'start_image_url',
    desc: '最新世代。元画像の雰囲気を保ったまま、カメラの動きも付けられます。',
    perSecond: { '480p': 0.068, '720p': 0.14, '1080p': 0.28 },
    resolutions: ['480p', '720p', '1080p'], defaultResolution: '720p',
    durations: [2, 10], defaultDuration: 5,
    aspects: ['adaptive', '16:9', '4:3', '1:1', '3:4', '9:16'], audio: true,
  },
};

export const IMAGE_MODEL_KEYS = Object.keys(FAL_MODELS).filter((k) => FAL_MODELS[k].kind === 'image');
export const VIDEO_MODEL_KEYS = Object.keys(FAL_MODELS).filter((k) => FAL_MODELS[k].kind === 'video');

export const MAX_PROMPT = 1500;
const round4 = (n) => Math.round(n * 10000) / 10000;

export class PlanError extends Error {}

export function imageSize(ratio, res) {
  const s = IMAGE_SIZES[res]?.[ratio];
  if (!s) throw new PlanError('サイズの指定が正しくありません');
  return { width: s[0], height: s[1] };
}

export function imageUnitPrice(modelKey, ratio, res) {
  const m = FAL_MODELS[modelKey];
  const { width, height } = imageSize(ratio, res);
  const px = width * height;
  const tier = m.tiers.find(([max]) => px <= max);
  if (!tier) throw new PlanError('このサイズは対応していません');
  return tier[1];
}

const DATA_URI = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
export const MAX_IMAGE_DATA_CHARS = 3_000_000;

/**
 * リクエスト本文を検証し、fal.ai に渡す入力と料金見積りを作る。
 * サーバーでは権威ある検証として、画面では見積り表示用に使う（estimate:true なら画像の有無を問わない）。
 */
export function planRequest(body, { estimate = false } = {}) {
  const modelKey = body?.model;
  const m = FAL_MODELS[modelKey];
  if (!m) throw new PlanError('未対応のモデルです');
  const prompt = String(body.prompt ?? '').trim();
  if (prompt.length > MAX_PROMPT) throw new PlanError(`プロンプトは${MAX_PROMPT}文字以内にしてください`);

  if (m.kind === 'image') {
    if (!prompt && !estimate) throw new PlanError('プロンプトを入力してください');
    const ratio = RATIO_LIST.includes(body.ratio) ? body.ratio : '1:1';
    const res = IMAGE_RES.includes(body.res) ? body.res : '1K';
    const count = Math.min(m.maxImages, Math.max(1, Math.floor(Number(body.count) || 1)));
    const cost = round4(imageUnitPrice(modelKey, ratio, res) * count);
    return {
      modelKey, kind: 'image', endpoint: m.endpoint, cost,
      input: { prompt, image_size: imageSize(ratio, res), num_images: count, output_format: 'jpeg' },
    };
  }

  const resolution = m.resolutions.includes(body.resolution) ? body.resolution : m.defaultResolution;
  const duration = Math.min(m.durations[1], Math.max(m.durations[0], Math.floor(Number(body.duration) || m.defaultDuration)));
  const cost = round4(m.perSecond[resolution] * duration);
  const input = { [m.imageField]: undefined, resolution, duration };
  if (prompt) input.prompt = prompt;
  if (m.aspects) input.aspect_ratio = m.aspects.includes(body.aspect) ? body.aspect : 'adaptive';
  if (m.audio) input.audio = body.audio !== false;

  if (!estimate) {
    const img = String(body.image ?? '');
    if (!DATA_URI.test(img) || img.length > MAX_IMAGE_DATA_CHARS) throw new PlanError('画像を読み込めませんでした（JPEG/PNG/WebP・約2MBまで）');
    input[m.imageField] = img;
  } else {
    delete input[m.imageField];
  }
  return { modelKey, kind: 'video', endpoint: m.endpoint, cost, input };
}

export const usd = (n) => '$' + (n < 0.1 ? n.toFixed(3) : n.toFixed(2));
