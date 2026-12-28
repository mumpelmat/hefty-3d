#!/usr/bin/env node
// Sets the version the repository carries, everywhere it is written down.
//
//   node scripts/set-version.mjs X.Y.Z [--files-only]
//
// What a released build shows comes from the tag: the release workflow stamps
// it into the app, the web app, the updater and the command-line tools. These
// fields are what saved files and mesh exports name, what a build without a
// tag falls back to, and what the recorded fixtures compare against, so they
// move together before a release.
//
// The current version is `[workspace.package] version` in Cargo.toml. The USDZ
// golden holds the version inside a zip and is written by its own test, which
// takes a cargo build; `--files-only` leaves it out. The changelog and
// docs/releases/X.Y.Z.md are written by hand.

import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const filesOnly = args.includes('--files-only')
const next = args.find((a) => !a.startsWith('--'))

function fail(message) {
  console.error(`set-version: ${message}`)
  process.exit(1)
}

if (next === undefined || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(next)) {
  fail('usage: node scripts/set-version.mjs X.Y.Z [--files-only]')
}

const read = (path) => readFileSync(join(root, path), 'utf8')
const current = /\[workspace\.package\]\s*\nversion = "([^"]+)"/.exec(read('Cargo.toml'))?.[1]
if (current === undefined) fail('Cargo.toml has no [workspace.package] version')
if (current === next) fail(`the repository is at ${next} already`)

const old = current.replaceAll('.', '\\.')
const transcripts = 'crates/api/tests/transcripts'
/** Path, what to replace (group 1 is kept), and how often at least. */
const edits = [
  ['Cargo.toml', new RegExp(`(\\[workspace\\.package\\]\\s*\\nversion = ")${old}(?=")`, 'g')],
  ['shells/tauri/src-tauri/Cargo.toml', new RegExp(`^(version = ")${old}(?=")`, 'gm')],
  ['shells/tauri/src-tauri/tauri.conf.json', new RegExp(`^(  "version": ")${old}(?=")`, 'gm')],
  ['app/package.json', new RegExp(`^(  "version": ")${old}(?=")`, 'gm')],
  ['README.md', new RegExp(`(unofficial fork of Hew, version |^Version )${old}\\b`, 'gm')],
  // A lockfile's own crates are the packages without a `source` line.
  ...['Cargo.lock', 'crates/release-gate/Cargo.lock', 'shells/tauri/src-tauri/Cargo.lock'].map((path) => [
    path,
    new RegExp(`(\\[\\[package\\]\\]\\nname = "[^"]+"\\nversion = ")${old}(?="\\n(?!source))`, 'g'),
  ]),
  ...readdirSync(join(root, transcripts))
    .filter((name) => name.endsWith('.json') && read(`${transcripts}/${name}`).includes(`"version": "${current}"`))
    .map((name) => [`${transcripts}/${name}`, new RegExp(`("version": ")${old}(?=")`, 'g')]),
]

// All of them are worked out before the first is written: a file whose shape
// changed stops the run with nothing half done.
const written = edits.map(([path, pattern]) => {
  const before = read(path)
  const after = before.replace(pattern, `$1${next}`)
  if (after === before) fail(`${path} does not carry ${current} where it is expected. Nothing was changed.`)
  return [path, after]
})
for (const [path, text] of written) writeFileSync(join(root, path), text)
console.log(`set-version: ${current} -> ${next} in ${written.length} files`)

if (!filesOnly) {
  execFileSync('cargo', ['test', '-p', 'mesh-export', '--test', 'usdz_golden'], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, REGENERATE_GOLDEN: '1' },
  })
}
console.log(`Still to write by hand: CHANGELOG.md and docs/releases/${next}.md.`)
