/**
 * 刻鱼鱼的错误类型。全部带中文可读消息，界面直接展示。
 * @module @keyuyu/dsh-keyuyu/host/errors
 */

/** 养鱼流程本身的失败（不是网络也不是接口）。 */
export class SummaryError extends Error {
  /**
   * @param {string} message
   * @param {{ cause?: unknown }} [options]
   */
  constructor(message, options = {}) {
    super(message, options)
    this.name = 'SummaryError'
  }
}

/** 设置不完整。 */
export class ConfigError extends Error {
  /**
   * @param {string} message
   * @param {string[]} [missing]
   */
  constructor(message, missing = []) {
    super(message)
    this.name = 'ConfigError'
    this.missing = missing
  }
}
