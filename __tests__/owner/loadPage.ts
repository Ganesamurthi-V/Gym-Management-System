import { readFileSync } from 'node:fs'
import ts from 'typescript'

/**
 * Vitest cannot parse .tsx here (tsconfig keeps JSX), so a server page is transpiled by hand and
 * its imports are answered from `modules`. JSX becomes plain `{ type, props }` objects.
 */
export function loadPage<T>(path: string, modules: Record<string, unknown>): T {
  const js = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText
  const module = { exports: {} as Record<string, unknown> }
  const React = {
    createElement: (type: unknown, props: object | null, children?: unknown) => ({ type, props: { ...props, children } }),
  }
  const require = (name: string) => {
    if (name === 'react') return { Suspense: 'suspense' }
    if (!(name in modules)) throw new Error(`Unmocked import in ${path}: ${name}`)
    return modules[name]
  }
  new Function('require', 'module', 'exports', 'React', js)(require, module, module.exports, React)
  return module.exports.default as T
}
