// The version fields a build without a release tag falls back to. They move
// together, with scripts/set-version.mjs.
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const read = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')

it('every version field carries the version of Cargo.toml', () => {
  const version = /\[workspace\.package\]\s*\nversion = "([^"]+)"/.exec(read('Cargo.toml'))?.[1]
  expect(version).toMatch(/^\d+\.\d+\.\d+$/)
  const found = {
    'app/package.json': JSON.parse(read('app/package.json')).version,
    'shells/tauri/src-tauri/tauri.conf.json': JSON.parse(read('shells/tauri/src-tauri/tauri.conf.json')).version,
    'shells/tauri/src-tauri/Cargo.toml': /^version = "([^"]+)"/m.exec(read('shells/tauri/src-tauri/Cargo.toml'))?.[1],
    'README.md': /unofficial fork of Hew, version (\d+\.\d+\.\d+)/.exec(read('README.md'))?.[1],
  }
  expect(found).toEqual(Object.fromEntries(Object.keys(found).map((path) => [path, version])))
})
