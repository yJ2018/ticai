/** `node --import ./scripts/ts-test-register.mjs` 入口：注册 TS 转译 loader。 */
import { register } from 'node:module'

register('./ts-loader.mjs', import.meta.url)
