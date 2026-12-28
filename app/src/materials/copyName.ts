/** The first name `taken` does not hold: "Oak copy", "Oak copy 2", … `of`
 *  writes the words, in the app's language. */
export function copyName(name: string, taken: ReadonlySet<string>, of: (name: string, n: number) => string): string {
  for (let n = 1; ; n++) {
    const next = of(name, n)
    if (!taken.has(next)) return next
  }
}
