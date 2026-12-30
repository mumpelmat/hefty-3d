import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { QuickTips, tipProps } from './QuickTips'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms))
const tip = () => screen.queryByRole('tooltip')?.textContent ?? null
const over = (name: string) => fireEvent.pointerOver(screen.getByRole('button', { name }).firstElementChild!)

function Two() {
  return (
    <QuickTips>
      <button type="button" {...tipProps('First one')}><i />A</button>
      <button type="button" {...tipProps('Second one')}><i />B</button>
      <button type="button"><i />C</button>
    </QuickTips>
  )
}

it('comes after a moment, and the next one at once', () => {
  render(<Two />)
  over('A')
  expect(tip()).toBeNull()
  wait(200)
  expect(tip()).toBe('First one')
  over('B')
  expect(tip()).toBe('Second one')
  over('C')
  expect(tip()).toBeNull()
  wait(1000)
  expect(tip()).toBeNull()
})

it('raises nothing for a pointer passing by, and goes when the button is pressed', () => {
  render(<Two />)
  over('A')
  wait(60)
  over('C')
  wait(1000)
  expect(tip()).toBeNull()
  over('A')
  wait(200)
  fireEvent.pointerDown(screen.getByRole('button', { name: 'A' }))
  expect(tip()).toBeNull()
})

it('leaves the reason of a held document to the title', () => {
  expect(tipProps('Text', 'Held')).toEqual({ title: 'Held' })
  expect(tipProps('Text')).toEqual({ 'data-tip': 'Text' })
})

it('stands beside the content, over no other control in it', () => {
  render(<QuickTips beside><div data-testid="rail"><button type="button" {...tipProps('Move (M)')}><i />A</button></div></QuickTips>)
  const box = (left: number, top: number, width: number, height: number) => () => new DOMRect(left, top, width, height)
  screen.getByTestId('rail').getBoundingClientRect = box(0, 0, 94, 600)
  screen.getByRole('button', { name: 'A' }).getBoundingClientRect = box(9, 100, 36, 32)
  over('A')
  wait(200)
  expect(screen.getByRole('tooltip')).toHaveStyle({ left: '100px', top: '116px' })
})
