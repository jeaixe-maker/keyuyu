/**
 * 刻鱼鱼：宿主侧的小工具（路径、原子写、HTTP 辅助）。
 * @module @keyuyu/dsh-keyuyu/host/util
 */

import { homedir } from 'node:os'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/** Harness 主目录：桌面版与 CLI 都通过 DSH_HOME 暴露。 */
export function dshHome() {
  return process.env.DSH_HOME ?? join(homedir(), '.dsh')
}

/** 刻鱼鱼的数据目录，位于 Harness 主目录下，避免污染用户工作区。 */
export function defaultDataDir() {
  return join(dshHome(), 'keyuyu')
}

/**
 * 读取一个 JSON 文件，缺失时返回 fallback。
 * @param {string} file
 * @param {unknown} fallback
 * @returns {Promise<any>}
 */
export async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return fallback
    throw error
  }
}

/**
 * 原子写入：先写临时文件再 rename，避免半截文件。
 * @param {string} file
 * @param {unknown} value
 */
export async function writeJsonAtomic(file, value) {
  await mkdir(dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  await rename(temporary, file)
}

/**
 * 原子写入二进制文件。
 * @param {string} file
 * @param {Uint8Array} bytes
 */
export async function writeBytesAtomic(file, bytes) {
  await mkdir(dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`
  await writeFile(temporary, bytes)
  await rename(temporary, file)
}

/** 一段文本的字符数，用作进度与成本的粗略度量。 */
export function charCount(text) {
  return typeof text === 'string' ? text.length : 0
}

/** 截断长文本，保留语义边界。 */
export function clip(text, limit) {
  const value = typeof text === 'string' ? text : ''
  if (value.length <= limit) return value
  const head = value.slice(0, limit)
  // 优先在句子边界截断（。！？；\n），退而求其次在逗号处，
  // 都没有才硬截——避免把「2026年1」这种词从中间切掉。
  const lastStop = Math.max(
    head.lastIndexOf('。'), head.lastIndexOf('！'), head.lastIndexOf('？'),
    head.lastIndexOf('；'), head.lastIndexOf('\n'),
  )
  if (lastStop >= limit * 0.6) return head.slice(0, lastStop + 1)
  const lastComma = Math.max(head.lastIndexOf('，'), head.lastIndexOf('、'), head.lastIndexOf(','))
  if (lastComma >= limit * 0.6) return `${head.slice(0, lastComma)}…`
  return `${head}…`
}

/** 毫秒转「x 分 y 秒」。 */
export function formatDuration(seconds) {
  const total = Math.max(0, Math.round(seconds))
  const minutes = Math.floor(total / 60)
  return minutes > 0 ? `${minutes} 分 ${total % 60} 秒` : `${total} 秒`
}


/**
 * 去掉「（音）」这类"听音猜测"标记（含全角/半角、重复多次）。
 * 早期提示词会让模型给不确定的专名加这个标记，实际用下来既影响阅读、又会被 TTS 念出来，
 * 机主明确不需要：保留原名即可。
 * @param {string} text
 * @returns {string}
 */
export function stripPhoneticMarks(text) {
  if (typeof text !== 'string') return ''
  return text
    .replace(/[（(]\s*音\s*[）)]/gu, '')
    .replace(/[（(]\s*\?\s*[）)]/gu, '')   // 顺手清掉「（?）」这种同类标记
    .replace(/[ \t]{2,}/gu, ' ')
    .replace(/\s+([，。！？、；：])/gu, '$1')
    .trim()
}
