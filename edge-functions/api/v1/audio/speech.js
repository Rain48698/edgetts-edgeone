/**
 * EdgeOne Pages Edge Function — 微软 Edge TTS 服务代理
 * POST /api/v1/audio/speech
 *
 * 兼容 OpenAI 的 /v1/audio/speech 请求体，转发到微软 Edge TTS 合成。
 *
 * 分级授权（同一个端点，靠密钥区分）：
 *   - 不带密钥：匿名档，字数/并发受限，供网页试用
 *   - 带正确密钥：完整档，可调并发与分块
 *   注意：环境变量 API_KEY 没配置时，接口完全开放（部署时务必配置）。
 *
 * 运行环境是 V8 边缘运行时（类 Cloudflare Workers），不是 Node.js：
 * 只能用 Web 标准 API，没有 fs/path/require/npm 包，也没有 Response.json()。
 */

// =================================================================================
// 配置
// =================================================================================

const DEFAULT_VOICE = "zh-CN-XiaoxiaoNeural";
/** 默认语速。1.2 换算成微软 rate 就是 +20%，比 1.0 更接近日常说话的节奏。 */
const DEFAULT_SPEED = 1.2;

/** OpenAI 音色名 → 微软音色名。必须与 api/v1/voices.js、api/v1/models.js 保持一致。
 *  导出只是为了 scripts/check-consistency.mjs 能在本地断言三处相同。 */
export const OPENAI_VOICE_MAP = {
  alloy: "zh-CN-YunyangNeural",
  echo: "zh-CN-liaoning-XiaobeiNeural",
  fable: "zh-CN-YunjianNeural",
  nova: "zh-CN-YunxiNeural",
  onyx: "zh-CN-XiaoyiNeural",
  shimmer: "zh-CN-XiaoxiaoNeural",
};

/** 音色名格式。同时挡掉 SSML 注入：非法字符一律进不来。 */
const VOICE_NAME_PATTERN = /^[A-Za-z]{2,3}-[A-Za-z]{2,4}(-[A-Za-z]+)?-[A-Za-z0-9]+Neural$/;
const STYLE_PATTERN = /^[a-z]{1,20}$/;

const OUTPUT_FORMAT = "audio-24khz-48kbitrate-mono-mp3";
const DEFAULT_CHUNK_SIZE = 300;
const MIN_CHUNK_SIZE = 100;
const MAX_CHUNK_SIZE = 1000;
/**
 * 流式模式下第一块的字符上限。
 * 首字节延迟 = 第一块的合成时间，300 字一块要等好几秒才出声；
 * 先切一小块出来，几百毫秒就能开始播放，后面的块仍按正常大小走。
 */
const STREAM_FIRST_CHUNK_CHARS = 50;
const UPSTREAM_TIMEOUT_MS = 20000;
const MAX_ATTEMPTS = 3; // 首次 + 2 次重试
const TOKEN_REFRESH_BEFORE_EXPIRY = 5 * 60;

/** 完整档（带密钥） */
const KEYED_LIMITS = {
  tier: "keyed",
  maxInputChars: 10000,
  maxChunks: 120,
  concurrency: { default: 6, min: 1, max: 8 },
  allowOverrides: true,
};

/** 匿名档（不带密钥，供网页试用） */
const ANONYMOUS_LIMITS = {
  tier: "anonymous",
  maxInputChars: 2000,
  maxChunks: 24,
  concurrency: { default: 4, min: 4, max: 4 },
  allowOverrides: false,
};

/** 是否允许不带密钥调用。想关掉公开试用，把这里改成 false 即可。 */
const ANONYMOUS_ALLOWED = true;

/** 匿名档的尽力而为限流。注意：计数在单个 isolate 内存里，多个 isolate 各自计数，
 *  只能挡住单点滥用，不是精确配额。真要精确限流需要 KV（无原子自增、最终一致 60s）。 */
const ANON_RATE_LIMIT = { windowMs: 60000, max: 20, maxBuckets: 2000 };

// =================================================================================
// 主处理器
// =================================================================================

export default async function onRequest(context) {
  const { request, env } = context;

  if (request.method === "OPTIONS") return handleOptions(request);

  const auth = resolveTier(request, env);
  if (auth.error) return auth.error;

  if (request.method !== "POST") {
    return errorResponse("只支持 POST 方法", 405, "method_not_allowed");
  }

  if (auth.tier === "anonymous" && isRateLimited(request)) {
    return errorResponse("请求过于频繁，请稍后重试；带上 API Key 可解除此限制", 429, "rate_limit_exceeded");
  }

  try {
    return await handleSpeech(request, auth.tier === "keyed" ? KEYED_LIMITS : ANONYMOUS_LIMITS);
  } catch (err) {
    // 只记录到日志，不把堆栈回传给调用方
    console.error(JSON.stringify({ event: "tts_unhandled", message: String(err && err.message), stack: String(err && err.stack) }));
    return errorResponse("服务器内部错误，请稍后重试", 500, "internal_server_error");
  }
}

// =================================================================================
// 鉴权与限流
// =================================================================================

/** 定长时间比较，避免用响应时间侧信道猜密钥 */
function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * 判定调用方档位。
 * 没配 API_KEY → 全功能开放（部署时必须配置，否则接口等于公开）
 * 带正确密钥 → 完整档；带了但错误 → 401（不静默降级）
 * 没带密钥 → 匿名档（若开关关闭则 401）
 */
function resolveTier(request, env) {
  const configuredKey = env && env.API_KEY;
  const header = request.headers.get("authorization");
  const provided = header && header.startsWith("Bearer ") ? header.slice(7) : null;

  if (!configuredKey) return { tier: "keyed" };
  if (provided && safeEqual(provided, configuredKey)) return { tier: "keyed" };
  if (provided) {
    return { error: errorResponse("API 密钥无效", 401, "invalid_api_key") };
  }
  if (!ANONYMOUS_ALLOWED) {
    return { error: errorResponse("需要 API 密钥：请在 Authorization 头里带上 Bearer <key>", 401, "missing_api_key") };
  }
  return { tier: "anonymous" };
}

const anonBuckets = new Map();

function clientIp(request) {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return request.headers.get("x-real-ip") || request.headers.get("cf-connecting-ip") || "unknown";
}

function isRateLimited(request) {
  const now = Date.now();
  const key = clientIp(request);
  let bucket = anonBuckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    bucket = { count: 0, resetAt: now + ANON_RATE_LIMIT.windowMs };
    if (anonBuckets.size >= ANON_RATE_LIMIT.maxBuckets) anonBuckets.clear();
    anonBuckets.set(key, bucket);
  }
  bucket.count += 1;
  return bucket.count > ANON_RATE_LIMIT.max;
}

// =================================================================================
// 请求处理
// =================================================================================

async function handleSpeech(request, limits) {
  let body;
  try {
    body = await request.json();
  } catch (err) {
    return errorResponse(`请求体不是合法 JSON：${err.message}`, 400, "invalid_request_error");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return errorResponse("请求体必须是一个 JSON 对象", 400, "invalid_request_error");
  }

  const parsed = parseParams(body, limits);
  if (parsed.error) return parsed.error;
  const params = parsed.params;

  const cleaned = cleanText(params.input, params.cleaningOptions);
  if (!cleaned.trim()) {
    return errorResponse("清理后文本为空，没有可合成的内容", 400, "invalid_request_error");
  }
  if (cleaned.length > limits.maxInputChars) {
    return errorResponse(
      `文本过长：清理后 ${cleaned.length} 字，当前档位上限 ${limits.maxInputChars} 字`,
      413,
      "input_too_long"
    );
  }

  const baseChunks = smartChunkText(cleaned, params.chunkSize);
  if (baseChunks.length === 0) {
    return errorResponse("清理后文本为空，没有可合成的内容", 400, "invalid_request_error");
  }
  const chunks = params.stream ? withFastFirstChunk(baseChunks, STREAM_FIRST_CHUNK_CHARS) : baseChunks;
  if (chunks.length > limits.maxChunks) {
    return errorResponse(
      `文本需要切成 ${chunks.length} 段，超过当前档位上限 ${limits.maxChunks} 段，请把文本拆成多次请求`,
      413,
      "too_many_chunks"
    );
  }

  const startedAt = Date.now();
  const synthesizeOptions = {
    voice: params.voice,
    rate: params.rate,
    pitch: params.pitchPercent,
    style: params.style,
    breakTags: params.breakTags,
    concurrency: params.concurrency,
    tier: limits.tier,
    inputChars: cleaned.length,
    chunks: chunks.length,
    startedAt,
    stream: params.stream,
  };

  return params.stream
    ? await streamAudio(chunks, synthesizeOptions)
    : await collectAudio(chunks, synthesizeOptions);
}

/** 校验并归一化请求参数 */
function parseParams(body, limits) {
  const fail = (message, code = "invalid_request_error", status = 400) => ({
    error: errorResponse(message, status, code),
  });

  if (typeof body.input !== "string") {
    return fail("'input' 是必需参数，且必须是字符串");
  }

  const model = typeof body.model === "string" ? body.model : "tts-1";
  const voice = resolveVoice(body.voice, model);
  if (voice.error) return fail(voice.error);

  const speed = body.speed === undefined ? DEFAULT_SPEED : Number(body.speed);
  if (!Number.isFinite(speed) || speed < 0.25 || speed > 2.0) {
    return fail("'speed' 必须是 0.25 到 2.0 之间的数字");
  }

  const pitch = body.pitch === undefined ? 1.0 : Number(body.pitch);
  if (!Number.isFinite(pitch) || pitch < 0.5 || pitch > 1.5) {
    return fail("'pitch' 必须是 0.5 到 1.5 之间的数字");
  }

  const style = body.style === undefined || body.style === null ? "" : String(body.style);
  if (style && !STYLE_PATTERN.test(style)) {
    return fail("'style' 只能是小写字母（如 newscast、cheerful）");
  }

  // 分块大小和并发都属于服务端负载参数：匿名档忽略调用方传值，用档位自带的
  const requestedChunkSize = limits.allowOverrides ? toInteger(body.chunk_size, DEFAULT_CHUNK_SIZE) : DEFAULT_CHUNK_SIZE;
  const chunkSize = clamp(requestedChunkSize, MIN_CHUNK_SIZE, MAX_CHUNK_SIZE);
  const concurrency = limits.allowOverrides
    ? clamp(toInteger(body.concurrency, limits.concurrency.default), limits.concurrency.min, limits.concurrency.max)
    : limits.concurrency.default;

  // <break> 标签先抽成占位符，避免被文本清理和分块破坏（例如 time="1.5s" 里的点号）
  const protectedInput = protectBreakTags(body.input);

  return {
    params: {
      input: protectedInput.text,
      breakTags: protectedInput.tags,
      voice: voice.short,
      speed,
      pitch,
      // SSML 用的是相对百分比：语速 1.0 → "0%"，1.2 → "20%"
      rate: speedToRatePercent(speed),
      pitchPercent: String(Math.round((pitch - 1) * 100)),
      style,
      stream: body.stream === true,
      chunkSize,
      concurrency,
      cleaningOptions: normalizeCleaningOptions(body.cleaning_options),
    },
  };
}

/**
 * 语速倍数 → SSML prosody 的 rate 百分比。
 * OpenAI 的 speed 本来就是线性倍率，这里直接 (speed - 1) × 100 换算，不做分档、不查表。
 * 上游接受小数百分比（实测 rate="12.34%" 正常），所以保留到 0.1%，比取整成 1% 一档更贴近调用方的取值。
 * 带 export 是为了让 scripts/smoke-test.mjs 能断言映射是线性的。
 */
export function speedToRatePercent(speed) {
  return String(Math.round((speed - 1) * 1000) / 10);
}

/**
 * 解析音色：微软音色名 > OpenAI 音色名 > model 里的 tts-1-<name> > 默认音色
 * 不设白名单，这样上游新增音色不用改代码；传错名字上游会明确报错，不会静默替换。
 */
function resolveVoice(rawVoice, model) {
  if (rawVoice !== undefined && rawVoice !== null && rawVoice !== "") {
    if (typeof rawVoice !== "string") return { error: "'voice' 必须是字符串" };
    if (VOICE_NAME_PATTERN.test(rawVoice)) return { short: rawVoice };

    const mapped = OPENAI_VOICE_MAP[rawVoice.toLowerCase()];
    if (mapped) return { short: mapped };

    return {
      error:
        `无法识别的音色 "${rawVoice}"。可以直接传微软音色名（如 zh-CN-XiaoxiaoNeural），` +
        `也可以传 OpenAI 音色名（${Object.keys(OPENAI_VOICE_MAP).join(" / ")}）。` +
        `完整音色清单见 GET /api/v1/voices`,
    };
  }

  if (typeof model === "string" && model.startsWith("tts-1-")) {
    const suffix = model.slice("tts-1-".length);
    if (VOICE_NAME_PATTERN.test(suffix)) return { short: suffix };
    const mapped = OPENAI_VOICE_MAP[suffix.toLowerCase()];
    if (mapped) return { short: mapped };
  }

  return { short: DEFAULT_VOICE };
}

/** 归一化清理选项。带 export 是为了让本地单测能验证默认值（scripts/smoke-test.mjs）。 */
export function normalizeCleaningOptions(raw) {
  const options = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const flag = (name, fallback) => (typeof options[name] === "boolean" ? options[name] : fallback);
  return {
    remove_markdown: flag("remove_markdown", true),
    remove_emoji: flag("remove_emoji", true),
    remove_urls: flag("remove_urls", true),
    remove_line_breaks: flag("remove_line_breaks", true),
    // 默认关闭：这个开关的误伤率高于收益（会吃掉正文里的数字），需要时显式打开
    remove_citation_numbers: flag("remove_citation_numbers", false),
    custom_keywords: typeof options.custom_keywords === "string" ? options.custom_keywords : "",
  };
}

// =================================================================================
// 音频生成
// =================================================================================

/** 非流式：全部合成完再一次返回 */
async function collectAudio(chunks, options) {
  const buffers = [];
  try {
    for (let i = 0; i < chunks.length; i += options.concurrency) {
      const batch = chunks.slice(i, i + options.concurrency);
      const batchBuffers = await Promise.all(batch.map((chunk) => synthesize(chunk, options)));
      buffers.push(...batchBuffers);
    }
  } catch (err) {
    return upstreamErrorResponse(err, options);
  }

  const total = buffers.reduce((sum, buf) => sum + buf.byteLength, 0);
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const buf of buffers) {
    merged.set(new Uint8Array(buf), offset);
    offset += buf.byteLength;
  }

  log("tts_done", options, { bytes: total });
  return new Response(merged, {
    headers: {
      "Content-Type": "audio/mpeg",
      "Content-Length": String(total),
      "Cache-Control": "no-store",
      ...audioMetaHeaders(options),
      ...makeCORSHeaders(),
    },
  });
}

/**
 * 流式：先合成第一段再返回响应（这样首段失败还能正常返回错误状态码），
 * 其余分段由 ReadableStream 的 pull 驱动 —— 客户端边读边合成，天然有背压，
 * 不需要 waitUntil 保活。
 */
async function streamAudio(chunks, options) {
  let first;
  try {
    first = await synthesize(chunks[0], options);
  } catch (err) {
    return upstreamErrorResponse(err, options);
  }

  let index = 1;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(first));
    },
    async pull(controller) {
      if (index >= chunks.length) {
        log("tts_done", options, { streamed: true });
        controller.close();
        return;
      }
      const batch = chunks.slice(index, index + options.concurrency);
      index += batch.length;
      try {
        const buffers = await Promise.all(batch.map((chunk) => synthesize(chunk, options)));
        for (const buf of buffers) controller.enqueue(new Uint8Array(buf));
      } catch (err) {
        // 响应头已经发出去了，只能中断流；错误会体现在客户端收到的截断音频上
        console.error(JSON.stringify({ event: "tts_stream_failed", message: String(err && err.message), sent: index }));
        controller.error(err);
      }
    },
  });

  return new Response(body, {
    headers: {
      "Content-Type": "audio/mpeg",
      "Cache-Control": "no-store",
      ...audioMetaHeaders(options),
      ...makeCORSHeaders(),
    },
  });
}

function audioMetaHeaders(options) {
  return {
    "x-tts-voice": options.voice,
    "x-tts-chunks": String(options.chunks),
    "x-tts-tier": options.tier,
  };
}

function upstreamErrorResponse(err, options) {
  const status = err instanceof UpstreamError ? err.status : 500;
  console.error(
    JSON.stringify({ event: "tts_failed", status, message: String(err && err.message), voice: options.voice, chunks: options.chunks })
  );
  if (status >= 500) {
    return errorResponse(err.message || "上游合成失败，请稍后重试", status, "tts_generation_error");
  }
  return errorResponse(err.message || "请求被上游拒绝", status, "invalid_request_error");
}

class UpstreamError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/** 合成单个文本块，带超时与有限重试 */
async function synthesize(text, options) {
  const ssml = buildSsml(text, options);
  let forceTokenRefresh = false;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const endpoint = await getEndpoint(forceTokenRefresh);
    forceTokenRefresh = false;

    const url = `https://${endpoint.r}.tts.speech.microsoft.com/cognitiveservices/v1`;
    let response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: endpoint.t,
          "Content-Type": "application/ssml+xml",
          "User-Agent": "okhttp/4.5.0",
          "X-Microsoft-OutputFormat": OUTPUT_FORMAT,
        },
        body: ssml,
        signal: timeoutSignal(UPSTREAM_TIMEOUT_MS),
      });
    } catch (err) {
      if (attempt === MAX_ATTEMPTS - 1) {
        throw new UpstreamError(`连接微软语音服务失败：${err.message}`, 504);
      }
      await backoff(attempt);
      continue;
    }

    if (response.ok) {
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength > 0) return buffer;
      // 200 但空音频。实测两种成因：音色与文本语言不匹配（英文音色读纯中文），
      // 以及上游临时限流。前者重试无用但便宜，后者需要多等一会儿，所以退避时间长一些。
      console.log(
        JSON.stringify({
          event: "empty_audio",
          attempt: attempt + 1,
          voice: options.voice,
          textLength: text.length,
          ssmlLength: ssml.length,
          status: response.status,
        })
      );
      if (attempt === MAX_ATTEMPTS - 1) {
        throw new UpstreamError(
          "微软返回了空音频。常见原因是音色与文本语言不匹配（例如用英文音色朗读纯中文），也可能是上游临时限流；请更换音色或稍后重试",
          502
        );
      }
      await sleep(500 * 2 ** attempt + Math.floor(Math.random() * 300));
      continue;
    }

    if (response.status === 401 || response.status === 403) {
      if (attempt < MAX_ATTEMPTS - 1) {
        forceTokenRefresh = true;
        await backoff(attempt);
        continue;
      }
      throw new UpstreamError("微软语音服务拒绝了鉴权，可能是临时令牌失效，请重试", 502);
    }

    if (response.status === 429 || response.status >= 500) {
      if (attempt < MAX_ATTEMPTS - 1) {
        await backoff(attempt);
        continue;
      }
      throw new UpstreamError(`微软语音服务暂时不可用（HTTP ${response.status}），请稍后重试`, 502);
    }

    const detail = (await response.text()).slice(0, 300);
    throw new UpstreamError(`微软语音服务拒绝了请求（HTTP ${response.status}）：${detail}`, 400);
  }

  throw new UpstreamError("合成失败", 502);
}

function timeoutSignal(ms) {
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    return AbortSignal.timeout(ms);
  }
  const controller = new AbortController();
  setTimeout(() => controller.abort(new Error("timeout")), ms);
  return controller.signal;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 指数退避 + 抖动，避免上游抖动时所有分块同时重试 */
const backoff = (attempt) => sleep(300 * 3 ** attempt + Math.floor(Math.random() * 200));

function log(event, options, extra = {}) {
  console.log(
    JSON.stringify({
      event,
      tier: options.tier,
      voice: options.voice,
      chars: options.inputChars,
      chunks: options.chunks,
      stream: options.stream,
      ms: Date.now() - options.startedAt,
      ...extra,
    })
  );
}

// =================================================================================
// 端点与令牌
// =================================================================================

const SIGN_KEY = "oik6PdDdMnOXemTbwvMn9de/h9lFnfBaCWbGMMZqqoSaQaqUOqjVGm5NqsmjcBI1x+sS9ugjB55HEJWRiFXYFw==";

let cachedEndpoint = null;
let refreshing = null;

/**
 * 取微软端点与临时令牌，带缓存。
 * 刷新用模块级 Promise 去重：令牌过期瞬间的并发请求只会触发一次刷新，不会惊群。
 */
async function getEndpoint(forceRefresh = false) {
  const now = Date.now() / 1000;
  if (!forceRefresh && cachedEndpoint && now < cachedEndpoint.expiredAt - TOKEN_REFRESH_BEFORE_EXPIRY) {
    return cachedEndpoint;
  }
  if (!refreshing) {
    refreshing = fetchEndpoint()
      .then((endpoint) => {
        cachedEndpoint = endpoint;
        return endpoint;
      })
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
}

async function fetchEndpoint() {
  const endpointUrl = "https://dev.microsofttranslator.com/apps/endpoint?api-version=1.0";
  const response = await fetch(endpointUrl, {
    method: "POST",
    headers: {
      "Accept-Language": "zh-Hans",
      "X-ClientVersion": "4.0.530a 5fe1dc6c",
      "X-UserId": "0f04d16a175c411e",
      "X-HomeGeographicRegion": "zh-Hans-CN",
      "X-ClientTraceId": randomId(),
      "X-MT-Signature": await sign(endpointUrl),
      "User-Agent": "okhttp/4.5.0",
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": "0",
      "Accept-Encoding": "gzip",
    },
  });

  if (!response.ok) {
    const detail = (await response.text()).slice(0, 200);
    throw new UpstreamError(`获取微软语音端点失败（HTTP ${response.status}）：${detail}`, 502);
  }

  const data = await response.json();
  if (!data || typeof data.t !== "string" || typeof data.r !== "string") {
    throw new UpstreamError("微软语音端点返回了预期之外的数据", 502);
  }

  let expiredAt = Date.now() / 1000 + 9 * 60;
  try {
    const payload = JSON.parse(decodeBase64(data.t.split(".")[1]));
    if (typeof payload.exp === "number") expiredAt = payload.exp;
  } catch (err) {
    // 解不出过期时间就用保守的 9 分钟，不影响功能
  }

  return { r: data.r, t: data.t, expiredAt };
}

/** 生成微软翻译 App 的签名头 */
async function sign(urlStr) {
  const encodedUrl = encodeURIComponent(urlStr.split("://")[1]);
  const id = randomId();
  const formattedDate = new Date().toUTCString().replace(/GMT/, "").trim() + " GMT";
  const bytesToSign = `MSTranslatorAndroidApp${encodedUrl}${formattedDate}${id}`.toLowerCase();
  const key = await base64ToBytes(SIGN_KEY);
  const signature = await hmacSha256(key, bytesToSign);
  return `MSTranslatorAndroidApp::${bytesToBase64(signature)}::${formattedDate}::${id}`;
}

async function hmacSha256(key, data) {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    key,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(data));
  return new Uint8Array(signature);
}

function randomId() {
  try {
    return crypto.randomUUID().replace(/-/g, "");
  } catch (err) {
    return Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  }
}

/** 环境不一定有 atob/btoa，这里保留手写兜底，别当成冗余代码删掉 */
async function base64ToBytes(base64) {
  if (typeof atob === "function") {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(base64, "base64"));
  throw new Error("当前环境不支持 base64 解码");
}

function bytesToBase64(bytes) {
  if (typeof btoa === "function") {
    let binary = "";
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  }
  if (typeof Buffer !== "undefined") return Buffer.from(bytes).toString("base64");
  throw new Error("当前环境不支持 base64 编码");
}

function decodeBase64(base64) {
  const normalized = base64.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  if (typeof atob === "function") return atob(padded);
  if (typeof Buffer !== "undefined") return Buffer.from(padded, "base64").toString("utf-8");
  throw new Error("当前环境不支持 base64 解码");
}

// =================================================================================
// 文本处理
//
// 下面这几个纯函数带 export，是为了让 scripts/smoke-test.mjs 能对文本流水线做单元测试
// （分块、清理、break 标签保护是历史 bug 的高发区）。边缘函数本身只用 default export。
// =================================================================================

const BREAK_TAG_PATTERN = /<break\s+time="[^"]*"\s*\/?>|<break\s*\/?>/gi;
const PLACEHOLDER_PATTERN = /\uE000(\d+)\uE001/g;
const PLACEHOLDER_TOKEN_PATTERN = /^\uE000\d+\uE001$/;
/** 分块分隔符。占位符也算一种分隔符，这样它会被单独切成一个 token，不会被从中间切开。 */
const SENTENCE_SPLIT_PATTERN = /(\uE000\d+\uE001|[.?!,;:\n。？！，；：\r]+)/g;

/** 块里有没有可发音的内容（字母/数字/汉字等）。实测纯标点/空白的块，上游会返回 200 空音频。 */
const SPEAKABLE_PATTERN = /[\p{L}\p{N}]/u;
const hasSpeakableContent = (chunk) => SPEAKABLE_PATTERN.test(chunk);

/**
 * 把 <break> 标签换成占位符。
 * 必须在文本清理和分块之前做：`<break time="1.5s"/>` 里的点号会被当成句子分隔符切开，
 * 清理阶段也会破坏标签内容。占位符用私用区字符，既不是空白也不是标点。
 */
export function protectBreakTags(text) {
  const tags = [];
  const protectedText = text.replace(BREAK_TAG_PATTERN, (match) => {
    tags.push(match);
    return `\uE000${tags.length - 1}\uE001`;
  });
  return { text: protectedText, tags };
}

export function restoreBreakTags(text, tags) {
  if (!tags || tags.length === 0) return text;
  return text.replace(PLACEHOLDER_PATTERN, (match, index) => tags[Number(index)] ?? "");
}

/**
 * 多阶段文本清理。
 * 只对「保护过 break 标签」的文本调用。
 */
export function cleanText(text, options) {
  let result = text;

  // Markdown 先处理：链接要先把 [文字](url) 收敛成「文字」，再交给下面的裸 URL 清理
  if (options.remove_markdown) {
    result = result
      .replace(/!\[.*?\]\(.*?\)/g, "")
      .replace(/\[(.*?)\]\(.*?\)/g, "$1")
      .replace(/(\*\*|__)(.*?)\1/g, "$2")
      .replace(/(\*|_)(.*?)\1/g, "$2")
      .replace(/`{1,3}(.*?)`{1,3}/g, "$1")
      .replace(/#{1,6}\s/g, "");
  }

  if (options.remove_urls) {
    // 只删 URL 本体，把紧跟在后面的标点留下。
    // 直接用 /https?:\/\/\S+/ 会连右括号一起吃掉，把 [文字](url) 变成 "[文字]("
    result = result.replace(/https?:\/\/\S+/g, (match) => {
      const trailing = /[)\]}>»"',.;:!?，。、；：！？）】》]+$/.exec(match);
      return trailing ? trailing[0] : "";
    });
  }

  if (options.custom_keywords) {
    const keywords = options.custom_keywords
      .split(",")
      .map((keyword) => keyword.trim())
      .filter(Boolean);
    if (keywords.length > 0) {
      const escaped = keywords.map((keyword) => keyword.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&"));
      result = result.replace(new RegExp(escaped.join("|"), "g"), "");
    }
  }

  if (options.remove_emoji) {
    result = result.replace(/\p{Extended_Pictographic}/gu, "").replace(/[\uFE0F\u200D]/g, "");
  }

  if (options.remove_citation_numbers) {
    // 只删带括号的引用标记（[1]、【12】）。
    // 不要用「空格+数字+标点」那种写法，那会把「价格是 99，」里的 99 一起吃掉。
    result = result.replace(/[[【]\s*\d{1,3}\s*[\]】]/g, "");
  }

  if (options.remove_line_breaks) {
    result = result.replace(/\s+/g, " ");
  }

  return result.trim();
}

/**
 * 智能分块：优先在句子边界切，保证每块长度都不超过 maxLength。
 * 之前的实现遇到没有标点的长文本会整段当成一块（上万字），必然被上游拒绝。
 * 只含标点/空白的块会被丢掉 —— 上游对这类块返回 200 空音频，留着只会误报失败。
 */
export function smartChunkText(text, maxLength) {
  const chunks = [];
  let current = "";
  const flush = () => {
    const trimmed = current.trim();
    if (trimmed) chunks.push(trimmed);
    current = "";
  };

  for (const token of text.split(SENTENCE_SPLIT_PATTERN)) {
    if (!token) continue;

    // 占位符是原子单位：放不下就另起一块，绝不允许被切开
    if (PLACEHOLDER_TOKEN_PATTERN.test(token)) {
      if (current.length + token.length > maxLength) flush();
      current += token;
      continue;
    }

    let rest = token;

    while (rest.length > 0) {
      const room = maxLength - current.length;
      if (rest.length <= room) {
        current += rest;
        break;
      }
      if (room > 0) {
        // 有空间但装不下整段：尽量切在空格上，找不到合适边界就硬切
        const head = rest.slice(0, room);
        const boundary = Math.max(head.lastIndexOf(" "), head.lastIndexOf("\u3000"));
        const cut = boundary >= room * 0.5 ? boundary + 1 : room;
        current += rest.slice(0, cut);
        rest = rest.slice(cut);
      }
      flush();
    }
  }
  flush();

  return chunks.filter(hasSpeakableContent);
}

/**
 * 流式模式专用：把第一块再切细，让首字节尽快到达。
 * 首字节延迟由「第一块的合成耗时」决定，所以第一块越小出声越快；
 * 只切第一块，后续分块保持原大小，不会明显增加子请求数。
 */
function withFastFirstChunk(chunks, firstChunkChars) {
  if (chunks.length === 0 || chunks[0].length <= firstChunkChars) return chunks;
  const pieces = smartChunkText(chunks[0], firstChunkChars);
  return [...pieces, ...chunks.slice(1)];
}

// =================================================================================
// SSML 与响应
// =================================================================================

function escapeXml(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * 组装 SSML。
 * 顺序很关键：先转义（占位符不受影响）再还原 <break>，反过来会把停顿标签转义成字面文本念出来。
 * style 只在显式传了才包 express-as —— 不是所有音色都支持风格，无条件包会直接 400。
 */
export function buildSsml(textWithPlaceholders, options) {
  const text = restoreBreakTags(escapeXml(textWithPlaceholders), options.breakTags);
  const prosody = `<prosody rate="${options.rate}%" pitch="${options.pitch}%">${text}</prosody>`;
  const body = options.style ? `<mstts:express-as style="${options.style}">${prosody}</mstts:express-as>` : prosody;

  return (
    `<speak xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="http://www.w3.org/2001/mstts" ` +
    `version="1.0" xml:lang="en-US"><voice name="${options.voice}">${body}</voice></speak>`
  );
}

function handleOptions(request) {
  return new Response(null, {
    status: 204,
    headers: makeCORSHeaders(request.headers.get("Access-Control-Request-Headers")),
  });
}

function makeCORSHeaders(extraHeaders = "Content-Type, Authorization") {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": extraHeaders,
    "Access-Control-Expose-Headers": "x-tts-voice, x-tts-chunks, x-tts-tier",
    "Access-Control-Max-Age": "86400",
  };
}

function errorResponse(message, status, code, type = "api_error") {
  return new Response(JSON.stringify({ error: { message, type, param: null, code } }), {
    status,
    headers: { "Content-Type": "application/json", ...makeCORSHeaders() },
  });
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function toInteger(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number) : fallback;
}
