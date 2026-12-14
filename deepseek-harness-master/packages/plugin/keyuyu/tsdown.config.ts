/**
 * 刻鱼鱼的产物是手写的，不参与仓库的 tsc + tsdown 流水线。
 *
 * 宿主半是纯 ESM JavaScript（`lib/index.js` 与 `lib/host/*.js`），
 * 浏览器半是手写的 lazy-CJS bundle（`lib/client.js`）。两者都直接提交进仓库，
 * 所以两条构建面都返回空入口（`{ entry: '' }`），让 tsdown 跳过这个包。
 */
import type { UserConfig } from 'tsdown'

/**
 * 跳过本包的打包步骤。
 * @returns 空入口配置，tsdown 据此移除该包。
 */
export default function keyuyuTsdown(): UserConfig {
  return { entry: '' }
}
