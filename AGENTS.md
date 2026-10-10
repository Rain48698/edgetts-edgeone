# AGENTS.md — edgetts-edgeone

## 项目定位

把微软 Edge TTS 封装成 **OpenAI 兼容**的 `/api/v1/audio/speech`，部署在 **EdgeOne Pages**。
零依赖、零构建：静态前端（3 个文件）+ `edge-functions/` 下的 V8 边缘函数，直接托管源码。

## 目录与路由

| 路径 | 说明 |
| --- | --- |
| `edge-functions/api/v1/audio/speech.js` | 核心接口 `POST /api/v1/audio/speech`。鉴权、参数校验、文本清理、分块、SSML、流式、重试全在这一个文件里 |
| `edge-functions/api/v1/voices.js` | `GET /api/v1/voices`，音色目录。**由脚本生成，不要手工编辑** |
| `edge-functions/api/v1/models.js` | `GET /api/v1/models`，模型列表（需密钥） |
| `index.html` / `styles.css` / `app.js` | 前端，原生 JS 零依赖，不引任何 CDN |
| `scripts/dev-server.mjs` | 本地开发服务器，把 `edge-functions/` 按文件路由挂起来 |
| `scripts/smoke-test.mjs` | 48 项冒烟测试（纯函数单测 + HTTP 接口测试） |
| `scripts/check-consistency.mjs` | 断言三处 `OPENAI_VOICE_MAP` 一致、音色目录合法 |
| `scripts/gen-voices.mjs` | 音色目录生成器（拉上游 + 逐个实测 + 写文件） |

路由是文件路径映射：`edge-functions/<path>.js` → `/<path>`。新增接口 = 新增文件。

## 常用命令

没有 `package.json`、没有构建、没有 lint。不要为了「规范化」引入它们。

```bash
node scripts/dev-server.mjs        # 本地起服务（http://127.0.0.1:8088，默认密钥 dev-key）
node scripts/check-consistency.mjs # 改完映射表/音色目录必跑
node scripts/smoke-test.mjs        # 改完后端必跑
node scripts/gen-voices.mjs        # 音色有变动时重跑（会发 89 次真实合成请求）
```

本地联调**不需要** EdgeOne 账号，也不要用 `edgeone makers dev`（带 `-n` 会在用户账号里建项目）。

## 运行时约束（改代码前必读）

边缘函数跑在 **V8（类 Cloudflare Workers）**，不是 Node.js：

- 只能用 Web 标准 API。**没有** `fs` / `path` / `require` / npm 包。
- **`Response.json()` 不存在**，必须 `new Response(JSON.stringify(data), {...})`。
- 环境变量走 `context.env`（不是 `process.env`）。
- 平台硬限制：**CPU 200ms / 次**、请求体 1MB、代码包 5MB。
  **「出站子请求数上限」和「执行时长上限」官方文档没有数字** —— 长文本的真实天花板只能部署后实测。
- `atob` / `btoa` / `Buffer` / `crypto.randomUUID` 都有多重兜底分支，是刻意的跨环境兼容，**别当冗余删掉**。

## 改动时容易踩的坑

1. **不做跨文件 import**。平台是否打包相对导入没有文档保证，一旦不支持就是全站 500。
   代价是 `OPENAI_VOICE_MAP` 在 `speech.js` / `models.js` / `voices.js` 里各有一份，
   改一处必须改三处，靠 `check-consistency.mjs` 兜底。
2. **`voices.js` 是生成物**。改音色要改 `gen-voices.mjs`（上游音色自动拉取，旧版音色清单写在脚本里），
   然后重跑。直接手改会被下次生成覆盖。
3. **`<break>` 标签必须在清理和分块之前抽成占位符**（`protectBreakTags`）。
   `<break time="1.5s"/>` 里的点号会被当成句子分隔符切开，清理阶段也会破坏标签内容。
   SSML 组装顺序同理：**先转义、再还原 break 标签**，反过来会把标签转义成字面文本念出来。
4. **`speed` / `pitch` 要转成百分比字符串**再进 SSML（`1.0 → "0%"`）。
   漏了这步 SSML 里会出现 `rate="undefined%"`，上游一律 400。
5. **分块有三个不变量**：每块长度 ≤ `chunk_size`；占位符是原子单位、绝不能被切开；
   **只含标点/空白的块要丢掉**（上游对这类块返回 200 + 空音频）。
6. **流式第一块要切小**（`STREAM_FIRST_CHUNK_CHARS`）。首字节延迟 = 第一块的合成耗时，
   300 字一块要等好几秒才出声。
7. **流式用 `ReadableStream` 的 pull 驱动**，不要用「`await` 完再返回 `Response`」的写法
   （那样等于没流式），也不需要 `waitUntil` 保活。
8. **前端流式的 `addSourceBuffer` 必须在 `try` 里**。不支持的浏览器（Firefox/Safari）会抛错，
   异常逃逸会让 Promise 永不 settle、界面永久卡死。不支持时降级为标准模式。
9. **前端不引任何 CDN**。CDN 在国内超时会让整页空白（带 `v-cloak` 的元素全部隐藏），
   所有依赖必须是仓库内的静态文件。

## 前端布局

- **≥760px 双栏**：左栏文本、右栏设置（音色 / 语速音调并排 / 文本清理），操作区与播放器横跨整行，
  两个折叠区块并排（≥1000px）；**展开的区块独占整行**（`.extras:has(.disclosure[open])`——
  代码块在 470px 的窄栏里会被折得没法读）。**<760px 单列堆叠。**
- 这个断点同时决定音色面板的形态：`app.js` 的 `positionSheet()` 用
  `matchMedia('(min-width: 760px)')` 判断——宽屏是锚定触发器的弹层，窄屏是 CSS 底部抽屉。
  **改 CSS 断点必须同步改这里**，否则弹层会定位错乱。
- 状态提示是 `position: fixed` 的浮层（桌面右下角、窄屏底部通栏），**不占布局高度** ——
  这样提示出现/消失不会顶动页面（布局跳动本身就是要避免的）。
- 音色列表按语言分组，组标题 `position: sticky` 吸顶。**每组必须包在 `.voice-group` 里**：
  如果标题直接是 `.voice-list` 的子元素，多个标题会同时吸在顶部互相重叠。
- 音色筛选（语言 / 性别）是分段控件，选中指示片只改 `transform: translateX(n * 100%)`，
  靠三个分段等宽实现；改成分段不等宽就得同时改指示片的定位方式。
- 桌面端的目标是整页一屏装下（含播放器）。加内容时留意页面总高，
  `.status` 不要改回文档流内的块级元素。
- 代码块结构是 `.code-block > .code-bar + pre.code`，复制按钮靠 `[data-copy]` 事件委托认领，
  复制的是 `code.textContent`（含真实换行）。`pre.code` 用 `white-space: pre-wrap` 折行而非横向滚动——
  窄屏只有 320px，横向滚动条会让人读不下去。

## 前端动效规范

界面按 Apple 流体界面标准做，改样式时守住这几条（`review-animations` 的 block 清单）：

- 只动 `transform` / `opacity` / `clip-path`；手风琴的 `grid-template-rows` 是唯一例外（200ms）
- 缓动只用 `--ease-out` / `--ease-in-out` / `--ease-drawer` 三个 token，**UI 里绝不出现 `ease-in`**
- 所有 UI 动画 < 300ms（移动端抽屉 400ms 是上限内的例外）
- 禁止 `transition: all`；禁止 `scale(0)`（入场从 `scale(0.96)` 起）
- 锚定触发器的弹层，`transform-origin` 由 JS 算到触发器上（移动端抽屉除外）
- hover 动效一律包在 `@media (hover: hover) and (pointer: fine)` 里
- 反复触发的动效（状态条、播放器）用 transition + `@starting-style`，不用 `@keyframes`
- 必须有 `prefers-reduced-motion`（降级为 crossfade，保留 opacity、去掉位移）
  和 `prefers-reduced-transparency`（半透明材质变实底）分支

## 已知的上游行为（实测）

- 普通英文音色朗读纯中文 → 上游返回 **200 + 空音频**（不报错）。服务端转成 502 明确错误，前端提前拦截。
  带 `Multilingual` 标签的音色和 `ja-JP-*` 音色可以读中文。
- 只含标点/空白的文本块 → 200 + 空音频。
- 上游对**不存在的音色名会返回 400**，不会静默替换成默认音色 —— 所以接口不设音色白名单是安全的，
  上游新增音色无需改代码即可用。
- 音色目录的消费者列表**不完整**：有 28 个旧版音色已从列表移除但仍能合成（目录里标了 `legacy: true`），
  也有列表外的音色能正常用。

## 相关文档

- `readme.md` — 部署步骤、API 参数表、真实限制、接口行为与已知坑
- EdgeOne Pages 文档：https://pages.edgeone.ai/document/importing-a-git-repository
