window.__ModuleLoader__.load({ id: "@keyuyu/dsh-keyuyu", factory: (require) => {
var module = { exports: {} }; var exports = module.exports;
/**
 * 刻鱼鱼的浏览器半：设置 → 刻鱼鱼 一页。
 *
 * 只依赖模块表里的 react，样式自己注入，数据全部走 /api/keyuyu/*。
 * 页面同时是「设置」和「鱼塘」：上半填接口与 B 站凭据、订阅什么，
 * 下半列已经看过的视频，五类总结各自成段，音频就地播放。
 */
const React = require('react')
const h = React.createElement

const STYLE_ID = 'keyuyu-style'
const CSS = `
.kyu-root { display: flex; flex-direction: column; gap: 14px; padding: 4px 2px 32px; color: var(--dsw-text-primary, #1f1f1f); font-size: 14px; }
.kyu-hero { display: flex; align-items: center; gap: 12px; padding: 14px 16px; border-radius: 14px;
  background: linear-gradient(135deg, rgba(156,110,255,.16), rgba(94,158,255,.12)); border: 1px solid rgba(156,110,255,.28); }
.kyu-hero-mark { width: 40px; height: 40px; border-radius: 12px; display: grid; place-items: center; font-size: 20px; object-fit: cover; background: #fff;
  background: rgba(156,110,255,.22); }
.kyu-hero h2 { margin: 0; font-size: 16px; font-weight: 600; }
.kyu-hero p { margin: 2px 0 0; font-size: 12px; opacity: .72; }
.kyu-card { border: 1px solid rgba(127,127,127,.22); border-radius: 12px; padding: 14px 16px; background: rgba(127,127,127,.045); }
.kyu-folded { display: flex; align-items: baseline; gap: 10px; width: 100%; box-sizing: border-box; text-align: left; padding: 9px 14px; margin: 6px 0; border: 1px dashed rgba(127,127,127,.34); border-radius: 10px; background: transparent; color: inherit; cursor: pointer; font: inherit; }
.kyu-folded:hover { background: rgba(127,127,127,.08); }
.kyu-folded-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; opacity: .8; }
.kyu-folded-hint { font-size: 12px; opacity: .55; white-space: nowrap; }
/* 品牌位头像：64×64；放不下的地方（如设置页 40px 的位子）跟着缩。 */
.kyu-logo { display: block; width: 64px; height: 64px; max-width: 100%; max-height: 100%; object-fit: cover; background: #fff; border-radius: 16px; }
.kyu-card h3 { margin: 0 0 10px; font-size: 13px; font-weight: 600; letter-spacing: .02em; opacity: .85; }
.kyu-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px 14px; }
.kyu-columns { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 12px; align-items: start; }
.kyu-col { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.kyu-columns .kyu-grid { grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); }
@media (max-width: 900px) { .kyu-columns { grid-template-columns: minmax(0, 1fr); } }
.kyu-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.kyu-field label { font-size: 12px; opacity: .72; }
.kyu-field input, .kyu-field select { width: 100%; box-sizing: border-box; padding: 7px 9px; font-size: 13px;
  border-radius: 8px; border: 1px solid rgba(127,127,127,.3); background: rgba(255,255,255,.06); color: inherit; outline: none; }
.kyu-field input:focus { border-color: rgba(156,110,255,.75); }
.kyu-hint { font-size: 11px; opacity: .55; line-height: 1.5; }
.kyu-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.kyu-chip { padding: 4px 11px; border-radius: 999px; font-size: 12px; cursor: pointer; user-select: none;
  border: 1px solid rgba(127,127,127,.32); background: transparent; color: inherit; }
.kyu-chip.on { background: rgba(156,110,255,.24); border-color: rgba(156,110,255,.65); }
.kyu-btn { padding: 7px 14px; border-radius: 9px; font-size: 13px; cursor: pointer; border: 1px solid rgba(127,127,127,.34);
  background: rgba(127,127,127,.1); color: inherit; }
.kyu-btn:hover { background: rgba(127,127,127,.18); }
.kyu-btn.primary { background: rgba(156,110,255,.85); border-color: transparent; color: #fff; font-weight: 600; }
.kyu-btn.primary:disabled { opacity: .5; cursor: default; }
.kyu-btn.danger { color: #d9534f; border-color: rgba(217,83,79,.5); }
.kyu-tag { font-size: 11px; padding: 2px 7px; border-radius: 6px; background: rgba(127,127,127,.16); }
.kyu-tag.ok { background: rgba(60,170,110,.2); color: #2f9e68; }
.kyu-tag.warn { background: rgba(220,160,40,.2); color: #b0781a; }
.kyu-log { font-size: 12px; line-height: 1.7; max-height: 132px; overflow: auto; font-family: ui-monospace, Consolas, monospace; opacity: .8; }
.kyu-video { border: 1px solid rgba(127,127,127,.2); border-radius: 10px; padding: 10px 12px; margin-bottom: 8px; }
.kyu-video-head { display: flex; gap: 10px; align-items: baseline; cursor: pointer; }
.kyu-video-title { font-weight: 600; font-size: 13px; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kyu-meta { font-size: 11px; opacity: .6; }
.kyu-summary { margin-top: 10px; display: flex; flex-direction: column; gap: 10px; }
.kyu-summary details { border-left: 2px solid rgba(156,110,255,.45); padding-left: 10px; }
.kyu-summary summary { cursor: pointer; font-size: 12px; font-weight: 600; opacity: .9; }
.kyu-summary p { margin: 6px 0 0; white-space: pre-wrap; line-height: 1.72; font-size: 13px; }
.kyu-summary audio { width: 100%; margin-top: 6px; height: 32px; }
/* 逐句高亮：正在念的那句染成刻晴紫 */
.kyu-karaoke { margin-top: 8px; line-height: 1.95; white-space: pre-wrap; }
.kyu-karaoke-seg { transition: color .16s ease, background-color .16s ease; border-radius: 3px; padding: 0 1px; }
.kyu-karaoke-seg.active { color: #a78bfa; background-color: rgba(167, 139, 250, .16); font-weight: 600; }
.kyu-karaoke-wrap audio { width: 100%; margin-top: 6px; height: 32px; }
/* 阅读浮层：点左侧鱼塘条目时在中间弹出来，不占用右栏 */
.kyu-reader-mask { position: fixed; inset: 0; z-index: 2000; display: grid; place-items: center;
  background: rgba(0, 0, 0, .42); backdrop-filter: blur(2px); padding: 4vh 4vw; }
.kyu-reader { width: min(920px, 92vw); max-height: 88vh; overflow: auto; border-radius: 16px;
  background: var(--dsw-surface, #fff); color: var(--dsw-text-primary, #1f1f1f);
  border: 1px solid rgba(167, 139, 250, .35); box-shadow: 0 18px 60px rgba(0, 0, 0, .35); padding: 20px 22px; }
.kyu-reader-head { display: flex; align-items: flex-start; gap: 12px; margin-bottom: 6px; }
.kyu-reader-title { flex: 1; min-width: 0; font-size: 17px; font-weight: 700; line-height: 1.4; }
.kyu-reader-close { padding: 4px 10px; border-radius: 8px; border: 1px solid rgba(127,127,127,.35);
  background: transparent; color: inherit; font: inherit; cursor: pointer; }
.kyu-reader-meta { font-size: 12px; opacity: .62; margin-bottom: 12px; }
.kyu-reader section { margin-top: 14px; }
.kyu-reader section > h4 { margin: 0 0 6px; font-size: 13px; font-weight: 700; color: #a78bfa; }
.kyu-empty { font-size: 13px; opacity: .6; padding: 10px 0; }
.kyu-error { color: #d9534f; font-size: 12px; }
.kyu-save-bar { position: sticky; bottom: 0; display: flex; gap: 10px; align-items: center; padding: 10px 0;
  background: var(--dsw-bg-primary, transparent); }
.kyu-pond { display: flex; flex-direction: column; gap: 10px; padding: 10px 12px 24px; overflow: auto; height: 100%;
  box-sizing: border-box; color: var(--dsw-text-primary, #1f1f1f); }
.kyu-pond-bar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; position: sticky; top: 0; z-index: 1;
  padding-bottom: 8px; background: var(--dsw-bg-primary, transparent); }
.kyu-day { display: flex; flex-direction: column; gap: 6px; }
.kyu-day-head { display: flex; align-items: baseline; gap: 8px; margin-top: 6px;
  padding-bottom: 4px; border-bottom: 1px solid rgba(127,127,127,.22); }
.kyu-day-head b { font-size: 13px; font-weight: 600; }
.kyu-day-head span { font-size: 11px; opacity: .55; }
.kyu-pond .kyu-video { margin-bottom: 4px; }
.kyu-browser { display: flex; flex-direction: column; gap: 6px; padding: 8px 10px 16px; height: 100%;
  box-sizing: border-box; overflow: auto; color: var(--dsw-text-primary, #1f1f1f); font-size: 13px; }
.kyu-browser-head { display: flex; align-items: center; gap: 6px; }
.kyu-browser-head b { font-size: 12px; font-weight: 600; letter-spacing: .04em; opacity: .8; flex: 1; }
.kyu-browser-search { width: 100%; box-sizing: border-box; padding: 5px 8px; font-size: 12px; border-radius: 7px;
  border: 1px solid rgba(127,127,127,.28); background: rgba(255,255,255,.05); color: inherit; outline: none; }
.kyu-fold { display: flex; flex-direction: column; gap: 1px; }
.kyu-fold-head { display: flex; align-items: center; gap: 6px; padding: 4px 6px; border-radius: 6px;
  cursor: pointer; user-select: none; }
.kyu-fold-head:hover { background: rgba(127,127,127,.12); }
.kyu-fold-head .kyu-caret { width: 12px; font-size: 10px; opacity: .7; }
.kyu-fold-head .kyu-fold-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kyu-fold-head .kyu-fold-count { font-size: 11px; opacity: .5; }
.kyu-item { display: flex; align-items: baseline; gap: 6px; padding: 4px 6px 4px 24px; border-radius: 6px; cursor: pointer; }
.kyu-item:hover { background: rgba(127,127,127,.12); }
.kyu-item-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kyu-item-meta { font-size: 11px; opacity: .5; }
.kyu-overlay { position: fixed; inset: 0; z-index: 2000; display: flex; justify-content: center;
  align-items: flex-start; padding: 48px 24px; background: rgba(0,0,0,.42); overflow: auto; }
.kyu-overlay-panel { width: min(880px, 100%); max-height: calc(100vh - 96px); overflow: auto;
  border-radius: 14px; padding: 18px 20px; background: var(--dsw-bg-primary, #fff);
  color: var(--dsw-text-primary, #1f1f1f); box-shadow: 0 18px 48px rgba(0,0,0,.32); }
.kyu-overlay-head { display: flex; align-items: flex-start; gap: 10px; margin-bottom: 10px; }
.kyu-overlay-title { flex: 1; min-width: 0; font-size: 15px; font-weight: 600; line-height: 1.5; }
`

/** 注入样式（只注入一次）。 */
function ensureStyle() {
  if (typeof document === 'undefined') return
  if (document.getElementById(STYLE_ID) !== null) return
  const tag = document.createElement('style')
  tag.id = STYLE_ID
  tag.dataset.plugin = '@keyuyu/dsh-keyuyu'
  tag.textContent = CSS
  document.head.appendChild(tag)
}

/** JSON 请求。 */
async function api(path, options) {
  const response = await fetch(path, {
    ...options,
    headers: { 'content-type': 'application/json', ...(options && options.headers ? options.headers : {}) },
  })
  const payload = await response.json().catch(() => ({ ok: false, error: `接口返回 ${response.status}` }))
  if (payload.ok !== true) throw new Error(payload.error || '接口调用失败')
  return payload
}

/** 秒 → 人话。 */
function humanDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0))
  const minutes = Math.floor(total / 60)
  if (minutes < 60) return `${minutes} 分钟`
  return `${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分`
}

/** 时间戳 → 日期。 */
function humanDate(value) {
  const number = Number(value)
  if (!Number.isFinite(number) || number <= 0) return ''
  const date = new Date(number * 1000)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

const LABELS = { review: '刻鱼鱼点评', video: '视频内容', danmaku: '弹幕', comment: '评论', highlight: '重点片段' }
// 展示顺序：点评在最前，和鱼塘记录里的存法无关。
const KINDS = ['review', 'video', 'highlight', 'danmaku', 'comment']

/** 招牌头像：宿主从 lib/assets/logo.png 出图。 */
const LOGO_URL = 'data:image/png;base64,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'

/**
 * 秒 → 「28 分 07 秒」/「1 小时 02 分」，给卡片头部的时长用。
 * @param {number} seconds 时长（秒）
 * @returns {string} 人话；拿不到就给空串
 */
function humanLength(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0))
  if (total === 0) return ''
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const rest = total % 60
  if (hours > 0) return `${hours} 小时 ${String(minutes).padStart(2, '0')} 分`
  return `${minutes} 分 ${String(rest).padStart(2, '0')} 秒`
}

/** 一个输入框。 */
function Field(props) {
  return h('div', { className: 'kyu-field' },
    h('label', { htmlFor: props.id }, props.label),
    h('input', {
      id: props.id,
      type: props.type || 'text',
      value: props.value,
      placeholder: props.placeholder || '',
      onChange: event => props.onChange(event.target.value),
    }),
    props.hint === undefined ? null : h('span', { className: 'kyu-hint' }, props.hint))
}

/** 一个下拉框。 */
function Select(props) {
  return h('div', { className: 'kyu-field' },
    h('label', { htmlFor: props.id }, props.label),
    h('select', {
      id: props.id,
      value: props.value,
      onChange: event => props.onChange(event.target.value),
    }, props.options.map(option => h('option', { key: option.value, value: option.value }, option.label))),
    props.hint === undefined ? null : h('span', { className: 'kyu-hint' }, props.hint))
}

/** 一个滑杆：拖的时候实时更新，右边显示当前值。 */
function Slider(props) {
  const value = Number(props.value)
  const shown = Number.isFinite(value) ? value : Number(props.min)
  return h('div', { className: 'kyu-field' },
    h('label', { htmlFor: props.id }, `${props.label}：${shown.toFixed(2)}`),
    h('input', {
      id: props.id,
      type: 'range',
      min: props.min,
      max: props.max,
      step: props.step,
      value: String(shown),
      onChange: event => props.onChange(Number(event.target.value)),
    }),
    props.hint === undefined ? null : h('span', { className: 'kyu-hint' }, props.hint))
}

/**
 * 逐句高亮播放器：音频 + 文本，念到哪句哪句变刻晴紫。
 * 时间戳来自合成时按句切块记录的 `audio/<bvid>.<kind>.json`；
 * 没有时间戳（老音频）时退回按字数估算，仍能高亮但会有漂移。
 * @param {{ bvid: string, kind: string, text: string }} props
 */
// ---- 桌宠联动：刻鱼鱼页面播放合成语音时，让桌宠对口型并暂停它的麦克风 ----
const PET_SIDECAR = 'http://127.0.0.1:8123'

/** ms>0：开始/继续播放（桌宠嘴动 + 麦克风暂停）；ms=0：停止。 */
function petSpeak(ms) {
  try {
    fetch(PET_SIDECAR + '/api/speak', {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ ms: Math.max(0, Math.round(Number(ms) || 0)) }),
    }).catch(() => {})
  } catch (error) { /* 桌宠没起：忽略 */ }
}

// —— 实时电平：页面放音频时把真实音量（含停顿=0）通过 ws 发给桌宠 ——
const PET_WS = 'ws://127.0.0.1:8124'
let petWs = null
let petWsRetry = null

function petWsSend(payload) {
  try {
    if (!petWs || petWs.readyState !== 1) return
    petWs.send(JSON.stringify(payload))
  } catch (error) { /* 忽略 */ }
}

function ensurePetWs() {
  if (typeof WebSocket === 'undefined') return
  if (petWs && (petWs.readyState === 0 || petWs.readyState === 1)) return
  try {
    petWs = new WebSocket(PET_WS)
    petWs.onclose = () => {
      petWs = null
      if (petWsRetry) return
      petWsRetry = setTimeout(() => { petWsRetry = null; ensurePetWs() }, 3000)
    }
    petWs.onerror = () => { try { petWs.close() } catch (error) { /* 忽略 */ } }
  } catch (error) { /* 桌宠没起：忽略 */ }
}

// 每个 media 元素一个 WebAudio 分析器（createMediaElementSource 只能建一次，WeakMap 缓存）
const petAnalysers = new WeakMap()

function startLevelStream(el) {
  let graph = petAnalysers.get(el)
  if (!graph) {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext
      if (!AudioCtx) return
      const ctx = new AudioCtx()
      const source = ctx.createMediaElementSource(el)
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 1024
      analyser.smoothingTimeConstant = 0.3
      source.connect(analyser)
      analyser.connect(ctx.destination)
      graph = { ctx, analyser, timer: null, buf: new Float32Array(analyser.fftSize) }
      petAnalysers.set(el, graph)
    } catch (error) {
      return
    }
  }
  try { if (graph.ctx.state === 'suspended') graph.ctx.resume() } catch (error) { /* 忽略 */ }
  ensurePetWs()
  if (graph.timer) return
  graph.timer = setInterval(() => {
    if (el.paused || el.ended) return
    try {
      graph.analyser.getFloatTimeDomainData(graph.buf)
      let sum = 0
      for (let i = 0; i < graph.buf.length; i++) { const v = graph.buf[i]; sum += v * v }
      const rms = Math.sqrt(sum / graph.buf.length)
      // 语音 RMS 约 0.02~0.3：放大 + 软限幅；静音（<0.008）直接 0 → 闭嘴
      const level = rms < 0.008 ? 0 : Math.min(1, Math.pow(rms * 6, 0.7))
      petWsSend({ type: 'speakLevel', v: Number(level.toFixed(3)) })
    } catch (error) { /* 忽略 */ }
  }, 50)
}

function stopLevelStream(el) {
  const graph = petAnalysers.get(el)
  if (graph && graph.timer) { clearInterval(graph.timer); graph.timer = null }
  petWsSend({ type: 'speakLevel', v: 0 })
}

/** 捕获页面上所有 <audio>/<video> 的播放状态（含组件里动态创建的）。 */
function hookPetSpeak() {
  if (typeof document === 'undefined' || document.__kyuPetSpeakHooked) return
  document.__kyuPetSpeakHooked = true
  const isMedia = target => {
    const tag = target && target.tagName
    return tag === 'AUDIO' || tag === 'VIDEO'
  }
  const notify = target => {
    const el = target
    const rest = Number.isFinite(el.duration) ? (el.duration - el.currentTime) * 1000 : 5000
    petSpeak(Math.max(400, rest))
    startLevelStream(el)
  }
  document.addEventListener('play', event => { if (isMedia(event.target)) notify(event.target) }, true)
  document.addEventListener('playing', event => { if (isMedia(event.target)) notify(event.target) }, true)
  const stop = event => {
    if (!isMedia(event.target)) return
    stopLevelStream(event.target)
    petSpeak(0)
  }
  document.addEventListener('pause', stop, true)
  document.addEventListener('ended', stop, true)
  document.addEventListener('emptied', stop, true)
  document.addEventListener('seeking', event => { if (isMedia(event.target)) stopLevelStream(event.target) }, true)
}

function KaraokeAudio(props) {
  const { bvid, kind, text } = props
  const audioRef = React.useRef(null)
  const [segments, setSegments] = React.useState(null)
  const [active, setActive] = React.useState(-1)
  const [duration, setDuration] = React.useState(0)

  React.useEffect(() => {
    let alive = true
    setSegments(null)
    setActive(-1)
    api(`/api/keyuyu/audio-segments?bvid=${encodeURIComponent(bvid)}&kind=${kind}`)
      .then(payload => {
        if (!alive) return
        const list = Array.isArray(payload.segments) ? payload.segments : []
        setSegments(list.length > 0 ? list : null)
      })
      .catch(() => { if (alive) setSegments(null) })
    return () => { alive = false }
  }, [bvid, kind])

  const shown = React.useMemo(() => {
    if (segments !== null) return segments
    // 估算（只用于没有时间戳的老音频）：按句切分、按字数分配，
    // 再用音频真实时长整体缩放 —— 不缩放的话 2900 字的长文末尾会漂十几秒。
    const flat = String(text || '').replace(/\n+/gu, '。')
    const parts = flat.split(/(?<=[。！？；!?;])/u).map(part => part.trim()).filter(Boolean)
    const totalChars = parts.reduce((sum, part) => sum + part.length, 0) || 1
    const totalSeconds = duration > 0 ? duration : totalChars / 4.6
    let cursor = 0
    return parts.map(part => {
      const seconds = (part.length / totalChars) * totalSeconds
      const segment = { text: part, start: cursor, end: cursor + seconds, estimated: true }
      cursor += seconds
      return segment
    })
  }, [segments, text, duration])

  const syncActive = () => {
    const element = audioRef.current
    if (element === null || shown.length === 0) return
    const time = element.currentTime
    let index = -1
    for (let i = 0; i < shown.length; i += 1) {
      if (time >= shown[i].start && time < shown[i].end) { index = i; break }
    }
    if (index === -1 && time >= shown[shown.length - 1].end) index = shown.length - 1
    setActive(index)
  }

  return h('div', { className: 'kyu-karaoke-wrap' },
    h('audio', {
      ref: audioRef,
      controls: true,
      preload: 'none',
      src: `/api/keyuyu/audio?bvid=${encodeURIComponent(bvid)}&kind=${kind}`,
      onTimeUpdate: syncActive,
      onSeeked: syncActive,
      onLoadedMetadata: event => setDuration(Number(event.currentTarget.duration) || 0),
      onEnded: () => setActive(-1),
    }),
    h('div', { className: 'kyu-karaoke' },
      shown.map((segment, index) => h('span', {
        key: index,
        className: index === active ? 'kyu-karaoke-seg active' : 'kyu-karaoke-seg',
      }, segment.text))))
}

/** 视频卡片。 */
function VideoCard(props) {
  const [open, setOpen] = React.useState(false)
  const [detail, setDetail] = React.useState(null)
  const video = props.video

  const toggle = () => {
    const next = !open
    setOpen(next)
    // 同时让主区域盖上这条的全文：右侧面板的列表也能触发，不依赖左侧组件。
    if (next) {
      api('/api/keyuyu/select', { method: 'POST', body: JSON.stringify({ bvid: video.bvid }) }).catch(() => {})
    }
    if (next && detail === null && video.status === 'done') {
      api(`/api/keyuyu/video?bvid=${encodeURIComponent(video.bvid)}`)
        .then(payload => setDetail(payload.video))
        .catch(() => setDetail({ summaries: {}, audio: {} }))
    }
  }

  const summaries = detail && detail.summaries ? detail.summaries : {}
  const audio = detail && detail.audio ? detail.audio : {}

  return h('div', { className: 'kyu-video' },
    h('div', { className: 'kyu-video-head', onClick: toggle },
      h('span', { className: 'kyu-video-title' }, `${open ? '▾' : '▸'} ${video.title}`),
      h('span', { className: 'kyu-meta' }, `${video.owner ? video.owner.name : ''} · ${humanDuration(video.duration)}`),
      h('span', { className: `kyu-tag ${video.status === 'done' ? 'ok' : 'warn'}` }, video.status === 'done' ? '已看' : video.status),
      props.onDelete === undefined ? null : h('button', {
        className: 'kyu-btn danger',
        style: { padding: '0 8px', fontSize: '11px' },
        onClick: event => { event.stopPropagation(); props.onDelete(video) },
      }, '删除')),
    h('div', { className: 'kyu-meta' }, `${video.bvid} · ${humanDate(video.pubdate)} · 弹幕 ${video.counts ? video.counts.danmaku : 0} 条 · 评论 ${video.counts ? video.counts.comments : 0} 条`),
    open ? h('div', { className: 'kyu-summary' },
      KINDS.map(kind => {
        const text = summaries[kind]
        const hasText = typeof text === 'string' && text.trim() !== ''
        const hasAudio = Boolean(audio[kind])
        if (!hasText && !hasAudio) return null
        return h('details', { key: kind, open: kind === 'video' },
          h('summary', null, LABELS[kind]),
          hasAudio && hasText
            ? h(KaraokeAudio, { bvid: video.bvid, kind, text })
            : hasText ? h('p', null, text)
              : h('audio', { controls: true, preload: 'none', src: `/api/keyuyu/audio?bvid=${encodeURIComponent(video.bvid)}&kind=${kind}` }))
      })) : null)
}

/**
 * 设置页顶部那句话：总结现在走哪条路。
 * @param {object | null} state 宿主 state
 * @returns {string} 人话
 */
function modelHint(state) {
  const model = state && state.model
  if (model === undefined || model === null) return '正在确认模型…'
  if (model.source === 'harness') {
    const route = model.provider === '' ? '（还没选到具体模型）' : `${model.provider} / ${model.model}`
    return `用 Harness 已登录的模型：${route} —— 不用另填密钥。`
  }
  return '现在走接口模式：下面填地址与密钥。登录过 DeepSeek 的话不用填，直接在设置里选「用 Harness 的模型」。'
}

/**
 * 设置页主体。
 * props.preset 只给测试用：直接带一份 state 进来，跳过首屏拉取。
 */
function KeyuyuPage(props) {
  const preset = props && props.preset ? props.preset : null
  const [state, setState] = React.useState(preset)
  const [draft, setDraft] = React.useState(preset ? preset.settings : null)
  const [status, setStatus] = React.useState('')
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [bvid, setBvid] = React.useState('')
  const [upMid, setUpMid] = React.useState('')
  const [upName, setUpName] = React.useState('')
  const [zoneRid, setZoneRid] = React.useState('')
  const [tick, setTick] = React.useState(0)
  const [preview, setPreview] = React.useState({ busy: false, url: '', error: '' })

  const applyState = React.useCallback(payload => {
    setState(payload)
    setDraft(previous => previous === null ? payload.settings : previous)
  }, [])

  React.useEffect(() => {
    ensureStyle()
    let alive = true
    api('/api/keyuyu/state').then(payload => { if (alive) applyState(payload) }).catch(err => { if (alive) setError(err.message) })
    return () => { alive = false }
  }, [applyState])

  const running = state !== null && state.running
  const preparing = state !== null && state.preparing === true
  React.useEffect(() => {
    if (!running && !preparing && tick === 0) return
    const timer = setTimeout(() => {
      api('/api/keyuyu/state').then(payload => {
        setState(payload)
        setTick(value => value + 1)
      }).catch(() => { /* 轮询失败保持上一帧 */ })
    }, running || preparing ? 2500 : 12000)
    return () => clearTimeout(timer)
  }, [running, preparing, tick])

  if (draft === null) {
    return h('div', { className: 'kyu-root' },
      h('div', { className: 'kyu-hero' },
        h('img', { className: 'kyu-hero-mark', src: LOGO_URL, alt: '刻鱼鱼' }),
        h('div', null,
          h('h2', null, '刻鱼鱼'),
          h('p', null, error === '' ? '正在读取鱼塘…' : error))))
  }

  const patch = next => setDraft(previous => ({ ...previous, ...next }))
  const patchLimits = next => setDraft(previous => ({ ...previous, limits: { ...previous.limits, ...next } }))
  const patchBili = next => setDraft(previous => ({ ...previous, bili: { ...previous.bili, ...next } }))

  const save = async () => {
    setBusy(true)
    setError('')
    setStatus('')
    try {
      const payload = await api('/api/keyuyu/settings', { method: 'POST', body: JSON.stringify(draft) })
      setState(previous => ({ ...previous, settings: payload.settings, missing: payload.missing }))
      setDraft(payload.settings)
      setStatus('设置已保存')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const playPreview = async () => {
    setPreview(previous => {
      if (previous.url !== '') URL.revokeObjectURL(previous.url)
      return { busy: true, url: '', error: '' }
    })
    try {
      const response = await fetch('/api/keyuyu/tts/preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ speedFactor: draft.ttsSpeedFactor, pauseSeconds: draft.ttsPause }),
      })
      if (!response.ok) throw new Error(`合成失败 HTTP ${response.status}`)
      const blob = await response.blob()
      const url = URL.createObjectURL(blob)
      setPreview({ busy: false, url, error: '' })
      const audio = new Audio(url)
      try {
        const notify = () => {
          const rest = Number.isFinite(audio.duration) ? (audio.duration - audio.currentTime) * 1000 : 4000
          petSpeak(Math.max(400, rest))
        }
        audio.addEventListener('play', notify)
        audio.addEventListener('playing', notify)
        audio.addEventListener('pause', () => petSpeak(0))
        audio.addEventListener('ended', () => petSpeak(0))
      } catch (error) { /* 忽略 */ }
      audio.play().catch(() => { /* 浏览器拦自动播放时，点下面的播放器即可 */ })
    } catch (error) {
      setPreview({ busy: false, url: '', error: error instanceof Error ? error.message : String(error) })
    }
  }

  const test = async target => {
    setBusy(true)
    setError('')
    setStatus('')
    try {
      const payload = await api('/api/keyuyu/test', { method: 'POST', body: JSON.stringify({ target }) })
      setStatus(payload.message)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const prepare = async () => {
    setError('')
    setStatus('')
    try {
      const payload = await api('/api/keyuyu/prepare', { method: 'POST', body: '{}' })
      setStatus(payload.message)
      setTick(value => value + 1)
    } catch (err) {
      setError(err.message)
    }
  }

  const fish = async () => {
    setError('')
    setStatus('')
    try {
      const payload = await api('/api/keyuyu/fish', { method: 'POST', body: JSON.stringify({}) })
      setStatus(payload.message)
      setTick(value => value + 1)
    } catch (err) {
      setError(err.message)
    }
  }

  const watch = async () => {
    setError('')
    setStatus('')
    const id = (bvid.match(/BV[0-9A-Za-z]{10}/) || [bvid.trim()])[0]
    try {
      const payload = await api('/api/keyuyu/watch', { method: 'POST', body: JSON.stringify({ bvid: id }) })
      setStatus(payload.message)
      setBvid('')
      setTick(value => value + 1)
    } catch (err) {
      setError(err.message)
    }
  }

  const toggleZone = rid => {
    const zones = draft.zones.includes(rid) ? draft.zones.filter(item => item !== rid) : [...draft.zones, rid]
    patch({ zones })
  }

  const addUp = () => {
    const mid = upMid.trim()
    if (!/^\d+$/.test(mid)) {
      setError('UP 主的 mid 只能是数字（在 UP 主主页地址里）')
      return
    }
    if (draft.ups.some(up => up.mid === mid)) {
      setError('这个 UP 主已经在列表里了')
      return
    }
    patch({ ups: [...draft.ups, { mid, name: upName.trim() || mid }] })
    setUpMid('')
    setUpName('')
    setError('')
  }

  const removeUp = mid => patch({ ups: draft.ups.filter(up => up.mid !== mid) })

  const presets = (state && state.settings && state.settings.zonePresets) || []
  const videos = (state && state.videos) || []
  const rounds = (state && state.rounds) || []
  const events = (state && state.events) || []
  const missing = (state && state.missing) || []

  return h('div', { className: 'kyu-root' },
    h('div', { className: 'kyu-hero' },
      h('img', { className: 'kyu-hero-mark', src: LOGO_URL, alt: '刻鱼鱼' }),
      h('div', null,
        h('h2', null, '刻鱼鱼'),
        h('p', null, '玉衡星替你看视频：听音轨、读弹幕与评论，再把重点说给你听。'))),

    missing.length > 0 ? h('div', { className: 'kyu-card' },
      h('h3', null, '还差这些设置'),
      h('div', { className: 'kyu-hint' }, missing.join('、'))) : null,

    h('div', { className: 'kyu-columns' },

      // —————————————— 左栏：模型 / 识别 / 账号 / 订阅 ——————————————
      h('div', { className: 'kyu-col' },

        h('div', { className: 'kyu-card' },
          h('h3', null, '模型（写总结用）'),
          h('div', { className: 'kyu-hint' }, modelHint(state)),
          h('div', { className: 'kyu-grid' },
            h(Field, { id: 'kyu-api-base', label: '接口地址（仅接口模式）', value: draft.apiBase, placeholder: 'https://api.deepseek.com/v1', onChange: value => patch({ apiBase: value }) }),
            h(Field, { id: 'kyu-api-key', label: '接口密钥（接口模式才需要，留空 = 不修改）', type: 'password', value: draft.apiKey, placeholder: 'sk-…', onChange: value => patch({ apiKey: value }) }),
            h(Field, { id: 'kyu-chat-model', label: '接口模式的模型名', value: draft.chatModel, onChange: value => patch({ chatModel: value }) })),
          h('div', { className: 'kyu-row', style: { marginTop: '10px' } },
            h('button', { className: 'kyu-btn', onClick: () => test('model'), disabled: busy }, '测试模型'),
            h('button', { className: 'kyu-btn', onClick: () => test('ai'), disabled: busy }, '测试接口'))),

        h('div', { className: 'kyu-card' },
          h('h3', null, '语音识别'),
          h('div', { className: 'kyu-grid' },
            h(Select, {
              id: 'kyu-asr-provider', label: '识别方式', value: draft.asrProvider,
              options: [
                { value: 'caps', label: 'CapsWriter 本地服务（中文更准）' },
                { value: 'local', label: '本地 whisper（离线、免费）' },
                { value: 'api', label: '接口 /audio/transcriptions' },
              ],
              hint: 'CapsWriter 没在跑时会按下面的目录自动启动；whisper 首次要下载约 375 MB。',
              onChange: value => patch({ asrProvider: value }),
            }),
            h(Field, { id: 'kyu-asr-base', label: '识别地址（留空同接口地址）', value: draft.asrBase, placeholder: '留空复用接口地址', onChange: value => patch({ asrBase: value }) }),
            h(Field, { id: 'kyu-asr-model', label: '识别模型', value: draft.asrModel, onChange: value => patch({ asrModel: value }) }),
            draft.asrProvider === 'caps' ? h(Field, {
              id: 'kyu-caps-addr', label: 'CapsWriter 地址', value: draft.capsAddr,
              placeholder: '127.0.0.1:6016',
              hint: '服务端默认监听 6016 端口。',
              onChange: value => patch({ capsAddr: value }),
            }) : null,
            draft.asrProvider === 'caps' ? h(Field, {
              id: 'kyu-caps-dir', label: 'CapsWriter 目录', value: draft.capsDir,
              placeholder: '例如 D:\\CapsWriter-Offline',
              hint: '换机器时把整个目录拷过去，填这里；里面要有 start_server.exe。',
              onChange: value => patch({ capsDir: value }),
            }) : null,
            draft.asrProvider === 'caps' ? h(Select, {
              id: 'kyu-caps-autostart', label: '连不上时自动启动', value: draft.capsAutoStart ? 'on' : 'off',
              options: [
                { value: 'off', label: '关（推荐：双击「启动刻鱼鱼识别」）' },
                { value: 'on', label: '开（会弹黑框）' },
              ],
              hint: 'Windows 上从程序里拉 CapsWriter 一定会带出黑框，藏不掉；双击启动器才是后台静默。',
              onChange: value => patch({ capsAutoStart: value === 'on' }),
            }) : null,
            draft.asrProvider === 'local' ? h(Select, {
              id: 'kyu-whisper-model', label: '本地模型', value: draft.whisperModel,
              options: [
                { value: 'tiny', label: 'tiny（75 MB，最快）' },
                { value: 'base', label: 'base（141 MB）' },
                { value: 'small-q5_1', label: 'small-q5_1（181 MB，推荐）' },
                { value: 'small', label: 'small（465 MB，最准）' },
              ],
              onChange: value => patch({ whisperModel: value }),
            }) : null),
          h('div', { className: 'kyu-row', style: { marginTop: '10px' } },
            draft.asrProvider === 'caps' ? h('button', {
              className: 'kyu-btn', onClick: () => test('caps'), disabled: busy,
            }, '测试识别') : null,
            draft.asrProvider === 'local' ? h('button', {
              className: 'kyu-btn', onClick: prepare, disabled: busy || preparing,
            }, preparing ? '准备中…' : '准备本地识别') : null,
            h('span', { className: 'kyu-hint' }, draft.asrProvider === 'local'
              ? '本地识别需要 ffmpeg + whisper + 模型，点左边按钮一起准备。'
              : '识别与合成可以填同一个网关，也可以用各自的地址。'))),

        h('div', { className: 'kyu-card' },
          h('h3', null, 'B 站凭据'),
          h('div', { className: 'kyu-grid' },
            h(Field, {
              id: 'kyu-sessdata', label: 'SESSDATA' + (draft.bili.SESSDATAConfigured ? '（已保存）' : ''), type: 'password',
              value: draft.bili.SESSDATA, placeholder: '留空表示不修改', onChange: value => patchBili({ SESSDATA: value }),
            }),
            h(Field, {
              id: 'kyu-bili-jct', label: 'bili_jct' + (draft.bili.bili_jctConfigured ? '（已保存）' : ''), type: 'password',
              value: draft.bili.bili_jct, placeholder: '留空表示不修改', onChange: value => patchBili({ bili_jct: value }),
            }),
            h(Field, {
              id: 'kyu-buvid3', label: 'buvid3' + (draft.bili.buvid3Configured ? '（已保存）' : ''), type: 'password',
              value: draft.bili.buvid3, placeholder: '留空表示不修改', onChange: value => patchBili({ buvid3: value }),
            })),
          h('div', { className: 'kyu-row', style: { marginTop: '10px' } },
            h('button', { className: 'kyu-btn', onClick: () => test('bili'), disabled: busy }, '测试 B 站'),
            h('span', { className: 'kyu-hint' }, '浏览器登录 B 站后，从开发者工具的 Cookie 里复制这三项。'))),

        h('div', { className: 'kyu-card' },
          h('h3', null, '订阅分区'),
          h('div', { className: 'kyu-row' },
            presets.map(zone => h('button', {
              key: zone.rid,
              className: `kyu-chip ${draft.zones.includes(zone.rid) ? 'on' : ''}`,
              onClick: () => toggleZone(zone.rid),
            }, zone.name))),
          h('div', { className: 'kyu-row', style: { marginTop: '10px' } },
            h('input', {
              style: { width: '110px', padding: '6px 9px', borderRadius: '8px', border: '1px solid rgba(127,127,127,.3)', background: 'rgba(255,255,255,.06)', color: 'inherit' },
              placeholder: '自定义分区号',
              value: zoneRid,
              onChange: event => setZoneRid(event.target.value),
            }),
            h('button', {
              className: 'kyu-btn',
              onClick: () => {
                const rid = Number(zoneRid.trim())
                if (!Number.isInteger(rid) || rid <= 0) { setError('分区号只能是正整数'); return }
                if (!draft.zones.includes(rid)) patch({ zones: [...draft.zones, rid] })
                setZoneRid('')
                setError('')
              },
            }, '加入'),
            h('span', { className: 'kyu-hint' }, draft.zones.length === 0 ? '还没有订阅任何分区' : `已订阅：${draft.zones.join('、')}`))),

        h('div', { className: 'kyu-card' },
          h('h3', null, '订阅 UP 主（只看长视频）'),
          draft.ups.length === 0 ? h('div', { className: 'kyu-empty' }, '还没有订阅 UP 主') : h('div', { className: 'kyu-row' },
            draft.ups.map(up => h('span', { key: up.mid, className: 'kyu-tag ok', style: { display: 'inline-flex', gap: '6px', alignItems: 'center' } },
              `${up.name} (${up.mid})`,
              h('button', { className: 'kyu-btn danger', style: { padding: '0 6px', fontSize: '11px' }, onClick: () => removeUp(up.mid) }, '×')))),
          h('div', { className: 'kyu-row', style: { marginTop: '10px' } },
            h('input', {
              style: { width: '130px', padding: '6px 9px', borderRadius: '8px', border: '1px solid rgba(127,127,127,.3)', background: 'rgba(255,255,255,.06)', color: 'inherit' },
              placeholder: 'UP 主 mid（数字）', value: upMid, onChange: event => setUpMid(event.target.value),
            }),
            h('input', {
              style: { width: '140px', padding: '6px 9px', borderRadius: '8px', border: '1px solid rgba(127,127,127,.3)', background: 'rgba(255,255,255,.06)', color: 'inherit' },
              placeholder: '备注名（可留空）', value: upName, onChange: event => setUpName(event.target.value),
            }),
            h('button', { className: 'kyu-btn', onClick: addUp }, '添加')))
      ),

      // —————————————— 右栏：合成 / 朗读 / 怎么养 / 鱼塘 ——————————————
      h('div', { className: 'kyu-col' },

        h('div', { className: 'kyu-card' },
          h('h3', null, '语音合成'),
          h('div', { className: 'kyu-grid' },
            h(Select, {
              id: 'kyu-tts-provider', label: '合成方式', value: draft.ttsProvider,
              options: [
                { value: 'gptsovits', label: 'GPT-SoVITS（本地、自有音色）' },
                { value: 'indextts', label: 'IndexTTS2（本地、克隆音色、慢）' },
                { value: 'openai', label: 'OpenAI 兼容 /audio/speech' },
              ],
              hint: '本地引擎要先启动它自己的服务；多个地址用逗号分隔会分块并行。',
              onChange: value => patch({ ttsProvider: value }),
            }),
            h(Field, { id: 'kyu-tts-base', label: '合成地址（留空同接口地址）', value: draft.ttsBase, placeholder: '例如 http://127.0.0.1:9882', onChange: value => patch({ ttsBase: value }) }),
            draft.ttsProvider === 'gptsovits' ? h(Field, {
              id: 'kyu-tts-ref-gsv', label: '音色参考音频（3~10 秒 wav）', value: draft.ttsRefAudio,
              placeholder: '例如 D:\\keqing\\5-wav32k\\某条.wav',
              hint: '参考音频只用来定音色，主体来自加载的权重。',
              onChange: value => patch({ ttsRefAudio: value }),
            }) : null,
            draft.ttsProvider === 'gptsovits' ? h(Field, {
              id: 'kyu-tts-prompt', label: '参考音频文本（那段音频里说的原话）',
              value: draft.ttsPromptText || '', placeholder: '例如 说出你想要的报酬吧，因为那是你应当收取的。',
              hint: '必须和参考音频逐字一致，否则音色会飘。',
              onChange: value => patch({ ttsPromptText: value }),
            }) : null,
            draft.ttsProvider === 'gptsovits' ? h(Select, {
              id: 'kyu-tts-lang', label: '合成语种', value: draft.ttsLang || 'zh',
              options: [
                { value: 'zh', label: '中文' },
                { value: 'en', label: '英文' },
                { value: 'ja', label: '日文' },
                { value: 'auto', label: '自动（按参考音频）' },
              ],
              onChange: value => patch({ ttsLang: value }),
            }) : null,
            draft.ttsProvider === 'gptsovits' ? h(Select, {
              id: 'kyu-tts-api', label: '接口版本', value: draft.ttsApiVersion || 'v1',
              options: [
                { value: 'v1', label: 'v1（老 api.py，单句）' },
                { value: 'v2', label: 'v2（api_v2.py，支持批量）' },
              ],
              hint: 'v2pro 用 v2；批量推理只在 v2 下生效。',
              onChange: value => patch({ ttsApiVersion: value }),
            }) : null,
            draft.ttsProvider === 'gptsovits' ? h(Field, {
              id: 'kyu-tts-batch', label: '批量大小（v2）', type: 'number',
              value: String(draft.ttsBatchSize || 8),
              hint: '16 GB 显存实测 8~24 都能跑，16 以后收益很小。',
              onChange: value => patch({ ttsBatchSize: Number(value) }),
            }) : null,
            draft.ttsProvider === 'gptsovits' ? h(Field, {
              id: 'kyu-tts-steps', label: '采样步数（v5dev）', type: 'number',
              value: String(draft.ttsSteps || 32),
              hint: '官方默认 32；降步数只省扩散那几秒。',
              onChange: value => patch({ ttsSteps: Number(value) }),
            }) : null,
            h(Field, { id: 'kyu-tts-model', label: '合成模型（接口模式）', value: draft.ttsModel, onChange: value => patch({ ttsModel: value }) }),
            h(Field, {
              id: 'kyu-tts-voice', label: '音色名（按角色名）', value: draft.ttsVoice,
              placeholder: 'keqing',
              hint: '填当前角色名；换角色就跟着改。',
              onChange: value => patch({ ttsVoice: value }),
            }),
            draft.ttsProvider === 'indextts' ? h(Select, {
              id: 'kyu-tts-emo-mode', label: '情绪来源', value: draft.ttsEmoMode,
              options: [
                { value: '0', label: '跟随参考音频（最稳）' },
                { value: '2', label: '用情绪向量' },
              ],
              onChange: value => patch({ ttsEmoMode: value }),
            }) : null,
            draft.ttsProvider === 'indextts' ? h(Field, {
              id: 'kyu-tts-emo-vector', label: '情绪向量（8 个 0~1）',
              value: draft.ttsEmoVector, placeholder: '0,0,0,0,0,0,0,0.8',
              hint: '喜,怒,哀,惧,厌恶,低落,惊喜,平静。',
              onChange: value => patch({ ttsEmoVector: value }),
            }) : null)),

        h('div', { className: 'kyu-card' },
          h('h3', null, '朗读参数'),
          h('div', { className: 'kyu-grid' },
            h(Slider, {
              id: 'kyu-tts-speed', label: '语速（1 = 原生）', value: draft.ttsSpeedFactor ?? 1,
              min: 0.8, max: 1.2, step: 0.01,
              hint: '觉得快就往左拉；0.95 比原生慢 5%。',
              onChange: value => patch({ ttsSpeedFactor: value }),
            }),
            h(Slider, {
              id: 'kyu-tts-pause', label: '句间停顿（秒）', value: draft.ttsPause ?? 0.3,
              min: 0.2, max: 0.8, step: 0.05,
              hint: '官方默认 0.3；拉大后句子之间更有呼吸感。',
              onChange: value => patch({ ttsPause: value }),
            }),
            h(Select, {
              id: 'kyu-tts-kinds', label: '合成哪些', value: draft.ttsKinds,
              options: [
                { value: 'review', label: '只合成「刻鱼鱼点评」' },
                { value: 'all', label: '五类全合成' },
              ],
              hint: '五类全合更慢；本地 v2pro 大概四到六分钟。',
              onChange: value => patch({ ttsKinds: value }),
            })),
          h('div', { className: 'kyu-row', style: { marginTop: '10px' } },
            h('button', {
              type: 'button', className: 'kyu-btn', disabled: preview.busy, onClick: playPreview,
            }, preview.busy ? '正在合成…' : '预览当前效果'),
            preview.error === '' ? null : h('span', { className: 'kyu-error' }, preview.error)),
          preview.url === '' ? null : h('audio', {
            controls: true, src: preview.url, style: { width: '100%', marginTop: '6px' },
          })),

        h('div', { className: 'kyu-card' },
          h('h3', null, '怎么养'),
          h('div', { className: 'kyu-grid' },
            h(Field, { id: 'kyu-per-zone', label: '每个分区每轮看几个', value: String(draft.limits.perZone), onChange: value => patchLimits({ perZone: Number(value) || 0 }) }),
            h(Field, { id: 'kyu-per-up', label: '每个 UP 每轮看几个', value: String(draft.limits.perUp), onChange: value => patchLimits({ perUp: Number(value) || 0 }) }),
            h(Field, { id: 'kyu-min-duration', label: 'UP 长视频最短分钟数', value: String(draft.limits.minDurationMin), onChange: value => patchLimits({ minDurationMin: Number(value) || 0 }) }),
            h(Field, { id: 'kyu-max-videos', label: '每轮最多看几个', value: String(draft.limits.maxVideosPerRun), onChange: value => patchLimits({ maxVideosPerRun: Number(value) || 1 }) }),
            h(Field, { id: 'kyu-max-minutes', label: '单个视频最多转写分钟数', value: String(draft.limits.maxMinutes), onChange: value => patchLimits({ maxMinutes: Number(value) || 1 }) })),
          h('div', { className: 'kyu-row', style: { marginTop: '10px' } },
            h('label', { className: 'kyu-row', style: { gap: '6px' } },
              h('input', { type: 'checkbox', checked: draft.autoTts, onChange: event => patch({ autoTts: event.target.checked }) }),
              '自动合成语音'),
            h('label', { className: 'kyu-row', style: { gap: '6px' } },
              h('input', { type: 'checkbox', checked: draft.personaEnabled, onChange: event => patch({ personaEnabled: event.target.checked }) }),
              '让刻晴说话'))),

        h('div', { className: 'kyu-card' },
          h('h3', null, '鱼塘'),
          h('div', { className: 'kyu-hint', style: { marginBottom: '8px' } },
            '左侧边栏按天整理鱼塘；点条目会在对话里生成一张总结卡。右侧面板可以单独打开当阅读区。'),
          h('div', { className: 'kyu-row' },
            h('button', {
              className: 'kyu-btn',
              onClick: () => {
                if (typeof openPond !== 'function') {
                  window.alert('右侧鱼塘还没接上。\n\n请先点左侧的「＋新会话」打开一个会话，再回到这里点一次。')
                  return
                }
                try { openPond() } catch (err) {
                  window.alert('打不开右侧鱼塘：' + ((err && err.message) ? err.message : String(err)) +
                    '\n\n右侧面板必须依附在一个会话上：请先点左侧「＋新会话」，再回来点一次。')
                }
              },
              disabled: false,
            }, '在右侧打开鱼塘'),
            h('span', { className: 'kyu-hint' }, videos.length === 0 ? '鱼塘还是空的' : `已经看过 ${videos.length} 个视频`))))
    ),

    h('div', { className: 'kyu-save-bar' },
      h('button', { className: 'kyu-btn primary', onClick: save, disabled: busy }, busy ? '保存中…' : '保存设置'),
      status === '' ? null : h('span', { className: 'kyu-tag ok' }, status),
      error === '' ? null : h('span', { className: 'kyu-error' }, error)),

    h('div', { className: 'kyu-hint', style: { paddingTop: '4px' } },
      '视频与音频保存在 ', (state && state.settings && state.settings.dataDir) || 'Harness 主目录', ' 下。'))
}

/** 右侧面板的 tab 类型与打开入口；没有右侧面板时为 null。 */
const POND_KIND = 'keyuyu-pond'
const POND_ID = '@keyuyu/dsh-keyuyu/pond'
let openPond = null

/**
 * 左侧点中的那一条。左右两个组件在同一个插件实例里，用一个极小的订阅器
 * 把「点了哪条」传过去，不引入额外的全局状态。
 */
const selection = {
  bvid: null,
  /** 最近一次选过的：关掉详情后主区域停在这条上，而不是把所有卡片又铺开。 */
  last: null,
  listeners: new Set(),
  set(bvid) {
    if (typeof bvid === 'string' && bvid !== '') selection.last = bvid
    if (selection.bvid === bvid) return
    selection.bvid = bvid
    for (const listener of [...selection.listeners]) listener()
  },
  subscribe(listener) {
    selection.listeners.add(listener)
    return () => { selection.listeners.delete(listener) }
  },
}

/** 订阅当前选中的 bvid。 */
function useSelection() {
  const [bvid, setBvid] = React.useState(selection.bvid)
  React.useEffect(() => selection.subscribe(() => setBvid(selection.bvid)), [])
  return bvid
}

/** 主区域该展开哪一条：当前选中的，没选中就是最近选过的。 */
function useActiveBvid() {
  const [bvid, setBvid] = React.useState(selection.last)
  React.useEffect(() => selection.subscribe(() => setBvid(selection.bvid ?? selection.last)), [])
  return bvid
}

/** 一条视频属于哪一天（按抓回来的时间，取不到就退回发布时间）。 */
function dayLabel(video) {
  const raw = typeof video.createdAt === 'string' && video.createdAt !== ''
    ? video.createdAt
    : (Number(video.pubdate) > 0 ? new Date(Number(video.pubdate) * 1000) : undefined)
  const date = raw === undefined ? undefined : new Date(raw)
  if (date === undefined || Number.isNaN(date.getTime())) return '未知日期'
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日`
}

/** 把鱼塘按天分组；宿主已按抓取时间倒序，这里保持顺序。 */
function groupByDay(videos) {
  const groups = new Map()
  for (const video of videos) {
    const day = dayLabel(video)
    if (groups.has(day)) groups.get(day).push(video)
    else groups.set(day, [video])
  }
  return [...groups.entries()].map(([day, items]) => ({ day, items }))
}

/**
 * 中间区域的「阅读」视图：显示左侧鱼塘当前选中的那条视频。
 * 由 conversation.view 页签承载（和「聊天」「轨迹」并列），不弹窗、不占右栏。
 */
function ReaderView() {
  const bvid = useActiveBvid()
  const [record, setRecord] = React.useState(null)
  const [error, setError] = React.useState('')

  React.useEffect(() => {
    if (bvid === null || bvid === undefined) return undefined
    let alive = true
    setRecord(null)
    setError('')
    api(`/api/keyuyu/video?bvid=${encodeURIComponent(bvid)}`)
      .then(payload => { if (alive) setRecord(payload.video) })
      .catch(err => { if (alive) setError(err.message) })
    return () => { alive = false }
  }, [bvid])

  if (bvid === null || bvid === undefined) {
    return h('div', { className: 'kyu-card', style: { margin: '24px auto', maxWidth: '720px' } },
      h('div', { className: 'kyu-empty' }, '左侧鱼塘点一条视频，这里就会显示它的总结与音频。'))
  }
  if (error !== '') return h('div', { className: 'kyu-card', style: { margin: '24px auto', maxWidth: '720px' } }, h('div', { className: 'kyu-error' }, error))
  if (record === null) return h('div', { className: 'kyu-card', style: { margin: '24px auto', maxWidth: '720px' } }, h('div', { className: 'kyu-empty' }, '正在读取…'))

  return h('div', { className: 'kyu-card', style: { margin: '18px auto', maxWidth: '860px' } },
    h('div', { style: { fontSize: '17px', fontWeight: 700, lineHeight: 1.4, marginBottom: '4px' } }, record.title),
    h('div', { className: 'kyu-meta', style: { marginBottom: '10px' } },
      `${record.owner ? record.owner.name : ''} · ${humanLength(record.duration)} · 弹幕 ${record.counts ? record.counts.danmaku : 0} 条 · 评论 ${record.counts ? record.counts.comments : 0} 条`),
    h('div', { className: 'kyu-summary' },
      KINDS.map(kind => {
        const text = record.summaries ? record.summaries[kind] : undefined
        if (typeof text !== 'string' || text.trim() === '') return null
        const hasAudio = Boolean(record.audio && record.audio[kind])
        return h('details', { key: kind, open: true },
          h('summary', null, LABELS[kind]),
          hasAudio ? h(KaraokeAudio, { bvid: record.bvid, kind, text }) : h('p', null, text))
      })))
}

/** 右侧面板里被点中的那一条：五类总结 + 音频。 */
function VideoDetail(props) {
  const [record, setRecord] = React.useState(null)
  const [error, setError] = React.useState('')

  React.useEffect(() => {
    let alive = true
    setRecord(null)
    setError('')
    api(`/api/keyuyu/video?bvid=${encodeURIComponent(props.bvid)}`)
      .then(payload => { if (alive) setRecord(payload.video) })
      .catch(err => { if (alive) setError(err.message) })
    return () => { alive = false }
  }, [props.bvid])

  if (error !== '') return h('div', { className: 'kyu-card' }, h('div', { className: 'kyu-error' }, error))
  if (record === null) return h('div', { className: 'kyu-card' }, h('div', { className: 'kyu-empty' }, '正在读取…'))

  return h('div', { className: 'kyu-card' },
    h('div', { className: 'kyu-row', style: { marginBottom: '8px' } },
      h('b', { style: { flex: 1, minWidth: 0 } }, record.title),
      h('button', { className: 'kyu-btn', onClick: props.onClose }, '关闭')),
    h('div', { className: 'kyu-meta' },
      `${record.owner ? record.owner.name : ''} · ${humanLength(record.duration)} · 弹幕 ${record.counts ? record.counts.danmaku : 0} 条 · 评论 ${record.counts ? record.counts.comments : 0} 条`),
    h('div', { className: 'kyu-summary' },
      KINDS.map(kind => {
        const text = record.summaries ? record.summaries[kind] : undefined
        if (typeof text !== 'string' || text.trim() === '') return null
        const hasAudio = Boolean(record.audio && record.audio[kind])
        return h('details', { key: kind, open: true },
          h('summary', null, LABELS[kind]),
          hasAudio
            ? h(KaraokeAudio, { bvid: record.bvid, kind, text })
            : h('p', null, text))
      })))
}

/**
 * 右侧面板里的鱼塘：按天分组，点开看五类总结与音频。
 * props.preset / props.selected 只给测试用。
 */
function PondBody(props) {
  const preset = props && props.preset ? props.preset : null
  const [state, setState] = React.useState(preset)
  const [error, setError] = React.useState('')
  const [bvid, setBvid] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [pending, setPending] = React.useState(null)
  const [deleting, setDeleting] = React.useState(false)
  const live = useSelection()
  const selected = (props && props.selected) || live || (state && state.selected) || null

  const reload = React.useCallback(() => {
    api('/api/keyuyu/state').then(payload => setState(payload)).catch(err => setError(err.message))
  }, [])

  React.useEffect(() => {
    ensureStyle()
    if (preset !== null) return undefined
    reload()
    const timer = setInterval(reload, 3000)
    return () => clearInterval(timer)
  }, [preset, reload])

  const fish = async () => {
    setBusy(true)
    setError('')
    try {
      await api('/api/keyuyu/fish', { method: 'POST', body: '{}' })
      reload()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const watch = async () => {
    setBusy(true)
    setError('')
    const id = (bvid.match(/BV[0-9A-Za-z]{10}/) || [bvid.trim()])[0]
    try {
      await api('/api/keyuyu/watch', { method: 'POST', body: JSON.stringify({ bvid: id }) })
      setBvid('')
      reload()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const runtime = state || {}
  const videos = runtime.videos || []
  const groups = groupByDay(videos)
  const running = runtime.running === true
  const missing = runtime.missing || []

  /** 弹确认框：items 是这次要删的条目，label 是弹框里显示的那句标题。 */
  const askDelete = (items, label) => setPending({ bvids: items.map(item => item.bvid), label })

  /** 确认删除：删记录 + 音频，然后刷新；删掉的正好是当前选中的就退出详情。 */
  const confirmDelete = async () => {
    if (pending === null || deleting) return
    setDeleting(true)
    setError('')
    try {
      await api('/api/keyuyu/delete', { method: 'POST', body: JSON.stringify({ bvids: pending.bvids }) })
      if (pending.bvids.includes(selected)) {
        selection.set(null)
        api('/api/keyuyu/select', { method: 'POST', body: JSON.stringify({ bvid: null }) }).catch(() => {})
      }
      setPending(null)
      reload()
    } catch (err) {
      setError(err.message)
    } finally {
      setDeleting(false)
    }
  }

  return h('div', { className: 'kyu-pond' },
    h('div', { className: 'kyu-pond-bar' },
      h('button', { className: 'kyu-btn primary', onClick: fish, disabled: busy || running },
        running ? '正在开渔…' : '开渔一轮'),
      h('button', { className: 'kyu-btn', onClick: reload, disabled: busy }, '刷新'),
      h('input', {
        style: { flex: '1 1 140px', minWidth: '120px', padding: '6px 9px', borderRadius: '8px', border: '1px solid rgba(127,127,127,.3)', background: 'rgba(255,255,255,.06)', color: 'inherit' },
        placeholder: 'BV 号 / 视频链接',
        value: bvid,
        onChange: event => setBvid(event.target.value),
      }),
      h('button', { className: 'kyu-btn', onClick: watch, disabled: busy || bvid.trim() === '' }, '看这个')),

    error === '' ? null : h('div', { className: 'kyu-error' }, error),
    missing.length > 0
      ? h('div', { className: 'kyu-hint' }, `还差这些设置：${missing.join('、')}（去 设置 → 刻鱼鱼 填）`)
      : null,
    // 选中一条时只显示那条的详情；没选中才列整天。
    selected !== null
      ? h(VideoDetail, { key: selected, bvid: selected, onClose: () => { selection.set(null); api('/api/keyuyu/select', { method: 'POST', body: JSON.stringify({ bvid: null }) }).catch(() => {}) } })
      : h('div', null,
        groups.length === 0 ? h('div', { className: 'kyu-empty' }, '鱼塘还是空的，点上面的「开渔一轮」。') : null,
        groups.map(group => h('div', { className: 'kyu-day', key: group.day },
      h('div', { className: 'kyu-day-head' },
        h('b', null, group.day),
        h('span', null, `${group.items.length} 个视频`),
        h('button', {
          className: 'kyu-btn danger',
          style: { padding: '0 8px', fontSize: '11px', marginLeft: 'auto' },
          onClick: () => askDelete(group.items, `${group.day}（${group.items.length} 个视频）`),
        }, '删除这一天')),
      group.items.map(video => h(VideoCard, {
        key: video.bvid,
        video,
        onDelete: item => askDelete([item], item.title),
      }))))),

    pending === null ? null : h('div', {
      className: 'kyu-overlay',
      onClick: () => { if (!deleting) setPending(null) },
    },
      h('div', { className: 'kyu-overlay-panel', onClick: event => event.stopPropagation() },
        h('div', { className: 'kyu-overlay-head' }, h('b', null, '删除确认')),
        h('div', { style: { padding: '12px' } },
          h('div', { className: 'kyu-overlay-title' }, pending.label),
          h('p', null, '你确认要删除本条内容？'),
          h('div', { className: 'kyu-row', style: { marginTop: '12px' } },
            h('button', { className: 'kyu-btn danger', disabled: deleting, onClick: confirmDelete }, deleting ? '删除中…' : '确认删除'),
            h('button', { className: 'kyu-btn', disabled: deleting, onClick: () => setPending(null) }, '取消'))))))
}

/** 新建会话的入口；服务不可用时为 null。 */
let newSession = null

/**
 * 左侧边栏的鱼塘：日期当文件夹，展开是当天的视频列表。
 * 当天默认展开，其余默认收起；顶部有搜索与新会话。
 * props.preset 只给测试用。
 */
function PondBrowser(props) {
  const preset = props && props.preset ? props.preset : null
  const [state, setState] = React.useState(preset)
  const [query, setQuery] = React.useState('')
  const [collapsed, setCollapsed] = React.useState({})
  const [error, setError] = React.useState('')

  const reload = React.useCallback(() => {
    api('/api/keyuyu/state').then(payload => setState(payload)).catch(err => setError(err.message))
  }, [])

  React.useEffect(() => {
    ensureStyle()
    if (preset !== null) return undefined
    reload()
    const timer = setInterval(reload, 15000)
    return () => clearInterval(timer)
  }, [preset, reload])

  const videos = (state && state.videos) || []
  const needle = query.trim().toLowerCase()
  const groups = groupByDay(videos)
    .map(group => ({
      ...group,
      items: needle === ''
        ? group.items
        : group.items.filter(video => `${video.title} ${video.owner && video.owner.name ? video.owner.name : ''}`.toLowerCase().includes(needle)),
    }))
    .filter(group => group.items.length > 0)
  const today = dayLabel({ createdAt: new Date().toISOString() })

  return h('div', { className: 'kyu-browser' },
    h('div', { className: 'kyu-browser-head' },
      h('b', null, '鱼塘'),
      h('button', {
        className: 'kyu-btn',
        style: { padding: '3px 9px', fontSize: '12px' },
        onClick: () => { if (typeof newSession === 'function') newSession() },
        disabled: typeof newSession !== 'function',
      }, '＋ 新会话')),
    h('input', {
      className: 'kyu-browser-search',
      placeholder: '搜索标题或 UP 主',
      value: query,
      onChange: event => setQuery(event.target.value),
    }),
    error === '' ? null : h('div', { className: 'kyu-error' }, error),
    groups.length === 0
      ? h('div', { className: 'kyu-empty' }, videos.length === 0 ? '鱼塘还是空的。去右侧面板点「开渔一轮」。' : '没有匹配的视频。')
      : null,
    groups.map(group => {
      // 当天默认展开，其余默认收起；用户点过的按用户的选择。
      const open = collapsed[group.day] === undefined ? group.day === today : collapsed[group.day] === false
      return h('div', { className: 'kyu-fold', key: group.day },
        h('div', {
          className: 'kyu-fold-head',
          onClick: () => setCollapsed(previous => ({ ...previous, [group.day]: open })),
        },
        h('span', { className: 'kyu-caret' }, open ? '▾' : '▸'),
        h('span', { className: 'kyu-fold-name' }, group.day),
        h('span', { className: 'kyu-fold-count' }, String(group.items.length))),
        open ? group.items.map(video => h('div', {
          className: 'kyu-item',
          key: video.bvid,
          title: video.title,
          onClick: () => {
            selection.set(video.bvid)
            if (typeof openPond === 'function') openPond()
          },
        },
        h('span', { className: 'kyu-item-title' }, video.title),
        h('span', { className: 'kyu-item-meta' }, video.status === 'done' ? '已看' : '进行中'))) : null)
    }))
}

/** 主区域展示：左侧点中哪条，就把哪条的全文盖在主区域上。 */
function SelectionOverlay() {
  const [state, setState] = React.useState(null)

  React.useEffect(() => {
    ensureStyle()
    let alive = true
    const load = () => {
      api('/api/keyuyu/state')
        .then(payload => { if (alive) setState(payload) })
        .catch(() => { /* 轮询失败保持上一帧 */ })
    }
    load()
    const timer = setInterval(load, 2000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [])

  const bvid = state && state.selected
  if (typeof bvid !== 'string' || bvid === '') return null

  const close = () => {
    api('/api/keyuyu/select', { method: 'POST', body: JSON.stringify({ bvid: null }) }).catch(() => {})
    setState(previous => (previous === null ? previous : { ...previous, selected: null }))
  }

  return h('div', { className: 'kyu-overlay', onClick: close },
    h('div', {
      className: 'kyu-overlay-panel',
      onClick: event => event.stopPropagation(),
    },
    h('div', { className: 'kyu-overlay-head' },
      h('span', { className: 'kyu-overlay-title' }, '刻鱼鱼 · 鱼塘'),
      h('button', { className: 'kyu-btn', onClick: close }, '关闭')),
    h(VideoDetail, { key: bvid, bvid, onClose: close })))
}

/** 对话里的「视频总结」卡片。先只注册渲染能力，是否写事件由宿主决定。 */
const VIDEO_NODE_KIND = 'keyuyu-video'
/** 中间「阅读」视图的页签 id。 */
const READER_VIEW_ID = 'keyuyu-reader'

/** 头部小按钮：一键切到「阅读」视图。 */
function ReaderActionButton() {
  return h('button', {
    type: 'button',
    className: 'kyu-btn',
    style: { fontSize: '12px', padding: '2px 10px' },
    title: '打开刻鱼鱼阅读视图',
    onClick: () => { activateReaderView() },
  }, '阅读')
}

/**
 * 切到「阅读」页签：DSH 没有对外暴露"激活某个 view"的 API，
 * 这里点一下页签按钮（role=tab，文案=阅读）来触发它自己的 selectView。
 */
function activateReaderView() {
  if (typeof document === 'undefined') return false
  // ① 页签直接可见
  for (const tab of document.querySelectorAll('[role="tab"]')) {
    if ((tab.textContent || '').trim() === '阅读') {
      tab.click()
      return true
    }
  }
  // ② 被折进「更多」菜单：先点开更多，再点「阅读」
  const more = [...document.querySelectorAll('button')].find(button => {
    const text = (button.textContent || '').trim()
    return text === '更多' || text === 'More' || text.startsWith('更多')
  })
  if (more !== undefined) {
    more.click()
    setTimeout(() => {
      const item = [...document.querySelectorAll('button, [role="menuitem"]')]
        .find(node => (node.textContent || '').trim() === '阅读')
      if (item !== undefined) item.click()
    }, 60)
    return true
  }
  return false
}

/**
 * 卡片数据归一：事件里的快照与鱼塘记录字段不完全一样
 * （owner 一边是字符串、一边是对象，计数一边平铺、一边在 counts 里）。
 * @param {object} raw 事件数据或鱼塘记录
 */
function cardView(raw) {
  const summaries = raw.summaries !== null && typeof raw.summaries === 'object' ? raw.summaries : {}
  const audio = raw.audio !== null && typeof raw.audio === 'object' ? raw.audio : {}
  const counts = raw.counts !== null && typeof raw.counts === 'object' ? raw.counts : {}
  const owner = typeof raw.owner === 'string'
    ? raw.owner
    : (raw.owner !== null && typeof raw.owner === 'object' && typeof raw.owner.name === 'string' ? raw.owner.name : '')
  return {
    bvid: String(raw.bvid ?? ''),
    title: String(raw.title || raw.bvid || '视频总结'),
    owner,
    duration: Number(raw.duration ?? 0),
    danmaku: Number(raw.danmaku ?? counts.danmaku ?? 0),
    comments: Number(raw.comments ?? counts.comments ?? 0),
    summaries,
    audio,
    status: typeof raw.status === 'string' ? raw.status : '',
  }
}

/**
 * 渲染器：容错读取节点数据，拿不到就什么都不画。
 *
 * 事件里带的是**点条目那一刻**的快照——那时视频往往还在看，五类总结都还是空的。
 * 所以这里按 bvid 再读一次鱼塘，看完（status 为 done）就停；读不到就用快照。
 * @param {object} props 对话节点渲染参数
 */
function KeyuyuVideoNode(props) {
  const snapshot = (props && props.node && props.node.data) || (props && props.data) || null
  const bvid = snapshot !== null && typeof snapshot === 'object' ? String(snapshot.bvid ?? '') : ''
  const [live, setLive] = React.useState(null)
  const [gone, setGone] = React.useState(false)
  React.useEffect(() => {
    if (bvid === '') return undefined
    let alive = true
    let timer
    const load = () => {
      api(`/api/keyuyu/video?bvid=${encodeURIComponent(bvid)}`).then(payload => {
        if (!alive || payload.video === undefined || payload.video === null) return
        setLive(payload.video)
        if (payload.video.status === 'done' && timer !== undefined) {
          clearInterval(timer)
          timer = undefined
        }
      }).catch(error => {
        // 鱼塘里已经没有这条了（在右侧面板删掉了）：卡片不再渲染。
        // 会话日志本身是只读的，这里只是不再画它。
        if (!alive) return
        if (error instanceof Error && error.message.includes('鱼塘里没有')) {
          setGone(true)
          if (timer !== undefined) {
            clearInterval(timer)
            timer = undefined
          }
        }
      })
    }
    load()
    timer = setInterval(load, 4000)
    return () => {
      alive = false
      if (timer !== undefined) clearInterval(timer)
    }
  }, [bvid])

  const source = live === null ? snapshot : live
  const active = useActiveBvid()
  if (gone) return null
  if (source === null || typeof source !== 'object') return null
  const view = cardView(source)

  // 只有「当前选中的那条」展开，其余折成一行——左边点哪条，主区域就只显示哪条。
  if (active !== null && active !== '' && active !== view.bvid) {
    const open = () => {
      selection.set(view.bvid)
      api('/api/keyuyu/select', { method: 'POST', body: JSON.stringify({ bvid: view.bvid }) }).catch(() => {})
    }
    return h('button', { className: 'kyu-folded', type: 'button', onClick: open },
      h('span', { className: 'kyu-folded-title' }, `刻鱼鱼 · ${view.title}`),
      h('span', { className: 'kyu-folded-hint' }, '点开看这条'))
  }

  return h('div', { className: 'kyu-card' },
    h('div', { className: 'kyu-overlay-head' },
      h('span', { className: 'kyu-overlay-title' }, `刻鱼鱼 · ${view.title}`)),
    h('div', { className: 'kyu-meta' },
      [view.owner, humanLength(view.duration), `弹幕 ${view.danmaku} 条`, `评论 ${view.comments} 条`]
        .filter(part => part !== '')
        .join(' · ')),
    view.status !== '' && view.status !== 'done'
      ? h('div', { className: 'kyu-hint' }, '还在看，总结出来会自动补上。')
      : null,
    h('div', { className: 'kyu-summary' },
      KINDS.map(kind => {
        const text = view.summaries[kind]
        if (typeof text !== 'string' || text.trim() === '') return null
        return h('details', { key: kind, open: true },
          h('summary', null, LABELS[kind]),
          view.audio[kind]
            ? h(KaraokeAudio, { bvid: view.bvid, kind, text })
            : h('p', null, text))
      })))
}

/** 对话节点定义：把 `keyuyu/video` 事件折成一张卡片。 */
const videoNodeDefinition = {
  kind: VIDEO_NODE_KIND,
  target: 'chat',
  match: event => {
    if (event === null || typeof event !== 'object') return null
    if (event.type !== 'keyuyu/video') return null
    const data = event.data
    if (data === null || typeof data !== 'object' || typeof data.bvid !== 'string') return null
    return { id: data.bvid, role: 'start' }
  },
  start: (_context, match) => (match && match.event ? match.event.data : null),
  update: context => context.state,
  buildViewNode: context => {
    const start = context.start ?? (context.matches ? context.matches[0] : undefined)
    const data = context.state ?? (start === undefined || start === null ? null : start.event.data)
    if (data === null || data === undefined || start === undefined) return null
    return {
      key: context.key,
      kind: VIDEO_NODE_KIND,
      id: context.id,
      target: 'chat',
      anchorSeq: start.event.seq,
      location: start.location,
      visibility: 'visible',
      data,
    }
  },
}

/** 侧边栏图标：刻鱼鱼自己的立绘头像（尺寸由所在容器决定，见 .kyu-logo）。 */
function KeyuyuMark() {
  return h('img', { className: 'kyu-logo', src: LOGO_URL, alt: '刻鱼鱼' })
}

/** 侧边栏名称。 */
function KeyuyuName() {
  return h('span', { style: { fontWeight: 600, letterSpacing: '.02em' } }, '刻鱼鱼')
}

function PetPage() {
  const [status, setStatus] = React.useState(null)
  const [error, setError] = React.useState('')

  const refresh = React.useCallback(() => {
    api('/api/pet/status').then(setStatus).catch(e => setError(e.message || String(e)))
  }, [])

  React.useEffect(() => {
    refresh()
    const timer = setInterval(refresh, 5000)
    return () => clearInterval(timer)
  }, [refresh])

  const save = patch => api('/api/keyuyu/settings', { method: 'POST', body: JSON.stringify(patch) })
    .then(refresh).catch(e => setError(e.message || String(e)))
  const control = action => api('/api/pet/' + action, { method: 'POST', body: '{}' })
    .then(refresh).catch(e => setError(e.message || String(e)))

  const running = !!(status && status.running)
  const row = (label, value) => h('div', { className: 'kyu-field', key: label },
    h('label', null, label), h('div', null, value))

  return h('div', { className: 'kyu-root' },
    h('div', { className: 'kyu-hero' },
      h('div', { className: 'kyu-hero-mark' }, '🐾'),
      h('div', null,
        h('h2', null, '桌宠'),
        h('p', null, '副屏上的刻晴：随刻鱼鱼一起启动。'))),
    h('div', { className: 'kyu-card' },
      h('h3', null, '状态'),
      h('div', { className: 'kyu-grid' },
        row('运行', running ? '● 正在运行' : '○ 未运行'),
        row('侧车', status && status.pythonPid ? 'pid ' + status.pythonPid : '—'),
        row('端口', status ? status.httpPort + ' / ' + (status.bridge || '—') : '—')),
      error ? h('p', { className: 'kyu-hint' }, error) : null),
    h('div', { className: 'kyu-card' },
      h('h3', null, '开关'),
      h('div', { className: 'kyu-grid' },
        h('label', { className: 'kyu-field', style: { flexDirection: 'row', gap: 8 } },
          h('input', { type: 'checkbox', checked: !!(status && status.enabled), onChange: e => save({ petEnabled: e.target.checked }) }),
          h('span', null, '随刻鱼鱼启动')),
        h('div', { className: 'kyu-field' },
          h('label', null, '模型'),
          h('select', { value: (status && status.model) || 'keyuyu', onChange: e => save({ petModel: e.target.value }) },
            [['keyuyu', '刻鱼鱼'], ['Hiyori', 'Hiyori'], ['Mao', 'Mao']]
              .map(([m, label]) => h('option', { key: m, value: m }, label))))),
      h('div', { style: { display: 'flex', gap: 8, marginTop: 12 } },
        h('button', { className: 'kyu-folded', onClick: () => control('start') }, '现在打开'),
        h('button', { className: 'kyu-folded', onClick: () => control('stop') }, '现在关闭'))))
}

/** 浏览器半的插件入口。 */
function apply(ctx) {
  ensureStyle()
  hookPetSpeak()
  if (typeof document !== 'undefined') document.title = '刻鱼鱼'
  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'keyuyu',
    order: 90,
    label: '刻鱼鱼',
  }, KeyuyuPage))
  // 侧边栏品牌：本 bundle 的 patch 关掉了官方品牌行，这里占住同一个座位。
  // 座位是 single 的：万一官方行还在（补丁尚未重载），注册会失败，忽略即可，
  // 品牌是外观，不值得让整个插件失败。
  const brand = (name, Component) => {
    try {
      ctx.slots.inject(name, () => ctx.slots.register({ name }, Component))
    } catch { /* 座位已被占用：保持官方外观 */ }
  }
  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'keyuyu-pet',
    order: 91,
    label: '桌宠',
  }, PetPage))
  brand('sidebar.brand.mark', KeyuyuMark)
  brand('sidebar.brand.name', KeyuyuName)

  // 右侧停靠面板的鱼塘：服务同样晚于插件激活，要等它出现再挂，不能只试一次。
  const setupRightPanel = () => {
    try {
      const tabs = ctx.get('sidebarRightTabs')
      const right = ctx.get('sidebarRight')
      if (tabs === undefined || right === undefined) return false
      ctx.effect(() => tabs.register({
        id: POND_ID,
        kind: POND_KIND,
        priority: 'extension',
        patterns: ['dsh-resource://keyuyu/**'],
        canOpen: address => address.startsWith('dsh-resource://keyuyu/'),
        title: () => '鱼塘',
      }), 'keyuyu: pond tab type')
      ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
        name: 'sidebar.right.pane.tab',
        key: POND_ID,
      }, PondBody))
      openPond = () => {
        let lastError = null
        try {
          right.openTab(POND_KIND)
          return
        } catch (error) { lastError = error }
        try {
          right.openResource('dsh-resource://keyuyu/pond')
          return
        } catch (error) { lastError = error }
        throw lastError ?? new Error('右侧面板没有可用的打开方式')
      }
      return true
    } catch (error) {
      console.warn('[keyuyu] 右侧面板接入失败:', error.message)
      return false
    }
  }
  if (!setupRightPanel()) {
    const timer = setInterval(() => {
      if (setupRightPanel()) clearInterval(timer)
    }, 1000)
    ctx.effect(() => () => clearInterval(timer), 'keyuyu: right panel retry')
  }

  // 左侧鱼塘点条目时（ui-workspace 广播 keyuyu:open），只同步选中项；阅读走浮层。
  // 这样"点一下就能读"，不必先 设置 → 鱼塘 → 再点。
  if (typeof window !== 'undefined') {
    const openFromSidebar = event => {
      const bvid = event && event.detail ? event.detail.bvid : null
      if (typeof bvid !== 'string' || bvid === '') return
      // 同步选中项，并切到中间「阅读」视图。
      selection.set(bvid)
      if (!activateReaderView()) {
        // 页签还没渲染（例如没有会话）时稍后再试一次。
        setTimeout(() => activateReaderView(), 300)
      }
    }
    window.addEventListener('keyuyu:open', openFromSidebar)
    ctx.effect(() => () => window.removeEventListener('keyuyu:open', openFromSidebar), 'keyuyu: sidebar open')
  }
  // 左侧「工作区」座位不在这里注册：它由 ui-workspace 的鱼塘组件占据。
  // 两个插件都往同一个 single 座位注册会互相抢，谁先占就先渲染谁的，
  // 这里让位给 ui-workspace（见 packages/client/ui-workspace/src/client/rows/KeyuyuPond.tsx）。

  // 中间的「阅读」视图：作为 conversation.view 的一个页签（和聊天并列）。
  // 左侧鱼塘点条目 → 切到这个页签显示文章。
  // 不要在这里 get('uiConversation') 做前置判断：服务晚于插件激活，
  // 加判断会导致注册被整体跳过（第一版就是这么失败的）。
  // slots.inject 本来就是为"晚到的槽位"准备的，交给它自己等。
  try {
    ctx.slots.inject('conversation.view', () => ctx.slots.register({
      name: 'conversation.view',
      id: READER_VIEW_ID,
      label: '阅读',
      order: 60,
    }, ReaderView))
  } catch (error) {
    console.warn('[keyuyu] 阅读视图注册失败:', error && error.message ? error.message : error)
  }
  // 头部「视图操作」按钮：DSH 只有在存在这类按钮时才按宽度展开页签条，
  // 否则只显示「聊天」、其余折进「更多」。这个按钮同时也是手动切到阅读的入口。
  try {
    ctx.slots.inject('conversation.session.header.views.actions', () => ctx.slots.register({
      name: 'conversation.session.header.views.actions',
      id: 'keyuyu-reader-action',
      order: 90,
    }, ReaderActionButton))
  } catch (error) {
    console.warn('[keyuyu] 阅读按钮注册失败:', error && error.message ? error.message : error)
  }

  // 对话里的视频总结卡片：先只注册「怎么画」，不写任何事件。
  // 对话服务同样是后来才激活的，所以这里等它出现再注册，不能只试一次。
  try {
    let registered = false
    const registerNode = () => {
      const conversation = ctx.get('uiConversation')
      if (conversation === undefined || conversation.events === undefined
        || typeof conversation.events.register !== 'function') return false
      conversation.events.register(videoNodeDefinition)
      ctx.slots.inject('conversation.chat.node', () => ctx.slots.register({
        name: 'conversation.chat.node',
        key: VIDEO_NODE_KIND,
      }, KeyuyuVideoNode))
      return true
    }
    registered = registerNode()
    if (!registered) {
      const timer = setInterval(() => {
        if (registerNode()) clearInterval(timer)
      }, 1000)
      ctx.effect(() => () => clearInterval(timer), 'keyuyu: video node retry')
    }
  } catch (error) {
    console.warn('[keyuyu] 对话卡片注册失败:', error.message)
  }

  // 左侧点了条目（宿主记下 selected）后，把它写进主区域正开着的会话，
  // 卡片由上面的 keyuyu-video 渲染器画出来。同一条只写一次：再点它就只是
  // 把已存在的那张卡展开，不会多叠一张。
  try {
    const written = new Set()
    const tick = () => {
      // 服务是后来才激活的，每次轮询都重新取，不能只在 apply 时取一次。
      const sessions = ctx.get('sessions')
      api('/api/keyuyu/state').then(state => {
        const bvid = state && state.selected
        if (typeof bvid !== 'string' || bvid === '') return
        // 右侧面板与对话卡片都跟着宿主的 selected 走，三处只有一个真相。
        selection.set(bvid)
        if (written.has(bvid)) return
        const snapshot = sessions && sessions.list ? sessions.list.getSnapshot() : null
        const byId = snapshot && snapshot.byId ? snapshot.byId : {}
        const entries = Object.values(byId)
        const current = entries.find(entry =>
          entry !== null && typeof entry === 'object' && Number(entry.retainedBy && entry.retainedBy.mainView) > 0)
        if (current === undefined) return
        written.add(bvid)
        api('/api/keyuyu/show', {
          method: 'POST',
          body: JSON.stringify({ bvid, sessionId: String(current.id) }),
        }).catch(error => {
          console.warn('[keyuyu] 写对话卡片失败:', error.message)
          written.delete(bvid)
        })
      }).catch(() => { /* 轮询失败保持原样 */ })
    }
    const timer = setInterval(tick, 2000)
    ctx.effect(() => () => clearInterval(timer), 'keyuyu: show into conversation')
    tick()
  } catch (error) {
    console.warn('[keyuyu] 写卡片初始化失败:', error.message)
  }

  // 主区域展示暂不走覆盖层：用户要的是「像工作区那样换页」，不是弹窗。
  // 后续实现方式见 Remark：把视频做成一类会话内容（点条目 = 打开带该总结的会话）。

  // 新会话：沿用 Harness 的 sessions 服务；服务或工作区不可用时不显示按钮。
  try {
    const sessions = ctx.get('sessions')
    const workspaces = ctx.get('workspaces')
    if (sessions !== undefined && workspaces !== undefined) {
      newSession = () => {
        try {
          const snapshot = workspaces.list.getSnapshot()
          const workspaceId = snapshot.ids[0]
          if (workspaceId === undefined) return
          Promise.resolve(sessions.create({ workspaceId })).catch(() => { /* 创建失败保持原样 */ })
        } catch { /* 新会话不可用 */ }
      }
    }
  } catch { /* 新会话不可用 */ }
}

// `__test` 只给本包测试用：让 SSR 直接渲染右侧鱼塘、并验证按天分组的纯函数。
module.exports = { apply, inject: ['slots'], name: 'keyuyu-client', __test: { PondBody, PondBrowser, groupByDay, dayLabel, videoNodeDefinition, KeyuyuVideoNode, cardView, KeyuyuMark, selection } }
return module.exports; } });
