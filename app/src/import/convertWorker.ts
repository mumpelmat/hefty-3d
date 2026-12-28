/** The worker `convertForImport` reads one file in (see `convertImport.ts`). */
import init, * as kernel from '../wasm/pkg/wasm_api.js'
import { convertImport, type ConvertKernel, type ConvertRequest, type Converted } from './convertImport'

export type ConvertAnswer = { ok: true; value: Converted } | { ok: false; name: string; message: string }

const port = self as unknown as {
  onmessage: ((ev: MessageEvent<ConvertRequest>) => void) | null
  postMessage(answer: ConvertAnswer, transfer?: Transferable[]): void
}

port.onmessage = (ev) => {
  void (async () => {
    try {
      await init({ module_or_path: new URL('../wasm/pkg/wasm_api_bg.wasm', import.meta.url) })
      const value = convertImport(kernel as unknown as ConvertKernel, ev.data)
      const buffers = [value.bytes, ...(value.ghost === null ? [] : Object.values(value.ghost))]
      port.postMessage({ ok: true, value }, [...new Set(buffers.map((b: Uint8Array | Float32Array | Uint32Array) => b.buffer as ArrayBuffer))])
    } catch (err) {
      port.postMessage({
        ok: false,
        name: err instanceof Error ? err.name : '',
        message: err instanceof Error ? err.message : String(err),
      })
    }
  })()
}
