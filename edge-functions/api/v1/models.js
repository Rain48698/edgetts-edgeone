/**
 * EdgeOne Pages Edge Function — GET /api/v1/models
 *
 * 返回 OpenAI 风格的模型列表。这里的 "tts-1-<name>" 不是真的模型，
 * 而是「用 OpenAI 音色名指定音色」的语法糖，与 api/v1/audio/speech.js 的解析规则对应。
 *
 * 注意：本文件里的 OPENAI_VOICE_MAP 必须与 api/v1/audio/speech.js 和 api/v1/voices.js 保持一致。
 * 边缘函数不做跨文件 import（平台是否打包相对导入没有文档保证），三处各留一份，
 * 由 scripts/check-consistency.mjs 在本地断言它们相同。
 */

/** 导出只是为了 scripts/check-consistency.mjs 能在本地断言三处相同 */
export const OPENAI_VOICE_MAP = {
  alloy: "zh-CN-YunyangNeural",
  echo: "zh-CN-liaoning-XiaobeiNeural",
  fable: "zh-CN-YunjianNeural",
  nova: "zh-CN-YunxiNeural",
  onyx: "zh-CN-XiaoyiNeural",
  shimmer: "zh-CN-XiaoxiaoNeural",
};

/** 固定时间戳（2025-01-01T00:00:00Z）。用 Date.now() 会让每次请求的返回值都变。 */
const CREATED = 1735689600;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400",
};

export default async function onRequest(context) {
  const { request, env } = context;

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const configuredKey = env && env.API_KEY;
  if (configuredKey) {
    const header = request.headers.get("authorization");
    const provided = header && header.startsWith("Bearer ") ? header.slice(7) : null;
    if (!provided || !safeEqual(provided, configuredKey)) {
      return errorResponse("API 密钥无效", 401, "invalid_api_key");
    }
  }

  if (request.method !== "GET") {
    return errorResponse("只支持 GET 方法", 405, "method_not_allowed");
  }

  const models = [
    { id: "tts-1", object: "model", created: CREATED, owned_by: "openai" },
    { id: "tts-1-hd", object: "model", created: CREATED, owned_by: "openai" },
    ...Object.entries(OPENAI_VOICE_MAP).map(([name, voice]) => ({
      id: `tts-1-${name}`,
      object: "model",
      created: CREATED,
      owned_by: "openai",
      // 额外信息：这个「模型」实际指向哪个微软音色，方便调用方排查
      voice,
    })),
  ];

  return new Response(JSON.stringify({ object: "list", data: models }), {
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS },
  });
}

/** 定长时间比较，避免用响应时间侧信道猜密钥 */
function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function errorResponse(message, status, code, type = "api_error") {
  return new Response(JSON.stringify({ error: { message, type, param: null, code } }), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS },
  });
}
