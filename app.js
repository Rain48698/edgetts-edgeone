/**
 * Edge TTS 前端
 *
 * 零依赖原生 JS。功能：音色选择（89 个，可搜索分组）、语速/音调、文本清理、
 * 标准与流式两种生成方式、自定义播放器。
 *
 * 流式播放走 MediaSource（只有 Chromium 系支持 audio/mpeg），
 * 不支持的浏览器自动降级为标准模式，不会让界面卡在禁用态。
 */

// ================================================================ 状态

const STORAGE_KEY = 'tts.form.v3';
/**
 * 已保存表单的版本号。默认值变化时 +1，让旧存档里那个值不再沿用
 * （v2：语速默认值从 1.0 改成 1.2，老访客存的 1.0 要让位给新默认）。
 */
const SETTINGS_VERSION = 2;

const state = {
  voices: [],
  localeLabels: {},
  defaultVoice: '',
  voice: '',
  voicesReady: false,
  generating: false,
  audioUrl: null,
  downloadUrl: null,
  seeking: false,
  rafId: 0,
};

const el = {};
for (const id of [
  'text', 'char-count', 'clear', 'pause', 'insert-pause', 'voice-trigger', 'voice-label', 'voice-meta',
  'voice-total', 'speed', 'speed-value', 'pitch', 'pitch-value', 'cleaning', 'cleaning-panel',
  'clean-markdown', 'clean-emoji', 'clean-urls', 'clean-breaks', 'clean-citations', 'clean-keywords',
  'generate', 'generate-stream', 'status', 'player', 'play-toggle', 'progress', 'progress-fill',
  'progress-knob', 'time-current', 'time-total', 'download', 'audio', 'base-url', 'api-key',
  'voice-overlay', 'voice-sheet', 'voice-list', 'voice-search', 'voice-close', 'voice-empty',
  'filter-lang', 'filter-gender',
]) {
  el[id.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = document.getElementById(id);
}

/** 音色面板的筛选条件：语言与性别 */
const filters = { lang: 'all', gender: 'all' };

/** 清理选项名 → 中文标签，用于状态提示 */
const CLEANING_INPUTS = {
  'clean-markdown': 'remove_markdown',
  'clean-emoji': 'remove_emoji',
  'clean-urls': 'remove_urls',
  'clean-breaks': 'remove_line_breaks',
  'clean-citations': 'remove_citation_numbers',
};

/** 上游性格标签 → 中文 */
const TAG_LABELS = {
  Multilingual: '多语言', Warm: '温暖', Lively: '活泼', Sunshine: '阳光', Cute: '可爱',
  Passion: '激情', Professional: '专业', Reliable: '可靠', Friendly: '亲和', Positive: '积极',
  Expressive: '表现力强', Caring: '体贴', Pleasant: '悦耳', Cheerful: '明快', Clear: '清晰',
  Conversational: '口语化', Confident: '自信', Authentic: '真实', Honest: '真诚',
  Approachable: '亲切', Casual: '随意', Sincere: '诚恳', Authority: '权威', Rational: '理性',
  Considerate: '周到', Comfort: '抚慰', Humorous: '幽默', Bright: '明亮',
};

const tagLabel = (tag) => TAG_LABELS[tag] || tag;

// ================================================================ 工具

const $ = (id) => document.getElementById(id);

function apiBase() {
  const configured = el.baseUrl.value.trim().replace(/\/+$/, '');
  return configured || '';
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '--:--';
  const total = Math.floor(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function status(message, tone = 'info') {
  el.status.textContent = message;
  el.status.dataset.tone = tone;
  el.status.hidden = false;
}

function hideStatus() {
  el.status.hidden = true;
}

/** 把服务端返回的错误 JSON 转成一句人话 */
async function readError(response) {
  try {
    const payload = await response.json();
    if (payload?.error?.message) return payload.error.message;
  } catch (err) {
    /* 不是 JSON，走下面的兜底 */
  }
  return `请求失败（HTTP ${response.status}）`;
}

// ================================================================ 表单持久化

function loadForm() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  } catch (err) {
    saved = {};
  }

  if (typeof saved.text === 'string') el.text.value = saved.text;
  if (saved.settingsVersion === SETTINGS_VERSION && Number.isFinite(saved.speed)) el.speed.value = String(saved.speed);
  if (Number.isFinite(saved.pitch)) el.pitch.value = String(saved.pitch);
  if (Number.isFinite(saved.pause)) el.pause.value = String(saved.pause);
  if (typeof saved.baseUrl === 'string') el.baseUrl.value = saved.baseUrl;
  if (typeof saved.apiKey === 'string') el.apiKey.value = saved.apiKey;
  if (saved.cleaning) {
    for (const [inputId, option] of Object.entries(CLEANING_INPUTS)) {
      if (typeof saved.cleaning[option] === 'boolean') $(inputId).checked = saved.cleaning[option];
    }
    if (typeof saved.cleaning.custom_keywords === 'string') el.cleanKeywords.value = saved.cleaning.custom_keywords;
  }
  if (typeof saved.voice === 'string') state.voice = saved.voice;

  if (!el.text.value) el.text.value = '把微软 Edge 的语音合成能力，封装成一个 OpenAI 兼容的接口。';
}

function saveForm() {
  const cleaning = { custom_keywords: el.cleanKeywords.value };
  for (const [inputId, option] of Object.entries(CLEANING_INPUTS)) cleaning[option] = $(inputId).checked;

  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        settingsVersion: SETTINGS_VERSION,
        text: el.text.value,
        speed: Number(el.speed.value),
        pitch: Number(el.pitch.value),
        pause: Number(el.pause.value),
        baseUrl: el.baseUrl.value,
        apiKey: el.apiKey.value,
        voice: state.voice,
        cleaning,
      })
    );
  } catch (err) {
    /* 隐私模式下 localStorage 可能不可用，忽略 */
  }
}

function cleaningOptions() {
  const options = { custom_keywords: el.cleanKeywords.value };
  for (const [inputId, option] of Object.entries(CLEANING_INPUTS)) options[option] = $(inputId).checked;
  return options;
}

/** 填了密钥走完整档（10000 字），否则匿名档（2000 字） */
const charLimit = () => (el.apiKey.value.trim() ? 10000 : 2000);

// ================================================================ 音色目录

async function loadVoices() {
  try {
    const response = await fetch(`${apiBase()}/api/v1/voices`);
    if (!response.ok) throw new Error(await readError(response));
    const payload = await response.json();
    state.voices = payload.data || [];
    state.localeLabels = payload.locales || {};
    state.defaultVoice = payload.default || state.voices[0]?.short || '';
    state.voicesReady = state.voices.length > 0;
    if (!state.voice || !state.voices.some((voice) => voice.short === state.voice)) {
      state.voice = state.defaultVoice;
    }
    el.voiceTotal.textContent = String(state.voices.length);
    renderVoiceTrigger();
    renderVoiceList('');
    saveForm();
  } catch (err) {
    state.voicesReady = false;
    el.voiceLabel.textContent = '音色加载失败';
    el.voiceMeta.textContent = '请检查服务是否可用';
    status(`音色列表加载失败：${err.message}`, 'error');
  }
}

const findVoice = (short) => state.voices.find((voice) => voice.short === short);

function renderVoiceTrigger() {
  const voice = findVoice(state.voice);
  if (!voice) return;
  el.voiceLabel.textContent = voice.label;
  const parts = [state.localeLabels[voice.locale] || voice.locale, voice.gender === 'male' ? '男声' : '女声'];
  if (voice.legacy) parts.push('旧版');
  el.voiceMeta.textContent = parts.join(' · ');
}

/** 语言按 locale 前缀判断：zh-* 一律算中文（含东北官话、陕西官话、粤语、台湾） */
function matchesFilters(voice) {
  if (filters.lang !== 'all' && !voice.locale.startsWith(filters.lang)) return false;
  if (filters.gender !== 'all' && voice.gender !== filters.gender) return false;
  return true;
}

function renderVoiceList(query) {
  const keyword = query.trim().toLowerCase();
  const matched = state.voices.filter((voice) => {
    if (!matchesFilters(voice)) return false;
    if (!keyword) return true;
    // 中英文都要能搜到：标签在数据里是英文，界面上显示中文
    const haystack = [
      voice.label,
      voice.short,
      voice.locale,
      state.localeLabels[voice.locale] || '',
      voice.gender === 'male' ? '男声' : '女声',
      voice.legacy ? '旧版' : '',
      ...voice.tags,
      ...voice.tags.map(tagLabel),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(keyword);
  });

  el.voiceEmpty.hidden = matched.length > 0;
  el.voiceList.textContent = '';

  let currentLocale = null;
  let group = null;
  const fragment = document.createDocumentFragment();

  for (const voice of matched) {
    if (voice.locale !== currentLocale) {
      currentLocale = voice.locale;
      // 每个语言分一组：组标题用 sticky 吸顶，靠组的边界把它顶出去。
      // 如果标题直接是列表的子元素，多个标题会同时吸在顶部互相重叠。
      group = document.createElement('div');
      group.className = 'voice-group';
      const heading = document.createElement('p');
      heading.className = 'voice-group-label';
      heading.textContent = state.localeLabels[voice.locale] || voice.locale;
      group.append(heading);
      fragment.append(group);
    }

    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'voice-item';
    item.dataset.voice = voice.short;
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', String(voice.short === state.voice));

    const name = document.createElement('span');
    name.className = 'voice-item-name';
    const label = document.createElement('span');
    label.className = 'voice-item-label';
    label.textContent = voice.label;
    const id = document.createElement('span');
    id.className = 'voice-item-id';
    id.textContent = voice.short;
    name.append(label, id);

    const tags = document.createElement('span');
    tags.className = 'voice-item-tags';
    if (voice.gender === 'male') {
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = '男声';
      tags.append(tag);
    }
    for (const raw of voice.tags.slice(0, 2)) {
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = tagLabel(raw);
      tags.append(tag);
    }
    if (voice.legacy) {
      const tag = document.createElement('span');
      tag.className = 'tag tag-legacy';
      tag.textContent = '旧版';
      tags.append(tag);
    }

    const check = document.createElement('span');
    check.className = 'voice-item-check';
    check.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 13l4 4L19 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

    item.append(name, tags, check);
    group.append(item);
  }

  el.voiceList.append(fragment);
}

/** 切换筛选：更新 aria、把指示片平移过去（只动 transform），再重绘列表 */
function setFilter(group, value) {
  const container = group === 'lang' ? el.filterLang : el.filterGender;
  const buttons = [...container.querySelectorAll('.seg')];
  const index = Math.max(0, buttons.findIndex((button) => button.dataset.value === value));
  filters[group] = buttons[index]?.dataset.value ?? 'all';

  for (const button of buttons) {
    const checked = button.dataset.value === filters[group];
    button.setAttribute('aria-checked', String(checked));
    // 单选组只有选中项能被 Tab 进入，组内用方向键切换
    button.tabIndex = checked ? 0 : -1;
  }
  container.querySelector('.seg-indicator').style.transform = `translateX(${index * 100}%)`;
  renderVoiceList(el.voiceSearch.value);
}

// ================================================================ 音色面板开关

let restoreFocusToTrigger = false;

function positionSheet() {
  // 窄屏交给 CSS 的底部抽屉处理
  if (!window.matchMedia('(min-width: 760px)').matches) {
    el.voiceSheet.style.cssText = '';
    return;
  }

  const rect = el.voiceTrigger.getBoundingClientRect();
  const width = Math.min(384, window.innerWidth - 24);
  const left = Math.min(Math.max(12, rect.left), window.innerWidth - width - 12);
  const spaceBelow = window.innerHeight - rect.bottom;
  const height = Math.min(440, Math.max(240, spaceBelow - 32));
  const openUp = spaceBelow < 280 && rect.top > spaceBelow;
  const top = openUp ? Math.max(12, rect.top - height - 10) : rect.bottom + 10;

  el.voiceSheet.style.left = `${left}px`;
  el.voiceSheet.style.top = `${top}px`;
  el.voiceSheet.style.width = `${width}px`;
  el.voiceSheet.style.height = `${height}px`;
  // transform-origin 锚定到触发器：弹层必须从触发它的元素上长出来，而不是从中心
  el.voiceSheet.style.transformOrigin =
    `${Math.round(rect.left + rect.width / 2 - left)}px ${openUp ? height : 0}px`;
}

function openVoicePicker() {
  if (!state.voicesReady) return;
  el.voiceOverlay.hidden = false;
  positionSheet();
  el.voiceTrigger.setAttribute('aria-expanded', 'true');
  requestAnimationFrame(() => {
    el.voiceOverlay.dataset.open = 'true';
    el.voiceSearch.value = '';
    renderVoiceList('');
    el.voiceSearch.focus({ preventScroll: true });
    scrollSelectedIntoView();
  });
}

function closeVoicePicker() {
  if (el.voiceOverlay.hidden) return;
  el.voiceOverlay.dataset.open = 'false';
  el.voiceTrigger.setAttribute('aria-expanded', 'false');
  const finish = () => {
    el.voiceOverlay.hidden = true;
  };
  // 等退场动画播完再隐藏；reduced-motion 下直接隐藏
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) finish();
  else setTimeout(finish, 220);

  if (restoreFocusToTrigger) {
    el.voiceTrigger.focus({ preventScroll: true });
    restoreFocusToTrigger = false;
  }
}

function scrollSelectedIntoView() {
  const selected = el.voiceList.querySelector('.voice-item[aria-selected="true"]');
  selected?.scrollIntoView({ block: 'center' });
}

/** 面板是模态的（有遮罩），Tab 焦点不能跑到背后的页面上 */
function trapFocus(event) {
  if (el.voiceOverlay.hidden) return;
  const focusables = [...el.voiceSheet.querySelectorAll('button, input, [tabindex]:not([tabindex="-1"])')]
    .filter((node) => !node.disabled && node.offsetParent !== null);
  if (focusables.length === 0) return;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function selectVoice(short) {
  state.voice = short;
  renderVoiceTrigger();
  for (const item of el.voiceList.querySelectorAll('.voice-item')) {
    item.setAttribute('aria-selected', String(item.dataset.voice === short));
  }
  saveForm();
  restoreFocusToTrigger = true;
  closeVoicePicker();
}

// ================================================================ 播放器

function releaseAudio() {
  if (state.audioUrl) {
    URL.revokeObjectURL(state.audioUrl);
    state.audioUrl = null;
  }
  if (state.downloadUrl) {
    URL.revokeObjectURL(state.downloadUrl);
    state.downloadUrl = null;
  }
  el.audio.pause();
  el.audio.removeAttribute('src');
  el.audio.load();
}

function showPlayer() {
  el.player.hidden = false;
  el.download.disabled = false;
  refreshTrackMetrics();
}

function setPlaying(playing) {
  el.player.dataset.playing = String(playing);
  el.playToggle.setAttribute('aria-label', playing ? '暂停' : '播放');
}

function progressRatio() {
  const duration = el.audio.duration;
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  return Math.min(1, el.audio.currentTime / duration);
}

/** 进度条尺寸缓存：每帧都读 clientWidth/offsetWidth 会强制同步布局 */
const trackMetrics = { width: 0, knob: 0 };

function refreshTrackMetrics() {
  trackMetrics.width = el.progress.clientWidth;
  trackMetrics.knob = el.progressKnob.offsetWidth;
}

function paintProgress() {
  const ratio = progressRatio();
  if (trackMetrics.width === 0) refreshTrackMetrics();
  el.progressFill.style.transform = `scaleX(${ratio})`;
  el.progressKnob.style.transform = `translateX(${ratio * Math.max(0, trackMetrics.width - trackMetrics.knob)}px)`;
  el.progress.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
  el.timeCurrent.textContent = formatTime(el.audio.currentTime);
  el.timeTotal.textContent = formatTime(el.audio.duration);
}

function tick() {
  paintProgress();
  state.rafId = requestAnimationFrame(tick);
}

function startTicking() {
  if (state.rafId) return;
  state.rafId = requestAnimationFrame(tick);
}

function stopTicking() {
  cancelAnimationFrame(state.rafId);
  state.rafId = 0;
  paintProgress();
}

async function togglePlay() {
  if (!el.audio.src) return;
  if (el.audio.paused) {
    try {
      await el.audio.play();
    } catch (err) {
      status('浏览器阻止了自动播放，请再点一次播放按钮', 'error');
    }
  } else {
    el.audio.pause();
  }
}

function seekFromEvent(event) {
  const rect = el.progress.getBoundingClientRect();
  const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
  const duration = el.audio.duration;
  if (Number.isFinite(duration)) {
    el.audio.currentTime = ratio * duration;
    paintProgress();
  }
}

function downloadAudio() {
  if (!state.downloadUrl) return;
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const link = document.createElement('a');
  link.href = state.downloadUrl;
  link.download = `tts-${stamp}.mp3`;
  document.body.append(link);
  link.click();
  link.remove();
}

// ================================================================ 生成

function payload(stream) {
  return {
    input: el.text.value.trim(),
    voice: state.voice,
    speed: Number(el.speed.value),
    pitch: Number(el.pitch.value),
    stream,
    cleaning_options: cleaningOptions(),
  };
}

function requestHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  const key = el.apiKey.value.trim();
  if (key) headers.Authorization = `Bearer ${key}`;
  return headers;
}

const speechUrl = () => `${apiBase()}/api/v1/audio/speech`;

/** 英语音色朗读纯中文，上游会返回空音频，这里提前拦下来给个明确提示 */
function languageMismatch() {
  const voice = findVoice(state.voice);
  if (!voice || voice.locale.startsWith('zh') || voice.tags.includes('Multilingual')) return null;
  const text = el.text.value;
  const cjk = (text.match(/[\u3400-\u9fff]/g) || []).length;
  const letters = (text.match(/[\p{L}\p{N}]/gu) || []).length;
  if (letters > 0 && cjk / letters > 0.8) {
    return `「${voice.label}」是英语音色，朗读纯中文会得到空音频。请换成中文音色，或选择带「多语言」标签的音色。`;
  }
  return null;
}

function setBusy(busy, streaming) {
  state.generating = busy;
  el.generate.disabled = busy;
  el.generateStream.disabled = busy;
  el.generate.textContent = busy && !streaming ? '生成中…' : '生成语音';
  el.generateStream.textContent = busy && streaming ? '播放中…' : '流式播放';
}

async function generate({ stream }) {
  if (state.generating) return;

  const text = el.text.value.trim();
  if (!text) {
    status('请先输入文本', 'error');
    el.text.focus();
    return;
  }
  if (!state.voicesReady) {
    status('音色列表还没加载好，请稍后重试', 'error');
    return;
  }
  const limit = charLimit();
  if (text.length > limit) {
    status(`文本 ${text.length} 字，超过当前档位上限 ${limit} 字`, 'error');
    return;
  }
  const mismatch = languageMismatch();
  if (mismatch) {
    status(mismatch, 'error');
    return;
  }

  releaseAudio();
  hideStatus();
  setBusy(true, stream);

  try {
    if (stream) {
      const result = await playStreaming();
      if (result?.fallback) {
        status('当前浏览器不支持流式播放，已自动改用标准模式', 'info');
        await playStandard();
      }
    } else {
      await playStandard();
    }
  } catch (err) {
    status(err.message, 'error');
  } finally {
    setBusy(false, stream);
  }
}

async function playStandard() {
  status('正在合成…', 'info');
  const response = await fetch(speechUrl(), {
    method: 'POST',
    headers: requestHeaders(),
    body: JSON.stringify(payload(false)),
  });
  if (!response.ok) throw new Error(await readError(response));

  const blob = await response.blob();
  if (blob.size === 0) throw new Error('服务返回了空音频，请换个音色或稍后重试');

  state.audioUrl = URL.createObjectURL(blob);
  state.downloadUrl = state.audioUrl;
  el.audio.src = state.audioUrl;
  showPlayer();
  status('合成完成，正在播放', 'success');
  try {
    await el.audio.play();
  } catch (err) {
    status('合成完成，点播放按钮开始试听', 'success');
  }
  return blob;
}

function supportsStreaming() {
  return typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported('audio/mpeg');
}

/** 等 sourceBuffer 的当前操作结束 */
function waitForUpdateEnd(sourceBuffer) {
  return new Promise((resolve) => {
    const onEnd = () => {
      sourceBuffer.removeEventListener('updateend', onEnd);
      resolve();
    };
    sourceBuffer.addEventListener('updateend', onEnd);
  });
}

/**
 * 追加一段音频并等它真正写完。
 * 只监听一次 updateend，且每次都等上一次结束才发起下一次 —— 不做事件驱动的重入，
 * 不要在 updateend 上重复挂 pump —— 那会让读写交错。
 */
function appendBuffer(sourceBuffer, data) {
  return new Promise((resolve, reject) => {
    const onUpdateEnd = () => {
      detach();
      resolve();
    };
    const onError = () => {
      detach();
      reject(new Error('浏览器无法解码这段音频'));
    };
    const detach = () => {
      sourceBuffer.removeEventListener('updateend', onUpdateEnd);
      sourceBuffer.removeEventListener('error', onError);
    };
    sourceBuffer.addEventListener('updateend', onUpdateEnd);
    sourceBuffer.addEventListener('error', onError);
    try {
      sourceBuffer.appendBuffer(data);
    } catch (err) {
      detach();
      reject(err);
    }
  });
}

/** 丢掉已经播过的部分，避免长音频把 MediaSource 缓冲配额撑爆 */
async function evictPlayed(sourceBuffer) {
  if (sourceBuffer.buffered.length === 0) return;
  const start = sourceBuffer.buffered.start(0);
  const played = el.audio.currentTime - start;
  if (played < 120) return;
  try {
    sourceBuffer.remove(start, el.audio.currentTime - 60);
    await waitForUpdateEnd(sourceBuffer);
  } catch (err) {
    /* 清理失败不影响播放 */
  }
}

async function playStreaming() {
  if (!supportsStreaming()) return { fallback: true };

  const mediaSource = new MediaSource();
  state.audioUrl = URL.createObjectURL(mediaSource);
  el.audio.src = state.audioUrl;
  showPlayer();

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      detach();
      reject(new Error('流式播放初始化超时'));
    }, 5000);
    const detach = () => {
      clearTimeout(timer);
      mediaSource.removeEventListener('sourceopen', onOpen);
      mediaSource.removeEventListener('error', onError);
    };
    const onOpen = () => {
      detach();
      resolve();
    };
    const onError = () => {
      detach();
      reject(new Error('流式播放初始化失败'));
    };
    mediaSource.addEventListener('sourceopen', onOpen);
    mediaSource.addEventListener('error', onError);
  });

  // addSourceBuffer 必须在 try 里：不支持的浏览器会抛错，
  // 异常一旦逃逸，Promise 永不 settle，整个界面会卡在禁用态
  let sourceBuffer;
  try {
    sourceBuffer = mediaSource.addSourceBuffer('audio/mpeg');
  } catch (err) {
    return { fallback: true };
  }

  status('正在接收音频流…', 'info');
  const response = await fetch(speechUrl(), {
    method: 'POST',
    headers: requestHeaders(),
    body: JSON.stringify(payload(true)),
  });
  if (!response.ok) throw new Error(await readError(response));
  if (!response.body) throw new Error('服务没有返回音频流');

  const reader = response.body.getReader();
  const collected = [];
  let started = false;

  while (true) {
    let chunk;
    try {
      chunk = await reader.read();
    } catch (err) {
      throw new Error('音频流中断了（服务端可能合成失败），请重试或改用标准模式');
    }
    if (chunk.done) break;

    collected.push(chunk.value);
    await evictPlayed(sourceBuffer);
    await appendBuffer(sourceBuffer, chunk.value);

    if (!started) {
      started = true;
      status('边生成边播放中…', 'success');
      try {
        await el.audio.play();
      } catch (err) {
        status('音频已开始到达，点播放按钮开始试听', 'success');
      }
    }
  }

  if (sourceBuffer.updating) await waitForUpdateEnd(sourceBuffer);
  if (mediaSource.readyState === 'open') {
    try {
      mediaSource.endOfStream();
    } catch (err) {
      /* 已经结束 */
    }
  }

  const blob = new Blob(collected, { type: 'audio/mpeg' });
  state.downloadUrl = URL.createObjectURL(blob);
  status('音频已全部接收，可以下载了', 'success');
  return { blob };
}

// ================================================================ 文本区

function updateCharCount() {
  const count = el.text.value.length;
  const limit = charLimit();
  el.charCount.textContent = `${count} / ${limit}`;
  el.charCount.classList.toggle('over-limit', count > limit);
}

function insertPause() {
  const seconds = Number(el.pause.value);
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 60) {
    status('停顿时长要在 0.1 到 60 秒之间', 'error');
    return;
  }
  const tag = `<break time="${seconds}s"/>`;
  const start = el.text.selectionStart ?? el.text.value.length;
  const end = el.text.selectionEnd ?? start;
  el.text.value = el.text.value.slice(0, start) + tag + el.text.value.slice(end);
  const caret = start + tag.length;
  el.text.focus();
  el.text.setSelectionRange(caret, caret);
  updateCharCount();
  saveForm();
}

function setAccordion(open) {
  el.cleaningPanel.dataset.open = String(open);
  el.cleaning.querySelector('.accordion-trigger').setAttribute('aria-expanded', String(open));
}

// ================================================================ 复制代码块

/** 复制到剪贴板：非 HTTPS 或权限被拒时退回 execCommand */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (err) {
    /* 走下面的兜底 */
  }

  const scratch = document.createElement('textarea');
  scratch.value = text;
  scratch.setAttribute('readonly', '');
  scratch.style.position = 'fixed';
  scratch.style.top = '-9999px';
  document.body.appendChild(scratch);
  scratch.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch (err) {
    ok = false;
  }
  scratch.remove();
  return ok;
}

let copyTimer = 0;
let copyLabelButton = null;

function resetCopyLabel() {
  if (!copyLabelButton) return;
  copyLabelButton.textContent = '复制';
  delete copyLabelButton.dataset.copied;
  copyLabelButton = null;
}

async function copyBlock(button) {
  const text = button.closest('.code-block')?.querySelector('code')?.textContent || '';
  if (!text) return;

  const ok = await copyText(text);

  // 共用一个计时器，先收掉上一个按钮的反馈，否则它永远停在「已复制」
  clearTimeout(copyTimer);
  resetCopyLabel();
  copyLabelButton = button;
  button.textContent = ok ? '已复制' : '复制失败';
  if (ok) button.dataset.copied = 'true';
  else delete button.dataset.copied;

  copyTimer = setTimeout(resetCopyLabel, 1600);
}

// ================================================================ 事件绑定

function bindEvents() {
  el.text.addEventListener('input', () => {
    updateCharCount();
    saveForm();
  });
  el.clear.addEventListener('click', () => {
    el.text.value = '';
    updateCharCount();
    saveForm();
    el.text.focus();
  });
  el.insertPause.addEventListener('click', insertPause);

  el.speed.addEventListener('input', () => {
    el.speedValue.textContent = `${Number(el.speed.value).toFixed(2)}×`;
    saveForm();
  });
  el.pitch.addEventListener('input', () => {
    el.pitchValue.textContent = `${Number(el.pitch.value).toFixed(2)}×`;
    saveForm();
  });

  el.cleaning.querySelector('.accordion-trigger').addEventListener('click', () => {
    setAccordion(el.cleaningPanel.dataset.open !== 'true');
  });
  for (const inputId of Object.keys(CLEANING_INPUTS)) $(inputId).addEventListener('change', saveForm);
  el.cleanKeywords.addEventListener('input', saveForm);

  el.voiceTrigger.addEventListener('click', () => {
    if (el.voiceOverlay.hidden) openVoicePicker();
    else closeVoicePicker();
  });
  el.voiceClose.addEventListener('click', () => {
    restoreFocusToTrigger = true;
    closeVoicePicker();
  });
  el.voiceOverlay.addEventListener('click', (event) => {
    if (event.target.dataset.close !== undefined) {
      restoreFocusToTrigger = true;
      closeVoicePicker();
    }
  });
  el.voiceSearch.addEventListener('input', () => renderVoiceList(el.voiceSearch.value));

  for (const [group, container] of [['lang', el.filterLang], ['gender', el.filterGender]]) {
    container.addEventListener('click', (event) => {
      const seg = event.target.closest('.seg');
      if (seg) setFilter(group, seg.dataset.value);
    });
    container.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
      event.preventDefault();
      const values = [...container.querySelectorAll('.seg')].map((button) => button.dataset.value);
      const step = event.key === 'ArrowRight' ? 1 : values.length - 1;
      const next = values[(values.indexOf(filters[group]) + step) % values.length];
      setFilter(group, next);
      container.querySelector(`.seg[data-value="${next}"]`).focus();
    });
  }
  el.voiceList.addEventListener('click', (event) => {
    const item = event.target.closest('.voice-item');
    if (item) selectVoice(item.dataset.voice);
  });
  el.voiceSearch.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown') return;
    event.preventDefault();
    el.voiceList.querySelector('.voice-item')?.focus();
  });
  el.voiceList.addEventListener('keydown', (event) => {
    const items = [...el.voiceList.querySelectorAll('.voice-item')];
    const index = items.indexOf(document.activeElement);
    if (event.key === 'ArrowDown' && index > -1) {
      event.preventDefault();
      items[Math.min(items.length - 1, index + 1)].focus();
    } else if (event.key === 'ArrowUp' && index > -1) {
      event.preventDefault();
      if (index === 0) el.voiceSearch.focus();
      else items[index - 1].focus();
    } else if (event.key === 'Enter' && index > -1) {
      event.preventDefault();
      selectVoice(items[index].dataset.voice);
    }
  });

  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-copy]');
    if (button) copyBlock(button);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !el.voiceOverlay.hidden) {
      restoreFocusToTrigger = true;
      closeVoicePicker();
      return;
    }
    if (event.key === 'Tab') trapFocus(event);
  });

  window.addEventListener('resize', () => {
    refreshTrackMetrics();
    if (!el.voiceOverlay.hidden) positionSheet();
  });
  window.addEventListener('scroll', () => {
    if (!el.voiceOverlay.hidden) positionSheet();
  }, { passive: true });

  el.generate.addEventListener('click', () => generate({ stream: false }));
  el.generateStream.addEventListener('click', () => generate({ stream: true }));

  el.playToggle.addEventListener('click', togglePlay);
  el.audio.addEventListener('play', () => {
    setPlaying(true);
    startTicking();
  });
  el.audio.addEventListener('pause', () => {
    setPlaying(false);
    stopTicking();
  });
  el.audio.addEventListener('ended', () => {
    setPlaying(false);
    stopTicking();
  });
  el.audio.addEventListener('loadedmetadata', paintProgress);
  el.audio.addEventListener('timeupdate', () => {
    if (!state.rafId) paintProgress();
  });

  el.progress.addEventListener('pointerdown', (event) => {
    if (!el.audio.src) return;
    state.seeking = true;
    el.progress.dataset.dragging = 'true';
    el.progress.setPointerCapture(event.pointerId);
    seekFromEvent(event);
  });
  el.progress.addEventListener('pointermove', (event) => {
    if (state.seeking) seekFromEvent(event);
  });
  const endSeek = (event) => {
    if (!state.seeking) return;
    state.seeking = false;
    el.progress.dataset.dragging = 'false';
    if (event.pointerId !== undefined && el.progress.hasPointerCapture(event.pointerId)) {
      el.progress.releasePointerCapture(event.pointerId);
    }
  };
  el.progress.addEventListener('pointerup', endSeek);
  el.progress.addEventListener('pointercancel', endSeek);
  el.progress.addEventListener('keydown', (event) => {
    if (!Number.isFinite(el.audio.duration)) return;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      el.audio.currentTime = Math.min(
        el.audio.duration,
        Math.max(0, el.audio.currentTime + (event.key === 'ArrowRight' ? 5 : -5))
      );
      paintProgress();
    }
  });

  el.download.addEventListener('click', downloadAudio);

  el.baseUrl.addEventListener('change', () => {
    saveForm();
    loadVoices();
  });
  el.apiKey.addEventListener('input', () => {
    updateCharCount();
    saveForm();
  });

  window.addEventListener('beforeunload', releaseAudio);
}

// ================================================================ 启动

function init() {
  loadForm();
  el.speedValue.textContent = `${Number(el.speed.value).toFixed(2)}×`;
  el.pitchValue.textContent = `${Number(el.pitch.value).toFixed(2)}×`;
  setAccordion(false);
  setPlaying(false);
  updateCharCount();
  bindEvents();
  loadVoices();
}

init();
