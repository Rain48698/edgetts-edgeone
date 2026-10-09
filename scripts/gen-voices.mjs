#!/usr/bin/env node
/**
 * 音色目录生成器
 *
 * 拉取微软上游在册音色 → 与「旧版音色」清单合并 → 逐个发一次真实合成请求验证
 * → 把通过验证的音色写成 edge-functions/api/v1/voices.js
 *
 * 上游会增删音色，音色失效或新增时重跑本脚本即可。
 *
 *   node scripts/gen-voices.mjs            生成
 *   node scripts/gen-voices.mjs --dry-run  只打印结果，不写文件
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_FILE = join(ROOT, "edge-functions", "api", "v1", "voices.js");
const DRY_RUN = process.argv.includes("--dry-run");
const SKIP_TEST = process.argv.includes("--no-test");

const SIGN_KEY = "oik6PdDdMnOXemTbwvMn9de/h9lFnfBaCWbGMMZqqoSaQaqUOqjVGm5NqsmjcBI1x+sS9ugjB55HEJWRiFXYFw==";
const DEFAULT_VOICE = "zh-CN-XiaoxiaoNeural";
const TRUSTED_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
const VOICE_LIST_URL = `https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/voices/list?trustedclienttoken=${TRUSTED_TOKEN}`;
const OUTPUT_FORMAT = "audio-24khz-48kbitrate-mono-mp3";

/**
 * 旧版音色：已从上游消费者列表移除，但仍能合成。
 * 没有官方元数据，显示名和性别是人工整理的。
 */
const LEGACY_VOICES = [
  ["zh-CN-XiaochenNeural", "晓辰", "female"],
  ["zh-CN-XiaohanNeural", "晓涵", "female"],
  ["zh-CN-XiaomengNeural", "晓梦", "female"],
  ["zh-CN-XiaomoNeural", "晓墨", "female"],
  ["zh-CN-XiaoqiuNeural", "晓秋", "female"],
  ["zh-CN-XiaoruiNeural", "晓睿", "female"],
  ["zh-CN-XiaoshuangNeural", "晓双", "female"],
  ["zh-CN-XiaoxuanNeural", "晓萱", "female"],
  ["zh-CN-XiaoyanNeural", "晓颜", "female"],
  ["zh-CN-XiaoyouNeural", "晓悠", "female"],
  ["zh-CN-XiaozhenNeural", "晓甄", "female"],
  ["zh-CN-YunfengNeural", "云枫", "male"],
  ["zh-CN-YunhaoNeural", "云皓", "male"],
  ["zh-CN-YunyeNeural", "云野", "male"],
  ["zh-CN-YunzeNeural", "云泽", "male"],
  ["en-US-DavisNeural", "Davis", "male"],
  ["en-US-AmberNeural", "Amber", "female"],
  ["en-US-AshleyNeural", "Ashley", "female"],
  ["en-US-BrandonNeural", "Brandon", "male"],
  ["en-US-CoraNeural", "Cora", "female"],
  ["en-US-ElizabethNeural", "Elizabeth", "female"],
  ["en-US-JacobNeural", "Jacob", "male"],
  ["en-US-JaneNeural", "Jane", "female"],
  ["en-US-JasonNeural", "Jason", "male"],
  ["en-US-MonicaNeural", "Monica", "female"],
  ["en-US-NancyNeural", "Nancy", "female"],
  ["en-US-SaraNeural", "Sara", "female"],
  ["en-US-TonyNeural", "Tony", "male"],
];

/**
 * 上游音色名 → 中文显示名。
 * 中文音色用中文名展示更自然；表里没有的一律回落到上游音色名本身（英文音色保持原名）。
 */
const PERSONA_ZH = {
  Xiaoxiao: "晓晓",
  Xiaoyi: "晓伊",
  Yunjian: "云健",
  Yunxi: "云希",
  Yunxia: "云夏",
  Yunyang: "云扬",
  Xiaobei: "晓北",
  Xiaoni: "晓妮",
  HiuGaai: "曉佳",
  HiuMaan: "曉曼",
  WanLung: "雲龍",
  HsiaoChen: "曉臻",
  YunJhe: "雲哲",
  HsiaoYu: "曉雨",
};

const LOCALE_LABELS = {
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

const TEST_TEXT = {
  zh: "你好，这是一段用于验证音色的测试语音。",
  en: "Hello, this is a test of this voice.",
};

const uuid = () => crypto.randomUUID().replace(/-/g, "");

async function sign(urlStr) {
  const encodedUrl = encodeURIComponent(urlStr.split("://")[1]);
  const uuidStr = uuid();
  const formattedDate = new Date().toUTCString().replace(/GMT/, "").trim() + " GMT";
  const bytesToSign = `MSTranslatorAndroidApp${encodedUrl}${formattedDate}${uuidStr}`.toLowerCase();
  const key = await crypto.subtle.importKey(
    "raw",
    new Uint8Array(Buffer.from(SIGN_KEY, "base64")),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(bytesToSign)));
  return `MSTranslatorAndroidApp::${Buffer.from(sig).toString("base64")}::${formattedDate}::${uuidStr}`;
}

async function getEndpoint() {
  const url = "https://dev.microsofttranslator.com/apps/endpoint?api-version=1.0";
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Accept-Language": "zh-Hans",
      "X-ClientVersion": "4.0.530a 5fe1dc6c",
      "X-UserId": "0f04d16a175c411e",
      "X-HomeGeographicRegion": "zh-Hans-CN",
      "X-ClientTraceId": uuid(),
      "X-MT-Signature": await sign(url),
      "User-Agent": "okhttp/4.5.0",
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": "0",
      "Accept-Encoding": "gzip",
    },
  });
  if (!res.ok) throw new Error(`取端点失败 HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

const buildSsml = (text, voice) =>
  `<speak xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="http://www.w3.org/2001/mstts" version="1.0" xml:lang="en-US">` +
  `<voice name="${voice}"><prosody rate="0%" pitch="0%">${text}</prosody></voice></speak>`;

/** 发一次真实合成请求，判断音色是否可用 */
async function testVoice(endpoint, shortName) {
  const text = TEST_TEXT[shortName.startsWith("zh") ? "zh" : "en"];
  const res = await fetch(`https://${endpoint.r}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: "POST",
    headers: {
      Authorization: endpoint.t,
      "Content-Type": "application/ssml+xml",
      "User-Agent": "okhttp/4.5.0",
      "X-Microsoft-OutputFormat": OUTPUT_FORMAT,
    },
    body: buildSsml(text, shortName),
  });
  const bytes = (await res.arrayBuffer()).byteLength;
  return { ok: res.ok && bytes > 0, status: res.status, bytes };
}

/** 把上游 FriendlyName 里的音色名抠出来：Microsoft Xiaoxiao Online (Natural) - Chinese (Mainland) → Xiaoxiao */
function personaFromFriendlyName(friendlyName, shortName) {
  const m = /^Microsoft\s+(.+?)\s+Online/.exec(friendlyName || "");
  if (m) return m[1];
  return shortName.split("-").pop().replace(/Neural$/, "");
}

function buildCatalogEntry(upstreamVoice) {
  const persona = personaFromFriendlyName(upstreamVoice.FriendlyName, upstreamVoice.ShortName);
  const base = persona.replace(/Multilingual$/, "");
  const tags = [...(upstreamVoice.VoiceTag?.VoicePersonalities || [])];
  if (/Multilingual$/.test(persona)) tags.unshift("Multilingual");
  return {
    short: upstreamVoice.ShortName,
    label: PERSONA_ZH[base] || base,
    locale: upstreamVoice.Locale,
    gender: upstreamVoice.Gender === "Male" ? "male" : "female",
    tags,
    legacy: false,
  };
}

async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await fn(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

// ---------------------------------------------------------------- main

console.log("→ 拉取上游音色列表…");
const endpoint = await getEndpoint();
const listRes = await fetch(VOICE_LIST_URL, {
  headers: { Authorization: `Bearer ${endpoint.t}`, "User-Agent": "okhttp/4.5.0" },
});
if (!listRes.ok) throw new Error(`音色列表 HTTP ${listRes.status}`);
const upstream = await listRes.json();
console.log(`  上游共 ${upstream.length} 个音色`);

const upstreamByShort = new Map(upstream.map((v) => [v.ShortName, v]));
const candidates = [
  ...upstream.filter((v) => /^(zh|en)-/.test(v.Locale)).map(buildCatalogEntry),
  ...LEGACY_VOICES.filter(([short]) => !upstreamByShort.has(short)).map(([short, label, gender]) => ({
    short,
    label,
    locale: short.split("-").slice(0, 2).join("-"),
    gender,
    tags: [],
    legacy: true,
  })),
];
console.log(`  中英文候选 ${candidates.length} 个（在册 ${candidates.filter((v) => !v.legacy).length} + 旧版 ${candidates.filter((v) => v.legacy).length}）`);

console.log(
  SKIP_TEST ? "→ 跳过实测（--no-test），直接沿用候选清单" : "→ 逐个实测合成（失败会重试一次）…"
);
const tested = SKIP_TEST
  ? candidates.map((voice) => ({ ...voice, verified: true }))
  : await mapWithConcurrency(candidates, 6, async (voice) => {
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const result = await testVoice(endpoint, voice.short);
          if (result.ok) {
            process.stdout.write(".");
            return { ...voice, verified: true };
          }
          if (attempt === 2) {
            console.log(`\n  ✗ ${voice.short}  HTTP ${result.status} / ${result.bytes}B`);
            return { ...voice, verified: false, reason: `HTTP ${result.status} ${result.bytes}B` };
          }
        } catch (err) {
          if (attempt === 2) {
            console.log(`\n  ✗ ${voice.short}  ${err.message}`);
            return { ...voice, verified: false, reason: err.message };
          }
        }
        await new Promise((r) => setTimeout(r, 800));
      }
    });
if (!SKIP_TEST) console.log("");

const usable = tested.filter((v) => v.verified);
const dead = tested.filter((v) => !v.verified);
const localeOrder = Object.keys(LOCALE_LABELS);
usable.sort((a, b) => {
  const byLocale = localeOrder.indexOf(a.locale) - localeOrder.indexOf(b.locale);
  if (byLocale !== 0) return byLocale;
  if (a.short === DEFAULT_VOICE) return -1; // 默认音色永远排在本组第一位
  if (b.short === DEFAULT_VOICE) return 1;
  if (a.legacy !== b.legacy) return a.legacy ? 1 : -1;
  return a.label.localeCompare(b.label, "en");
});

console.log(`→ 可用 ${usable.length} 个，不可用 ${dead.length} 个`);
for (const v of dead) console.log(`  不可用：${v.short}  (${v.reason})`);
const usedLocales = localeOrder.filter((loc) => usable.some((v) => v.locale === loc));

const serialize = (voice) => {
  const parts = [
    `short: ${JSON.stringify(voice.short)}`,
    `label: ${JSON.stringify(voice.label)}`,
    `locale: ${JSON.stringify(voice.locale)}`,
    `gender: ${JSON.stringify(voice.gender)}`,
    `tags: [${voice.tags.map((t) => JSON.stringify(t)).join(", ")}]`,
  ];
  if (voice.legacy) parts.push("legacy: true");
  return `  { ${parts.join(", ")} },`;
};

const file = `/**
 * 音色目录
 *
 * 本文件由 scripts/gen-voices.mjs 生成，不要手工编辑 —— 改音色请改脚本后重跑：
 *   node scripts/gen-voices.mjs
 *
 * 生成时间：${new Date().toISOString().slice(0, 10)}
 * 上游在册：${usable.filter((v) => !v.legacy).length} 个   旧版实测可用：${usable.filter((v) => v.legacy).length} 个
 *
 * legacy: true 的音色已从上游消费者列表移除，但实测仍能合成；微软随时可能真的关掉它们。
 */

export const DEFAULT_VOICE = ${JSON.stringify(DEFAULT_VOICE)};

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
${usedLocales.map((loc) => `  ${JSON.stringify(loc)}: ${JSON.stringify(LOCALE_LABELS[loc])},`).join("\n")}
};

export const VOICES = [
${usable.map(serialize).join("\n")}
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
`;

if (DRY_RUN) {
  console.log("\n--dry-run，未写文件。预览：\n");
  console.log(file.slice(0, 1200) + "\n…");
} else {
  writeFileSync(OUT_FILE, file, "utf8");
  console.log(`→ 已写入 ${OUT_FILE}`);
}
