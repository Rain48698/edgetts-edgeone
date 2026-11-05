# Edge TTS · EdgeOne Pages 代理服务

把微软 Edge 的语音合成能力，封装成一个 **OpenAI 兼容**的 HTTP 接口，部署在 **EdgeOne Pages** 上。
零依赖、零构建：一个静态前端 + 三个边缘函数，直接托管源码即可。

- **89 个中英文音色**：14 个中文（含东北官话、陕西官话、粤语、台湾）+ 47 个英语（美/英/澳/加/印/新/南非…）+ 28 个旧版音色
- **支持流式参数**：`stream: true` 时服务端边生成边写流，第一块单独切小以尽快出声
  （注意：实测 EdgeOne 的边缘层会缓冲响应体，流式在线上反而不占优势，见「真实限制」）
- **OpenAI 兼容**：`/v1/audio/speech` 的请求体格式，支持 `alloy` / `nova` / `shimmer` 等音色名
- **分级授权**：网页免密钥可用（限 2000 字），带密钥解锁完整档（10000 字、可调并发）

---

## 🚀 一键部署

[![使用 EdgeOne Makers 部署（国际站）](https://cdnstatic.tencentcs.com/edgeone/pages/deploy.svg)](https://edgeone.ai/pages/new?repository-url=https%3A%2F%2Fgithub.com%2FRain48698%2Fedgetts-edgeone&env=API_KEY&env-description=%E6%9C%8D%E5%8A%A1%E7%AB%AF%E9%89%B4%E6%9D%83%E5%AF%86%E9%92%A5%EF%BC%8C%E5%BF%85%E9%A1%BB%E8%AE%BE%E7%BD%AE%EF%BC%9B%E4%B8%8D%E8%AE%BE%E7%BD%AE%E5%88%99%E6%8E%A5%E5%8F%A3%E5%AE%8C%E5%85%A8%E5%BC%80%E6%94%BE%EF%BC%8C%E4%BB%BB%E4%BD%95%E4%BA%BA%E9%83%BD%E8%83%BD%E6%B6%88%E8%80%97%E4%BD%A0%E7%9A%84%E9%A2%9D%E5%BA%A6)
[![使用 EdgeOne Makers 部署（中国站）](https://cdnstatic.tencentcs.com/edgeone/pages/deploy.svg)](https://console.cloud.tencent.com/edgeone/makers/new?repository-url=https%3A%2F%2Fgithub.com%2FRain48698%2Fedgetts-edgeone&env=API_KEY&env-description=%E6%9C%8D%E5%8A%A1%E7%AB%AF%E9%89%B4%E6%9D%83%E5%AF%86%E9%92%A5%EF%BC%8C%E5%BF%85%E9%A1%BB%E8%AE%BE%E7%BD%AE%EF%BC%9B%E4%B8%8D%E8%AE%BE%E7%BD%AE%E5%88%99%E6%8E%A5%E5%8F%A3%E5%AE%8C%E5%85%A8%E5%BC%80%E6%94%BE%EF%BC%8C%E4%BB%BB%E4%BD%95%E4%BA%BA%E9%83%BD%E8%83%BD%E6%B6%88%E8%80%97%E4%BD%A0%E7%9A%84%E9%A2%9D%E5%BA%A6)

左边按钮走国际站，右边走中国站（腾讯云控制台）。两个都会把你的仓库预先填成部署源，
构建命令和输出目录留空即可 —— 本项目没有构建步骤。

> ⚠️ **部署时务必填写环境变量 `API_KEY`**（服务端鉴权密钥）。不填的话接口完全开放，
> 任何人都能白嫖你的服务、消耗你的额度。

---

## 目录结构

```
edge-functions/api/
  v1/audio/speech.js   POST /api/v1/audio/speech   语音合成（核心）
  v1/voices.js         GET  /api/v1/voices         音色目录（免密钥，由脚本生成）
  v1/models.js         GET  /api/v1/models         模型列表（需密钥）
index.html             前端页面
styles.css             前端样式
app.js                 前端逻辑（原生 JS，零依赖）
scripts/
  dev-server.mjs       本地开发服务器（不碰 EdgeOne 账号）
  smoke-test.mjs       冒烟测试（本地/线上都能跑）
  check-consistency.mjs 一致性检查
  gen-voices.mjs       音色目录生成器
```

路由是文件路径映射：`edge-functions/<path>.js` → `/<path>`。新增接口就是新增文件。

---

## 部署到 EdgeOne Pages

点[上面的一键部署按钮](#-一键部署)最省事。手动部署的步骤：

1. 把代码推到 Git 仓库，在 EdgeOne Pages 控制台「从 Git 仓库导入」
2. 构建设置：**构建命令留空**、**输出目录留空或填 `.`**（没有构建步骤）
3. **务必配置环境变量 `API_KEY`**（生产环境）。不配置的话接口完全开放，任何人都能用你的额度
4. 部署完成后访问域名即可

> ⚠️ EdgeOne Pages 的默认预览域名在国内访问可能受限。要稳定提供给国内用户，需要绑定自定义域名，
> 而域名用于国内加速需要完成 **ICP 备案**。

部署后建议跑一遍冒烟测试确认线上行为：

```bash
node scripts/smoke-test.mjs https://你的域名 你的密钥
```

---

## API

### 认证

两种档位，同一个端点，靠请求头区分：

| 档位 | 请求头 | 单次上限 | 其他限制 |
| --- | --- | --- | --- |
| 匿名 | 不传 `Authorization` | 2000 字 | 并发与分块由服务端固定 |
| 完整 | `Authorization: Bearer <API_KEY>` | 10000 字 | 可调 `concurrency` / `chunk_size` |

想关掉匿名档（只允许带密钥调用），把 `edge-functions/api/v1/audio/speech.js` 里的
`ANONYMOUS_ALLOWED` 改成 `false` 重新部署即可。

### POST /api/v1/audio/speech

| 参数 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `input` | string | **必需** | 要合成的文本 |
| `voice` | string | `zh-CN-XiaoxiaoNeural` | 微软音色名，或 OpenAI 音色名 |
| `model` | string | `tts-1` | 也可以写成 `tts-1-alloy` 这种形式来指定音色 |
| `speed` | number | `1.2` | 语速，0.25–2.0，越界返回 400。按倍数线性换算成 SSML 的 `rate`，不做分档 |
| `pitch` | number | `1.0` | 音调，0.5–1.5，越界返回 400 |
| `style` | string | 无 | 语音风格（如 `newscast`）。**不传就不加风格包装**，因为不是所有音色都支持 |
| `stream` | boolean | `false` | 是否流式返回 |
| `concurrency` | number | `6` | 并发合成数，1–8（仅完整档可调） |
| `chunk_size` | number | `300` | 分块字符数，100–1000（仅完整档可调） |
| `cleaning_options` | object | 见下 | 文本清理开关 |

> `speed` 是线性倍率，直接换算成 `rate = (speed − 1) × 100%`，精度 0.1%
> （`speed: 1.235` → `rate="23.5%"`）。没有分段映射，也没有取整成 1%/5% 一档的台阶；
> 网页滑块同样按 0.01 步进。

`cleaning_options` 默认值：

```json
{
  "remove_markdown": true,
  "remove_emoji": true,
  "remove_urls": true,
  "remove_line_breaks": true,
  "remove_citation_numbers": false,
  "custom_keywords": ""
}
```

> `remove_citation_numbers` 默认**关闭**。它只删带括号的引用标记（`[1]`、`【12】`）；
> 早先的实现用的是「空格+数字+标点」，会把「价格是 99，」里的数字一起吃掉，已修正。

**示例**

```bash
curl --location 'https://你的域名/api/v1/audio/speech' \
  --header 'Authorization: Bearer 你的密钥' \
  --header 'Content-Type: application/json' \
  --data '{
    "input": "你好，这是一个流式请求。",
    "voice": "zh-CN-XiaoxiaoNeural",
    "speed": 1.1,
    "stream": true
  }' \
  --output speech.mp3
```

响应头里会带上实际使用的音色与分块数，便于排查：

```
x-tts-voice: zh-CN-XiaoxiaoNeural
x-tts-chunks: 3
x-tts-tier: keyed
```

### GET /api/v1/voices

免密钥。返回音色目录（含中文显示名、语言、性别、性格标签、是否旧版），支持两个查询参数：

- `?locale=zh-CN` 只看某个语言
- `?include_legacy=false` 排除旧版音色

### GET /api/v1/models

需要密钥。返回 `tts-1`、`tts-1-hd` 和 6 个 `tts-1-<音色名>`，后者是「用 OpenAI 音色名指定音色」的语法糖。

### OpenAI 音色名映射

| OpenAI 名 | 实际音色 |
| --- | --- |
| `alloy` | zh-CN-YunyangNeural（云扬） |
| `echo` | zh-CN-liaoning-XiaobeiNeural（晓北） |
| `fable` | zh-CN-YunjianNeural（云健） |
| `nova` | zh-CN-YunxiNeural（云希） |
| `onyx` | zh-CN-XiaoyiNeural（晓伊） |
| `shimmer` | zh-CN-XiaoxiaoNeural（晓晓） |

映射表在 `speech.js`、`models.js`、`voices.js` 三处各有一份（边缘函数不做跨文件 import），
改一处必须改三处，`node scripts/check-consistency.mjs` 会断言它们一致。

---

## 本地开发

不需要 EdgeOne 账号，也不需要用 `edgeone makers dev`：

```bash
node scripts/dev-server.mjs            # http://127.0.0.1:8088
node scripts/dev-server.mjs --port 9000
API_KEY=mykey node scripts/dev-server.mjs
```

它把 `edge-functions/` 按文件路由挂起来，同时托管静态文件；改完边缘函数会自动热重载。
默认密钥是 `dev-key`，不带密钥的请求走匿名档。

```bash
node scripts/check-consistency.mjs     # 三处映射是否一致、音色目录是否合法
node scripts/smoke-test.mjs            # 48 项冒烟测试（文本流水线单测 + 接口测试）
node scripts/gen-voices.mjs            # 重新生成音色目录（会逐个实测，约 1 分钟）
node scripts/gen-voices.mjs --no-test  # 只改标签/排序时用，跳过实测
```

`gen-voices.mjs` 会拉取上游在册音色，与脚本里维护的「旧版音色」清单合并，
**逐个发一次真实合成请求验证**，然后把可用的写进 `voices.js`。上游增删音色时重跑即可。

---

## 真实限制（重要）

| 项 | 值 | 来源 |
| --- | --- | --- |
| 边缘函数 CPU 时间 | 200ms / 次 | EdgeOne 文档 |
| 请求体 | 1MB | EdgeOne 文档 |
| 代码包 | 5MB | EdgeOne 文档 |
| 单次文本上限 | 10000 字（完整档）/ 2000 字（匿名档） | 本项目的服务端硬校验 |
| 单次分块上限 | 120 块 | 本项目的服务端硬校验 |

> ⚠️ **EdgeOne 的「出站子请求数量上限」和「单次执行时长上限」在官方文档里没有数字。**
> 每个文本块 = 1 个出站子请求，所以长文本会同时逼近这两个未知上限。
> `MAX_INPUT_CHARS` 和 `MAX_CHUNKS` 取的是保守值，**部署后请用真实长文本实测**，
> 再把这两个常量调到实测安全的水平。

其他已知行为：

- **音色与文本语言要匹配**：普通英文音色朗读纯中文，上游会返回 200 + 空音频。
  服务端会把这种情况转成明确的 502 错误，前端也会提前拦截并提示。
  带「多语言」标签的音色（`*MultilingualNeural`）中英文都能读。
- **纯标点文本**（如 `。。。`）没有可发音内容，会返回 400。
- 文本里的 `<break time="1.5s"/>` 停顿标签会被保护，不会被清理或分块破坏。

### 流式在 EdgeOne 上不占优势（实测数据）

服务端的流式实现是真的：本地直连实测 840 字文本首字节 **365ms**、总耗时 1673ms。

但**部署到 EdgeOne 之后，边缘层会缓冲响应体** —— 响应头约 500ms 就返回了，
音频数据却要等到接近生成结束才下发，客户端往往是一次性收到一整批。
对线上实例做配对测量（同一段 840 字文本、各 3 轮、交替顺序消除偏差）：

| 模式 | 首次出声（平均） | 全部完成（平均） |
| --- | --- | --- |
| 标准 `stream: false` | **1074ms** | 1770ms |
| 流式 `stream: true` | 1853ms | 2239ms |

所以在 EdgeOne Pages 上**标准模式更快**，网页上的「流式播放」按钮并没有速度优势
（它仍然能正常工作，只是白等）。流式参数保留着，换到会正常下发的平台就能用上。
如果想让线上也快，可选的排查方向是：去掉响应上的 `Cache-Control: no-store` 试试
CDN 的缓冲策略是否变化，或换用会边生成边转发的部署方式。

---

## 接口行为与已知坑

几处容易踩的地方，接进来之前先看一眼：

| 项 | 说明 |
| --- | --- |
| 音色解析顺序 | 微软音色名 → OpenAI 音色名 → `tts-1-<名>` → 默认音色（`zh-CN-XiaoxiaoNeural`）。四种写法都能用；传了无法识别的名字会返回 400，并在提示里给出可用音色清单 |
| 流式 | `stream: true` 时服务端先返回响应头再边生成边写流，第一块会单独切小。但 EdgeOne 的边缘层会缓冲响应体，线上**标准模式反而更快**，见下文 |
| 参数校验 | `speed` / `pitch` 越界、非法音色名、`style` 注入都返回 400，不会被透传给上游 |
| 错误响应 | 只返回结构化的错误信息，不含服务端堆栈 |
| 引用数字清理 | `remove_citation_numbers` 默认关闭；只删带括号的 `[1]` 这类标记，不会动正文里的数字 |
| 前端 | 不依赖任何 CDN；流式播放不支持的浏览器会自动降级为标准模式，不会卡住界面 |

