/**
 * convertForImport — the page's side of reading a file for File ▸ Import into
 * the open model: one worker per file, ended with it.
 */
import { t } from '@lingui/core/macro'
import { convertImport, type Converted, type ConvertKernel, type ConvertRequest } from './convertImport'
import type { ConvertAnswer } from './convertWorker'

export type { Converted } from './convertImport'

/** Rejects with the importer's own error for a file it refuses. */
export async function convertForImport(req: ConvertRequest): Promise<Converted> {
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- typeof tag
  if (typeof Worker === 'undefined') {
    // No workers (the unit tests): the page's own kernel reads the file.
    return convertImport((await import('../wasm/pkg/wasm_api.js')) as unknown as ConvertKernel, req)
  }
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- module specifier
  const worker = new Worker(new URL('./convertWorker.ts', import.meta.url), { type: 'module' })
  try {
    const answer = await new Promise<ConvertAnswer>((resolve, reject) => {
      worker.onmessage = (ev: MessageEvent<ConvertAnswer>) => resolve(ev.data)
      worker.onerror = (ev) => reject(new Error(ev.message))
      // Copied, not transferred: the page still needs the file when it turns
      // out to become the document itself.
      worker.postMessage(req)
    })
    if (answer.ok) return answer.value
    // A trap in the worker's kernel: the page's own is unharmed.
    // oxlint-disable-next-line lingui/no-unlocalized-strings -- error name
    if (answer.name === 'RuntimeError') throw new Error(t`Hefty stopped while reading the file. It may need more memory than Hefty can use.`)
    throw new Error(answer.message)
  } finally {
    worker.terminate()
  }
}
