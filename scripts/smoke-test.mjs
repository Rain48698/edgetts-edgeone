#!/usr/bin/env node
/**
 * 冒烟测试
 *
 * 分两部分：文本流水线的单元测试（直接 import 边缘函数里的纯函数）+ HTTP 接口测试。
 * 本地跑：node scripts/smoke-test.mjs
 * 线上跑：node scripts/smoke-test.mjs https://你的域名 你的密钥
 *
 * 退出码非 0 表示有失败项。
 */
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BASE_URL = (process.argv[2] || "http://127.0.0.1:8088").replace(/\/$/, "");
const API_KEY = process.argv[3] || process.env.API_KEY || "dev-key";

const speech = await import(pathToFileURL(join(ROOT, "edge-functions/api/v1/audio/speech.js")).href);
const voicesModule = await import(pathToFileURL(join(ROOT, "edge-functions/api/v1/voices.js")).href);

let passed = 0;
const failures = [];

function check(label, condition, detail = "") {
  if (condition) {
    passed++;
    console.log(`  ✓ ${label}${detail ? `  ${detail}` : ""}`);
  } else {
    failures.push(label);
    console.log(`  ✗ ${label}${detail ? `  ${detail}` : ""}`);
  }
}

const DEFAULT_CLEANING = speech.normalizeCleaningOptions(undefined);
const clean = (text, overrides = {}) => speech.cleanText(text, { ...DEFAULT_CLEANING, ...overrides });
const chunk = (text, size) => speech.smartChunkText(speech.protectBreakTags(text).text, size);

// ---------------------------------------------------------------- 单元测试

console.log("\n文本清理：");
check("默认不删正文里的数字（「价格是 99，」）", clean("价格是 99，很便宜") === "价格是 99，很便宜", clean("价格是 99，很便宜"));
check("默认不删带括号的引用标记（因为开关默认关闭）", clean("这是结论[1]。") === "这是结论[1]。");
check("显式打开后才删 [1] / 【12】", clean("这是结论[1]和[23]。", { remove_citation_numbers: true }) === "这是结论和。");
check("移除 URL", !clean("看这里 https://example.com/a?b=1 结束").includes("example.com"));
check("移除 Markdown 链接但保留文字", clean("[点我](https://example.com)") === "点我");
check("移除 Emoji", clean("你好😀世界🎉") === "你好世界");
check("折叠空白与换行", clean("一\n\n二   三") === "一 二 三");
check("自定义关键词转义正则字符", clean("去掉(a+b)这个词", { custom_keywords: "(a+b)" }) === "去掉这个词");
check("保护 <break> 标签不被清理破坏", clean('<break time="1.5s"/>你好') === '<break time="1.5s"/>你好');

console.log("\n分块：");
const longNoPunctuation = "甲".repeat(2000);
const chunksOfLong = chunk(longNoPunctuation, 300);
check("无标点长文不再整段成块", chunksOfLong.length > 1, `${chunksOfLong.length} 块`);
check("每块长度都不超过上限", chunksOfLong.every((c) => c.length <= 300), `最长 ${Math.max(...chunksOfLong.map((c) => c.length))}`);
check("分块后内容无丢失", chunksOfLong.join("").length === 2000);
const mixed = chunk("第一句。第二句！第三句？".repeat(40), 50);
check("混合标点文本每块都在上限内", mixed.every((c) => c.length <= 50), `最长 ${Math.max(...mixed.map((c) => c.length))}`);
check("空文本返回空数组", chunk("", 300).length === 0);
check("纯标点文本分块后为空（上游对纯标点块返回空音频）", chunk("。。。！？", 300).length === 0);
check("标点夹在文本中不会被切成独立块", chunk("你好。。。世界", 300).every((c) => /[\p{L}\p{N}]/u.test(c)));

console.log("\nbreak 标签保护：");
const breakText = '第一句。<break time="1.5s"/>第二句。<break time="0.5s"/>第三句。';
const protectedText = speech.protectBreakTags(breakText);
const breakChunks = speech.smartChunkText(protectedText.text, 12);
const restored = breakChunks.map((c) => speech.restoreBreakTags(c, protectedText.tags)).join("");
check("小数停顿标签不会被点号切开", restored === breakText, restored.slice(0, 60));
check("分块时占位符不被切断", breakChunks.every((c) => !/\uE000\d*$/.test(c) && !/^\d*\uE001/.test(c)));

console.log("\nSSML 组装：");
const ssml = speech.buildSsml(speech.protectBreakTags("a<b>&c").text, {
  voice: "zh-CN-XiaoxiaoNeural",
  rate: "0",
  pitch: "0",
  style: "",
  breakTags: [],
});
check("转义 & < >", ssml.includes("a&lt;b&gt;&amp;c"));
check("不传 style 时不包 express-as", !ssml.includes("express-as"));
const ssmlStyled = speech.buildSsml("hi", { voice: "en-US-JennyNeural", rate: "0", pitch: "0", style: "cheerful", breakTags: [] });
check("传了 style 才包 express-as", ssmlStyled.includes('<mstts:express-as style="cheerful">'));
const ssmlBreak = speech.buildSsml(speech.protectBreakTags('x<break time="2s"/>y').text, {
  voice: "zh-CN-XiaoxiaoNeural",
  rate: "0",
  pitch: "0",
  style: "",
  breakTags: speech.protectBreakTags('x<break time="2s"/>y').tags,
});
check("break 标签在 SSML 里保持未转义", ssmlBreak.includes('<break time="2s"/>'));

console.log("\n语速映射（speed 是线性倍率，不能分档）：");
check("1.0 → 0%", speech.speedToRatePercent(1) === "0", speech.speedToRatePercent(1));
check("1.2 → 20%", speech.speedToRatePercent(1.2) === "20", speech.speedToRatePercent(1.2));
check("1.05 → 5%", speech.speedToRatePercent(1.05) === "5", speech.speedToRatePercent(1.05));
check("1.235 → 23.5%（0.1% 精度）", speech.speedToRatePercent(1.235) === "23.5", speech.speedToRatePercent(1.235));
check("0.25 → -75%", speech.speedToRatePercent(0.25) === "-75", speech.speedToRatePercent(0.25));
check("2.0 → 100%", speech.speedToRatePercent(2) === "100", speech.speedToRatePercent(2));

// ---------------------------------------------------------------- HTTP 接口

async function request(path, { method = "GET", key, body } = {}) {
  const headers = {};
  if (key) headers.Authorization = `Bearer ${key}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return fetch(`${BASE_URL}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

const speak = (payload, key = API_KEY) => request("/api/v1/audio/speech", { method: "POST", key, body: payload });
const isAudio = async (response) => {
  const buffer = await response.arrayBuffer();
  return { bytes: buffer.byteLength, type: response.headers.get("content-type") || "" };
};

console.log(`\nHTTP 接口（${BASE_URL}）：`);

try {
  const voicesResponse = await request("/api/v1/voices");
  const voicesPayload = await voicesResponse.json();
  check("GET /api/v1/voices 免密钥可访问", voicesResponse.status === 200, `HTTP ${voicesResponse.status}`);
  check("音色数量与目录一致", voicesPayload.count === voicesModule.VOICES.length, `${voicesPayload.count} 个`);
  check("返回了默认音色", voicesPayload.default === voicesModule.DEFAULT_VOICE, voicesPayload.default);
  const zhOnly = await (await request("/api/v1/voices?locale=zh-CN")).json();
  check("locale 过滤生效", zhOnly.data.every((v) => v.locale === "zh-CN"), `${zhOnly.count} 个 zh-CN`);
  const noLegacy = await (await request("/api/v1/voices?include_legacy=false")).json();
  check("include_legacy=false 排除旧版音色", noLegacy.data.every((v) => !v.legacy), `${noLegacy.count} 个`);

  const modelsNoKey = await request("/api/v1/models");
  const modelsWithKey = await request("/api/v1/models", { key: API_KEY });
  check("GET /api/v1/models 需要密钥", modelsNoKey.status === 401, `HTTP ${modelsNoKey.status}`);
  const modelsPayload = await modelsWithKey.json();
  check("带密钥可取模型列表", modelsWithKey.status === 200 && modelsPayload.data.length === 8, `${modelsPayload.data?.length} 个`);

  const anon = await speak({ input: "匿名档测试。" }, null);
  const anonAudio = await isAudio(anon);
  check("匿名档（不带密钥）可合成", anon.status === 200 && anonAudio.bytes > 1000, `HTTP ${anon.status} ${anonAudio.bytes}B`);

  const badKey = await speak({ input: "测试。" }, "wrong-key");
  check("错误密钥被拒绝", badKey.status === 401, `HTTP ${badKey.status}`);

  const defaultVoice = await speak({ input: "默认音色测试。" });
  check(
    "不传 voice/model 时用默认音色（原来是坏的）",
    defaultVoice.status === 200 && defaultVoice.headers.get("x-tts-voice") === voicesModule.DEFAULT_VOICE,
    `HTTP ${defaultVoice.status} voice=${defaultVoice.headers.get("x-tts-voice")}`
  );
  await defaultVoice.arrayBuffer();

  const openaiVoice = await speak({ input: "OpenAI 音色名测试。", voice: "alloy" });
  check(
    "voice='alloy' 正确映射（原来是坏的）",
    openaiVoice.status === 200 && openaiVoice.headers.get("x-tts-voice") === "zh-CN-YunyangNeural",
    `HTTP ${openaiVoice.status} voice=${openaiVoice.headers.get("x-tts-voice")}`
  );
  await openaiVoice.arrayBuffer();

  const modelVoice = await speak({ input: "模型映射测试。", model: "tts-1-nova" });
  check(
    "model='tts-1-nova' 正确映射（原来映射是死代码）",
    modelVoice.status === 200 && modelVoice.headers.get("x-tts-voice") === "zh-CN-YunxiNeural",
    `HTTP ${modelVoice.status} voice=${modelVoice.headers.get("x-tts-voice")}`
  );
  await modelVoice.arrayBuffer();

  // 音色与文本语言要匹配：英文音色读纯中文，上游会返回空音频（见下面的空音频用例）
  const rawVoice = await speak({ input: "Direct Microsoft voice name.", voice: "en-GB-RyanNeural", speed: 1.2 });
  check("直传微软音色名可用", rawVoice.status === 200, `HTTP ${rawVoice.status}`);
  await rawVoice.arrayBuffer();

  const invalidVoice = await speak({ input: "测试。", voice: "not-a-voice" });
  const invalidVoiceBody = await invalidVoice.json();
  check("非法音色名返回 400 且有提示", invalidVoice.status === 400 && invalidVoiceBody.error.message.includes("/api/v1/voices"), `HTTP ${invalidVoice.status}`);

  const injection = await speak({ input: "测试。", style: 'x"><script>' });
  check("style 注入被拒绝", injection.status === 400, `HTTP ${injection.status}`);

  const badSpeed = await speak({ input: "测试。", speed: 9 });
  check("speed 越界返回 400", badSpeed.status === 400, `HTTP ${badSpeed.status}`);
  const badPitch = await speak({ input: "测试。", pitch: 0.1 });
  check("pitch 越界返回 400", badPitch.status === 400, `HTTP ${badPitch.status}`);

  const noInput = await speak({ voice: "zh-CN-XiaoxiaoNeural" });
  check("缺少 input 返回 400", noInput.status === 400, `HTTP ${noInput.status}`);

  const badMethod = await request("/api/v1/audio/speech", { method: "GET" });
  check("GET 语音接口返回 405", badMethod.status === 405, `HTTP ${badMethod.status}`);

  const tooLong = await speak({ input: "字".repeat(2500) }, null);
  check("匿名档超字数返回 413", tooLong.status === 413, `HTTP ${tooLong.status}`);

  const punctuationOnly = await speak({ input: "。。。！？、；" });
  check("纯标点输入返回 400（不是空音频）", punctuationOnly.status === 400, `HTTP ${punctuationOnly.status}`);

  const singleChar = await speak({ input: "你" });
  check("单字输入可用", singleChar.status === 200, `HTTP ${singleChar.status}`);
  await singleChar.arrayBuffer();

  const emptyAudio = await speak({ input: "纯中文文本，用英文音色读。", voice: "en-US-JennyNeural" });
  const emptyBody = await emptyAudio.json().catch(() => ({}));
  check(
    "英文音色读中文的空音频被转成明确错误（原来是静默空响应）",
    emptyAudio.status >= 400 && String(emptyBody.error?.message).includes("音色"),
    `HTTP ${emptyAudio.status}`
  );

  // 流式：验证首字节确实早于最后一个字节（真流式），而不是攒完才发
  const streamStarted = Date.now();
  const streamResponse = await fetch(`${BASE_URL}/api/v1/audio/speech`, {
    method: "POST",
    headers: { Authorization: `Bearer ${API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ input: "这是流式测试。".repeat(120), stream: true }),
  });
  let firstChunkAt = null;
  let totalBytes = 0;
  let chunkCount = 0;
  for await (const part of streamResponse.body) {
    if (firstChunkAt === null) firstChunkAt = Date.now() - streamStarted;
    totalBytes += part.byteLength;
    chunkCount++;
  }
  const totalMs = Date.now() - streamStarted;
  check("流式请求返回音频", streamResponse.status === 200 && totalBytes > 1000, `HTTP ${streamResponse.status} ${totalBytes}B`);
  check("流式响应分多次下发", chunkCount > 1, `${chunkCount} 次`);
  check(
    "首字节明显早于结束（真流式，不是攒完再发）",
    firstChunkAt !== null && firstChunkAt < totalMs * 0.4,
    `首字节 ${firstChunkAt}ms / 总耗时 ${totalMs}ms`
  );
} catch (err) {
  failures.push(`HTTP 测试异常：${err.message}`);
  console.log(`  ✗ HTTP 测试异常：${err.message}`);
}

console.log("");
if (failures.length > 0) {
  console.error(`失败 ${failures.length} 项（通过 ${passed} 项）：\n  - ${failures.join("\n  - ")}\n`);
  process.exit(1);
}
console.log(`全部通过（${passed} 项）。\n`);
