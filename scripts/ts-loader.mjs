/**
 * 测试用的最小 TypeScript loader：把 .ts/.tsx 用仓库已装的 typescript 转译成 ESM。
 *
 * 只为 `npm run web:test` 服务——前端源码里没有运行时依赖 TS 的测试框架，
 * 不值得为纯函数单测再装一套构建链。
 */
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

import ts from 'typescript'

export async function load(url, context, nextLoad) {
  if (!url.endsWith('.ts') && !url.endsWith('.tsx')) {
    return nextLoad(url, context)
  }

  const filename = fileURLToPath(url)
  const source = await readFile(filename, 'utf8')
  const { outputText } = ts.transpileModule(source, {
    fileName: filename,
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      // 单文件转译没有类型信息，必须让 TS 自己擦除纯类型 import（如 betSlipMath 的 MatchCard）
      verbatimModuleSyntax: false,
      jsx: ts.JsxEmit.ReactJSX,
    },
  })
  return { format: 'module', source: outputText, shortCircuit: true }
}
