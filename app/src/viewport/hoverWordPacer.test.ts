import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HOVER_WORD_BUDGET_MS, HOVER_WORD_REST_MAX_MS, HOVER_WORD_REST_MS, HoverWordPacer } from './hoverWordPacer'

describe('HoverWordPacer', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  /** A pacer whose pick takes `cost` ms and whose refresh asks again, as the viewport does. */
  function setup(cost: number) {
    const s = { cost, clock: 0, picks: 0, shown: [] as (string | null)[] }
    const pick = (): string => { s.picks++; s.clock += s.cost; return `word ${s.picks}` }
    const move = (): void => { s.shown.push(pacer.ask(pick)) }
    const pacer = new HoverWordPacer(move, () => s.clock)
    return { s, move, pacer }
  }

  it('answers every move while the pick is quick', () => {
    const { s, move } = setup(HOVER_WORD_BUDGET_MS)
    move(); move(); move()
    expect(s.shown).toEqual(['word 1', 'word 2', 'word 3'])
    vi.runAllTimers()
    expect(s.picks).toBe(3)
  })

  it('picks once at rest after a slow pick, and shows no word meanwhile', () => {
    const { s, move } = setup(HOVER_WORD_BUDGET_MS + 1)
    move()
    for (let i = 0; i < 5; i++) { move(); vi.advanceTimersByTime(HOVER_WORD_REST_MS - 1) }
    expect(s.picks).toBe(1)
    vi.advanceTimersByTime(1)
    expect(s.shown).toEqual(['word 1', null, null, null, null, null, 'word 2'])
    vi.runAllTimers()
    expect(s.picks).toBe(2)
  })

  it('waits twice as long as the pick took, up to a limit', () => {
    for (const [cost, rest] of [[100, 200], [5_000, HOVER_WORD_REST_MAX_MS]] as const) {
      const { s, move } = setup(cost)
      move(); move()
      vi.advanceTimersByTime(rest - 1)
      expect(s.picks).toBe(1)
      vi.advanceTimersByTime(1)
      expect(s.picks).toBe(2)
    }
  })

  it('goes back to every move once the pick is quick again', () => {
    const { s, move } = setup(HOVER_WORD_BUDGET_MS + 1)
    move()
    s.cost = 1
    move()
    vi.runAllTimers()
    move()
    expect(s.shown).toEqual(['word 1', null, 'word 2', 'word 3'])
  })

  it('asks nothing after a cancel', () => {
    const { s, move, pacer } = setup(HOVER_WORD_BUDGET_MS + 1)
    move(); move()
    pacer.cancel()
    vi.runAllTimers()
    expect(s.picks).toBe(1)
  })
})
