/**
 * 音色目录
 *
 * 本文件由 scripts/gen-voices.mjs 生成，不要手工编辑 —— 改音色请改脚本后重跑：
 *   node scripts/gen-voices.mjs
 *
 * 生成时间：2026-10-09
 * 上游在册：61 个   旧版实测可用：28 个
 *
 * legacy: true 的音色已从上游消费者列表移除，但实测仍能合成；微软随时可能真的关掉它们。
 */

export const DEFAULT_VOICE = "zh-CN-XiaoxiaoNeural";

/** OpenAI 音色名 → 微软音色名。注意：api/v1/audio/speech.js 里有一份同样的表，改这里必须同步改那里。 */
export const OPENAI_VOICE_MAP = {
  alloy: "zh-CN-YunyangNeural",
  echo: "zh-CN-liaoning-XiaobeiNeural",
  fable: "zh-CN-YunjianNeural",
  nova: "zh-CN-YunxiNeural",
  onyx: "zh-CN-XiaoyiNeural",
  shimmer: "zh-CN-XiaoxiaoNeural",
};

/** locale → 展示用语言名，顺序即界面分组顺序 */
export const LOCALE_LABELS = {
  "zh-CN": "中文（普通话）",
  "zh-CN-liaoning": "中文（东北官话）",
  "zh-CN-shaanxi": "中文（陕西官话）",
  "zh-HK": "中文（粤语 · 香港）",
  "zh-TW": "中文（台湾）",
  "en-US": "英语（美国）",
  "en-GB": "英语（英国）",
  "en-AU": "英语（澳大利亚）",
  "en-CA": "英语（加拿大）",
  "en-HK": "英语（香港）",
  "en-IE": "英语（爱尔兰）",
  "en-IN": "英语（印度）",
  "en-KE": "英语（肯尼亚）",
  "en-NG": "英语（尼日利亚）",
  "en-NZ": "英语（新西兰）",
  "en-PH": "英语（菲律宾）",
  "en-SG": "英语（新加坡）",
  "en-TZ": "英语（坦桑尼亚）",
  "en-ZA": "英语（南非）",
};

export const VOICES = [
  { short: "zh-CN-XiaoxiaoNeural", label: "晓晓", locale: "zh-CN", gender: "female", tags: ["Warm"] },
  { short: "zh-CN-YunjianNeural", label: "云健", locale: "zh-CN", gender: "male", tags: ["Passion"] },
  { short: "zh-CN-YunxiaNeural", label: "云夏", locale: "zh-CN", gender: "male", tags: ["Cute"] },
  { short: "zh-CN-YunxiNeural", label: "云希", locale: "zh-CN", gender: "male", tags: ["Lively", "Sunshine"] },
  { short: "zh-CN-YunyangNeural", label: "云扬", locale: "zh-CN", gender: "male", tags: ["Professional", "Reliable"] },
  { short: "zh-CN-XiaoyiNeural", label: "晓伊", locale: "zh-CN", gender: "female", tags: ["Lively"] },
  { short: "zh-CN-YunfengNeural", label: "云枫", locale: "zh-CN", gender: "male", tags: [], legacy: true },
  { short: "zh-CN-YunzeNeural", label: "云泽", locale: "zh-CN", gender: "male", tags: [], legacy: true },
  { short: "zh-CN-YunhaoNeural", label: "云皓", locale: "zh-CN", gender: "male", tags: [], legacy: true },
  { short: "zh-CN-YunyeNeural", label: "云野", locale: "zh-CN", gender: "male", tags: [], legacy: true },
  { short: "zh-CN-XiaoshuangNeural", label: "晓双", locale: "zh-CN", gender: "female", tags: [], legacy: true },
  { short: "zh-CN-XiaoyouNeural", label: "晓悠", locale: "zh-CN", gender: "female", tags: [], legacy: true },
  { short: "zh-CN-XiaomengNeural", label: "晓梦", locale: "zh-CN", gender: "female", tags: [], legacy: true },
  { short: "zh-CN-XiaohanNeural", label: "晓涵", locale: "zh-CN", gender: "female", tags: [], legacy: true },
  { short: "zh-CN-XiaozhenNeural", label: "晓甄", locale: "zh-CN", gender: "female", tags: [], legacy: true },
  { short: "zh-CN-XiaoruiNeural", label: "晓睿", locale: "zh-CN", gender: "female", tags: [], legacy: true },
  { short: "zh-CN-XiaoqiuNeural", label: "晓秋", locale: "zh-CN", gender: "female", tags: [], legacy: true },
  { short: "zh-CN-XiaoxuanNeural", label: "晓萱", locale: "zh-CN", gender: "female", tags: [], legacy: true },
  { short: "zh-CN-XiaochenNeural", label: "晓辰", locale: "zh-CN", gender: "female", tags: [], legacy: true },
  { short: "zh-CN-XiaoyanNeural", label: "晓颜", locale: "zh-CN", gender: "female", tags: [], legacy: true },
  { short: "zh-CN-XiaomoNeural", label: "晓墨", locale: "zh-CN", gender: "female", tags: [], legacy: true },
  { short: "zh-CN-liaoning-XiaobeiNeural", label: "晓北", locale: "zh-CN-liaoning", gender: "female", tags: ["Humorous"] },
  { short: "zh-CN-shaanxi-XiaoniNeural", label: "晓妮", locale: "zh-CN-shaanxi", gender: "female", tags: ["Bright"] },
  { short: "zh-HK-HiuGaaiNeural", label: "曉佳", locale: "zh-HK", gender: "female", tags: ["Friendly", "Positive"] },
  { short: "zh-HK-HiuMaanNeural", label: "曉曼", locale: "zh-HK", gender: "female", tags: ["Friendly", "Positive"] },
  { short: "zh-HK-WanLungNeural", label: "雲龍", locale: "zh-HK", gender: "male", tags: ["Friendly", "Positive"] },
  { short: "zh-TW-HsiaoChenNeural", label: "曉臻", locale: "zh-TW", gender: "female", tags: ["Friendly", "Positive"] },
  { short: "zh-TW-HsiaoYuNeural", label: "曉雨", locale: "zh-TW", gender: "female", tags: ["Friendly", "Positive"] },
  { short: "zh-TW-YunJheNeural", label: "雲哲", locale: "zh-TW", gender: "male", tags: ["Friendly", "Positive"] },
  { short: "en-US-AnaNeural", label: "Ana", locale: "en-US", gender: "female", tags: ["Cute"] },
  { short: "en-US-AndrewNeural", label: "Andrew", locale: "en-US", gender: "male", tags: ["Warm", "Confident", "Authentic", "Honest"] },
  { short: "en-US-AndrewMultilingualNeural", label: "Andrew", locale: "en-US", gender: "male", tags: ["Multilingual", "Warm", "Confident", "Authentic", "Honest"] },
  { short: "en-US-AriaNeural", label: "Aria", locale: "en-US", gender: "female", tags: ["Positive", "Confident"] },
  { short: "en-US-AvaNeural", label: "Ava", locale: "en-US", gender: "female", tags: ["Expressive", "Caring", "Pleasant", "Friendly"] },
  { short: "en-US-AvaMultilingualNeural", label: "Ava", locale: "en-US", gender: "female", tags: ["Multilingual", "Expressive", "Caring", "Pleasant", "Friendly"] },
  { short: "en-US-BrianNeural", label: "Brian", locale: "en-US", gender: "male", tags: ["Approachable", "Casual", "Sincere"] },
  { short: "en-US-BrianMultilingualNeural", label: "Brian", locale: "en-US", gender: "male", tags: ["Multilingual", "Approachable", "Casual", "Sincere"] },
  { short: "en-US-ChristopherNeural", label: "Christopher", locale: "en-US", gender: "male", tags: ["Reliable", "Authority"] },
  { short: "en-US-EmmaNeural", label: "Emma", locale: "en-US", gender: "female", tags: ["Cheerful", "Clear", "Conversational"] },
  { short: "en-US-EmmaMultilingualNeural", label: "Emma", locale: "en-US", gender: "female", tags: ["Multilingual", "Cheerful", "Clear", "Conversational"] },
  { short: "en-US-EricNeural", label: "Eric", locale: "en-US", gender: "male", tags: ["Rational"] },
  { short: "en-US-GuyNeural", label: "Guy", locale: "en-US", gender: "male", tags: ["Passion"] },
  { short: "en-US-JennyNeural", label: "Jenny", locale: "en-US", gender: "female", tags: ["Friendly", "Considerate", "Comfort"] },
  { short: "en-US-MichelleNeural", label: "Michelle", locale: "en-US", gender: "female", tags: ["Friendly", "Pleasant"] },
  { short: "en-US-RogerNeural", label: "Roger", locale: "en-US", gender: "male", tags: ["Lively"] },
  { short: "en-US-SteffanNeural", label: "Steffan", locale: "en-US", gender: "male", tags: ["Rational"] },
  { short: "en-US-AmberNeural", label: "Amber", locale: "en-US", gender: "female", tags: [], legacy: true },
  { short: "en-US-AshleyNeural", label: "Ashley", locale: "en-US", gender: "female", tags: [], legacy: true },
  { short: "en-US-BrandonNeural", label: "Brandon", locale: "en-US", gender: "male", tags: [], legacy: true },
  { short: "en-US-CoraNeural", label: "Cora", locale: "en-US", gender: "female", tags: [], legacy: true },
  { short: "en-US-DavisNeural", label: "Davis", locale: "en-US", gender: "male", tags: [], legacy: true },
  { short: "en-US-ElizabethNeural", label: "Elizabeth", locale: "en-US", gender: "female", tags: [], legacy: true },
  { short: "en-US-JacobNeural", label: "Jacob", locale: "en-US", gender: "male", tags: [], legacy: true },
  { short: "en-US-JaneNeural", label: "Jane", locale: "en-US", gender: "female", tags: [], legacy: true },
  { short: "en-US-JasonNeural", label: "Jason", locale: "en-US", gender: "male", tags: [], legacy: true },
  { short: "en-US-MonicaNeural", label: "Monica", locale: "en-US", gender: "female", tags: [], legacy: true },
  { short: "en-US-NancyNeural", label: "Nancy", locale: "en-US", gender: "female", tags: [], legacy: true },
  { short: "en-US-SaraNeural", label: "Sara", locale: "en-US", gender: "female", tags: [], legacy: true },
  { short: "en-US-TonyNeural", label: "Tony", locale: "en-US", gender: "male", tags: [], legacy: true },
  { short: "en-GB-LibbyNeural", label: "Libby", locale: "en-GB", gender: "female", tags: ["Friendly", "Positive"] },
  { short: "en-GB-MaisieNeural", label: "Maisie", locale: "en-GB", gender: "female", tags: ["Friendly", "Positive"] },
  { short: "en-GB-RyanNeural", label: "Ryan", locale: "en-GB", gender: "male", tags: ["Friendly", "Positive"] },
  { short: "en-GB-SoniaNeural", label: "Sonia", locale: "en-GB", gender: "female", tags: ["Friendly", "Positive"] },
  { short: "en-GB-ThomasNeural", label: "Thomas", locale: "en-GB", gender: "male", tags: ["Friendly", "Positive"] },
  { short: "en-AU-NatashaNeural", label: "Natasha", locale: "en-AU", gender: "female", tags: ["Friendly", "Positive"] },
  { short: "en-AU-WilliamMultilingualNeural", label: "William", locale: "en-AU", gender: "male", tags: ["Multilingual", "Friendly", "Positive"] },
  { short: "en-CA-ClaraNeural", label: "Clara", locale: "en-CA", gender: "female", tags: ["Friendly", "Positive"] },
  { short: "en-CA-LiamNeural", label: "Liam", locale: "en-CA", gender: "male", tags: ["Friendly", "Positive"] },
  { short: "en-HK-SamNeural", label: "Sam", locale: "en-HK", gender: "male", tags: ["Friendly", "Positive"] },
  { short: "en-HK-YanNeural", label: "Yan", locale: "en-HK", gender: "female", tags: ["Friendly", "Positive"] },
  { short: "en-IE-ConnorNeural", label: "Connor", locale: "en-IE", gender: "male", tags: ["Friendly", "Positive"] },
  { short: "en-IE-EmilyNeural", label: "Emily", locale: "en-IE", gender: "female", tags: ["Friendly", "Positive"] },
  { short: "en-IN-NeerjaExpressiveNeural", label: "Neerja", locale: "en-IN", gender: "female", tags: ["Friendly", "Positive"] },
  { short: "en-IN-NeerjaNeural", label: "Neerja", locale: "en-IN", gender: "female", tags: ["Friendly", "Positive"] },
  { short: "en-IN-PrabhatNeural", label: "Prabhat", locale: "en-IN", gender: "male", tags: ["Friendly", "Positive"] },
  { short: "en-KE-AsiliaNeural", label: "Asilia", locale: "en-KE", gender: "female", tags: ["Friendly", "Positive"] },
  { short: "en-KE-ChilembaNeural", label: "Chilemba", locale: "en-KE", gender: "male", tags: ["Friendly", "Positive"] },
  { short: "en-NG-AbeoNeural", label: "Abeo", locale: "en-NG", gender: "male", tags: ["Friendly", "Positive"] },
  { short: "en-NG-EzinneNeural", label: "Ezinne", locale: "en-NG", gender: "female", tags: ["Friendly", "Positive"] },
  { short: "en-NZ-MitchellNeural", label: "Mitchell", locale: "en-NZ", gender: "male", tags: ["Friendly", "Positive"] },
  { short: "en-NZ-MollyNeural", label: "Molly", locale: "en-NZ", gender: "female", tags: ["Friendly", "Positive"] },
  { short: "en-PH-JamesNeural", label: "James", locale: "en-PH", gender: "male", tags: ["Friendly", "Positive"] },
  { short: "en-PH-RosaNeural", label: "Rosa", locale: "en-PH", gender: "female", tags: ["Friendly", "Positive"] },
  { short: "en-SG-LunaNeural", label: "Luna", locale: "en-SG", gender: "female", tags: ["Friendly", "Positive"] },
  { short: "en-SG-WayneNeural", label: "Wayne", locale: "en-SG", gender: "male", tags: ["Friendly", "Positive"] },
  { short: "en-TZ-ElimuNeural", label: "Elimu", locale: "en-TZ", gender: "male", tags: ["Friendly", "Positive"] },
  { short: "en-TZ-ImaniNeural", label: "Imani", locale: "en-TZ", gender: "female", tags: ["Friendly", "Positive"] },
  { short: "en-ZA-LeahNeural", label: "Leah", locale: "en-ZA", gender: "female", tags: ["Friendly", "Positive"] },
  { short: "en-ZA-LukeNeural", label: "Luke", locale: "en-ZA", gender: "male", tags: ["Friendly", "Positive"] },
];

/** 校验音色名格式，同时挡掉 SSML 注入 */
export const VOICE_NAME_PATTERN = /^[A-Za-z]{2,3}-[A-Za-z]{2,4}(-[A-Za-z]+)?-[A-Za-z0-9]+Neural$/;

// =================================================================================
// 路由处理器：GET /api/v1/voices
// 公开元数据，不需要 API 密钥 —— 这样网页和外部应用都能发现可用音色。
// =================================================================================

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400",
};

export default async function onRequest(context) {
  const { request } = context;

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (request.method !== "GET") {
    return json({ error: { message: "只支持 GET 方法", type: "api_error", param: null, code: "method_not_allowed" } }, 405);
  }

  const params = new URL(request.url).searchParams;
  const locale = params.get("locale");
  const includeLegacy = params.get("include_legacy") !== "false";

  let voices = VOICES;
  if (locale) voices = voices.filter((voice) => voice.locale === locale);
  if (!includeLegacy) voices = voices.filter((voice) => !voice.legacy);

  return json({
    object: "list",
    default: DEFAULT_VOICE,
    count: voices.length,
    locales: LOCALE_LABELS,
    openai_voice_map: OPENAI_VOICE_MAP,
    data: voices,
  });
}

function json(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
      ...CORS_HEADERS,
    },
  });
}
