/* oxlint-disable lingui/no-unlocalized-strings -- test fixtures: catalog text */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// The open-time notice strings in the German and Arabic catalogs (S14).
// Wording is Fable's ruling (prose/open-notice-de-ar.md, and B6, B7, B8 of
// prose/batch-rulings-ultra-e4048ad2.md); none of it is edited to fit an
// implementation. Catalog ids are the English ICU plural strings.

const { parsePo } = await import('../../scripts/po.mjs')
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function catalog(locale: string): Map<string, string> {
  const text = readFileSync(resolve(root, 'locales', locale, 'messages.po'), 'utf8')
  return new Map((parsePo(text) as Array<{ msgid: string; msgstr: string }>).map((e) => [e.msgid, e.msgstr]))
}

const UNTANGLE_ID =
  '{n, plural, one {# group was nested inside itself, so Hefty moved it to the top level. Nothing was deleted.} other {# groups were nested inside themselves, so Hefty moved them to the top level. Nothing was deleted.}}'
const TWO_GROUPS_ID =
  '{n, plural, one {# item was listed more than once in the file’s groups, so Hefty kept it in one place. Nothing was deleted.} other {# items were listed more than once in the file’s groups, so Hefty kept each in one place. Nothing was deleted.}}'

const de = catalog('de')
const ar = catalog('ar')

describe('open notice, German', () => {
  it('untangle (unchanged ruling)', () => {
    expect(de.get(UNTANGLE_ID)).toBe(
      '{n, plural, one {# Gruppe war in sich selbst verschachtelt, daher hat Hefty sie auf die oberste Ebene verschoben. Es wurde nichts gelöscht.} other {# Gruppen waren in sich selbst verschachtelt, daher hat Hefty sie auf die oberste Ebene verschoben. Es wurde nichts gelöscht.}}',
    )
  })
  it('two groups (B6)', () => {
    expect(de.get(TWO_GROUPS_ID)).toBe(
      '{n, plural, one {# Element war in den Gruppen der Datei mehrfach aufgeführt, daher hat Hefty es an einer Stelle belassen. Es wurde nichts gelöscht.} other {# Elemente waren in den Gruppen der Datei mehrfach aufgeführt, daher hat Hefty jedes an einer Stelle belassen. Es wurde nichts gelöscht.}}',
    )
  })
  it('bar label (B8)', () => {
    expect(de.get('File notice')).toBe('Hinweis zur Datei')
  })
})

describe('open notice, Arabic (zero reads as few)', () => {
  it('untangle (B7 recast)', () => {
    const fewText = 'نقل Hefty # مجموعات إلى المستوى الأعلى لأنها كانت متداخلة داخل نفسها. لم يُحذف شيء.'
    expect(ar.get(UNTANGLE_ID)).toBe(
      `{n, plural, zero {${fewText}} one {نقل Hefty مجموعة واحدة إلى المستوى الأعلى لأنها كانت متداخلة داخل نفسها. لم يُحذف شيء.} two {نقل Hefty مجموعتين إلى المستوى الأعلى لأنهما كانتا متداخلتين داخل نفسيهما. لم يُحذف شيء.} few {${fewText}} many {نقل Hefty # مجموعة إلى المستوى الأعلى لأنها كانت متداخلة داخل نفسها. لم يُحذف شيء.} other {نقل Hefty # مجموعة إلى المستوى الأعلى لأنها كانت متداخلة داخل نفسها. لم يُحذف شيء.}}`,
    )
  })
  it('two groups (B7)', () => {
    const fewText = 'أبقى Hefty # عناصر، كلًّا في مكان واحد، لأنها كانت مدرجة أكثر من مرة في مجموعات الملف. لم يُحذف شيء.'
    expect(ar.get(TWO_GROUPS_ID)).toBe(
      `{n, plural, zero {${fewText}} one {أبقى Hefty عنصرًا واحدًا في مكان واحد لأنه كان مدرجًا أكثر من مرة في مجموعات الملف. لم يُحذف شيء.} two {أبقى Hefty عنصرين، كلًّا في مكان واحد، لأنهما كانا مدرجين أكثر من مرة في مجموعات الملف. لم يُحذف شيء.} few {${fewText}} many {أبقى Hefty # عنصرًا، كلًّا في مكان واحد، لأنها كانت مدرجة أكثر من مرة في مجموعات الملف. لم يُحذف شيء.} other {أبقى Hefty # عنصر، كلًّا في مكان واحد، لأنها كانت مدرجة أكثر من مرة في مجموعات الملف. لم يُحذف شيء.}}`,
    )
  })
  it('bar label (B8)', () => {
    expect(ar.get('File notice')).toBe('ملاحظة حول الملف')
  })
})
