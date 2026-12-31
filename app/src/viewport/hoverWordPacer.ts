/**
 * When the cursor chip asks what a click takes. The answer is a pick of its
 * own, and in a large model that pick can take longer than a frame: asked on
 * every pointer move it would make the pointer drag. So an answer that came
 * slowly makes the next one wait until the pointer rests, twice as long as
 * the pick took, so a slow hand is not held up either. An answer within the
 * budget goes back to one per move.
 *
 * While it waits the chip says no word at all: an old word would name what
 * the pointer has already left.
 */
export const HOVER_WORD_BUDGET_MS = 8
/** The shortest and the longest rest a slow pick asks for. */
export const HOVER_WORD_REST_MS = 60
export const HOVER_WORD_REST_MAX_MS = 400

export class HoverWordPacer {
  /** What the last pick took, ms. */
  private cost = 0
  private resting = false
  private timer: ReturnType<typeof setTimeout> | null = null

  /** `refresh` publishes the chip again, for the pointer where it rests. */
  constructor(private readonly refresh: () => void, private readonly now: () => number = () => performance.now()) {}

  /** `pick`'s answer, or null while the pointer has to rest first. */
  ask<T>(pick: () => T): T | null {
    this.cancel()
    if (this.cost > HOVER_WORD_BUDGET_MS && !this.resting) {
      this.timer = setTimeout(() => {
        this.timer = null
        this.resting = true
        try {
          this.refresh()
        } finally {
          this.resting = false
        }
      }, Math.min(Math.max(this.cost * 2, HOVER_WORD_REST_MS), HOVER_WORD_REST_MAX_MS))
      return null
    }
    const start = this.now()
    const answer = pick()
    this.cost = this.now() - start
    return answer
  }

  /** Drop a waiting question: the chip is hidden, or shows something else. */
  cancel(): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
  }
}
