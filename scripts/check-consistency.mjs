#!/usr/bin/env node
/**
 * 一致性检查
 *
 * 边缘函数之间不做跨文件 import（平台是否打包相对导入没有文档保证），
 * 所以音色映射表在三个文件里各有一份。本脚本把它们真的 import 进来逐一比对，
 * 防止再次出现「/v1/models 报的音色和 /v1/audio/speech 实际用的不是一回事」这种漂移。
 *
 *   node scripts/check-consistency.mjs
 *
 * 退出码非 0 表示检查失败。
 */
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const load = (relativePath) => import(pathToFileURL(join(ROOT, relativePath)).href);

const [voices, speech, models] = await Promise.all([
  load("edge-functions/api/v1/voices.js"),
  load("edge-functions/api/v1/audio/speech.js"),
  load("edge-functions/api/v1/models.js"),
]);

const failures = [];
const check = (label, condition, detail = "") => {
  console.log(`${condition ? "  ✓" : "  ✗"} ${label}${detail ? `  ${detail}` : ""}`);
  if (!condition) failures.push(label);
};

console.log("\n音色目录：");
check("音色数量 > 0", voices.VOICES.length > 0, `${voices.VOICES.length} 个`);
check(
  "音色名无重复",
  new Set(voices.VOICES.map((voice) => voice.short)).size === voices.VOICES.length
);
check(
  "默认音色存在于目录中",
  voices.VOICES.some((voice) => voice.short === voices.DEFAULT_VOICE),
  voices.DEFAULT_VOICE
);
check(
  "所有音色名都符合 VOICE_NAME_PATTERN",
  voices.VOICES.every((voice) => voices.VOICE_NAME_PATTERN.test(voice.short)),
  voices.VOICES.filter((voice) => !voices.VOICE_NAME_PATTERN.test(voice.short))
    .map((voice) => voice.short)
    .join(" ")
);
check(
  "所有音色的 locale 都在 LOCALE_LABELS 里",
  voices.VOICES.every((voice) => voices.LOCALE_LABELS[voice.locale]),
  [...new Set(voices.VOICES.map((voice) => voice.locale))]
    .filter((locale) => !voices.LOCALE_LABELS[locale])
    .join(" ")
);
check(
  "每个 locale 都有音色",
  Object.keys(voices.LOCALE_LABELS).every((locale) => voices.VOICES.some((voice) => voice.locale === locale)),
  Object.keys(voices.LOCALE_LABELS)
    .filter((locale) => !voices.VOICES.some((voice) => voice.locale === locale))
    .join(" ")
);

console.log("\n三处 OPENAI_VOICE_MAP 是否一致：");
const maps = { "api/v1/voices.js": voices.OPENAI_VOICE_MAP, "api/v1/audio/speech.js": speech.OPENAI_VOICE_MAP, "api/v1/models.js": models.OPENAI_VOICE_MAP };
const serialize = (map) => JSON.stringify(Object.entries(map).sort());
const reference = serialize(voices.OPENAI_VOICE_MAP);
for (const [name, map] of Object.entries(maps)) {
  check(`${name} 与 voices.js 相同`, serialize(map) === reference);
}
check("映射目标音色都在目录中", Object.values(voices.OPENAI_VOICE_MAP).every((short) => voices.VOICES.some((voice) => voice.short === short)));

console.log("\n路由处理器：");
for (const [name, module] of Object.entries({ "voices.js": voices, "audio/speech.js": speech, "models.js": models })) {
  check(`${name} 导出了 onRequest`, typeof module.default === "function");
}

console.log("");
if (failures.length > 0) {
  console.error(`检查失败：${failures.length} 项 —— ${failures.join("；")}\n`);
  process.exit(1);
}
console.log("全部通过。\n");
