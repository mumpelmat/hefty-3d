import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { TagField } from './TagField'

function field(over: Partial<React.ComponentProps<typeof TagField>> = {}) {
  const onAdd = vi.fn()
  render(<TagField label="Add tag" options={() => ['Roof', 'Walls', 'Walls/Inner']} taken={[]} onAdd={onAdd} {...over} />)
  return { onAdd, input: screen.getByRole('combobox', { name: 'Add tag' }) }
}
const rows = () => screen.queryAllByRole('option').map((o) => o.textContent)

describe('TagField', () => {
  it('lists the tags the model has once it is focused, without those already carried', () => {
    const { input } = field({ taken: ['Roof'] })
    expect(rows()).toEqual([])
    fireEvent.focus(input)
    expect(rows()).toEqual(['Walls', 'Walls / Inner'])
  })

  it('a click on a tag adds it and closes the list', () => {
    const { input, onAdd } = field()
    fireEvent.focus(input)
    fireEvent.mouseDown(screen.getByText('Walls / Inner'))
    expect(onAdd).toHaveBeenCalledExactlyOnceWith('Walls/Inner')
    expect(rows()).toEqual([])
  })

  it('typing narrows the list, and Enter adds what was typed, not a row nobody chose', () => {
    const { input, onAdd } = field()
    fireEvent.change(input, { target: { value: 'wal' } })
    expect(rows()).toEqual(['Walls', 'Walls / Inner'])
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onAdd).toHaveBeenCalledExactlyOnceWith('wal')
    expect(input).toHaveValue('')
  })

  it('the arrow keys choose a row for Enter', () => {
    const { input, onAdd } = field()
    fireEvent.focus(input)
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onAdd).toHaveBeenCalledExactlyOnceWith('Walls')
  })

  it('leaving with text adds it once; Escape drops it', () => {
    const { input, onAdd } = field()
    fireEvent.change(input, { target: { value: 'New' } })
    fireEvent.blur(input)
    expect(onAdd).toHaveBeenCalledExactlyOnceWith('New')
    fireEvent.change(input, { target: { value: 'Half' } })
    fireEvent.keyDown(input, { key: 'Escape' })
    fireEvent.blur(input)
    expect(onAdd).toHaveBeenCalledTimes(1)
  })

  it('the arrow button opens and closes the list', () => {
    field()
    const arrow = screen.getByRole('button', { name: 'Show tags' })
    fireEvent.mouseDown(arrow)
    expect(rows()).toHaveLength(3)
    fireEvent.mouseDown(arrow)
    expect(rows()).toEqual([])
  })
})
