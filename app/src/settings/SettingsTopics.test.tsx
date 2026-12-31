import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { SettingsTopics } from './SettingsTopics'

const TOPICS = ['One', 'Two', 'Three'].map((label) => ({ id: label.toLowerCase(), label, content: <p>{`${label} settings`}</p> }))
const tab = (name: string) => screen.getByRole('tab', { name })

describe('SettingsTopics', () => {
  it('shows one topic at a time, beside a vertical tab list', () => {
    render(<SettingsTopics pane="a" label="Pane" topics={TOPICS} />)
    expect(screen.getByRole('tablist', { name: 'Pane' })).toHaveAttribute('aria-orientation', 'vertical')
    expect(screen.getByRole('tabpanel', { name: 'One' })).toHaveTextContent('One settings')
    fireEvent.click(tab('Three'))
    expect(screen.getByRole('tabpanel', { name: 'Three' })).toHaveTextContent('Three settings')
    expect(screen.queryByText('One settings')).not.toBeInTheDocument()
  })

  it('moves with the arrow keys, Home and End, and only the shown topic is a tab stop', () => {
    render(<SettingsTopics pane="b" label="Pane" topics={TOPICS} />)
    const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key })
    tab('One').focus()
    for (const [key, name] of [['ArrowDown', 'Two'], ['End', 'Three'], ['ArrowDown', 'One'], ['ArrowUp', 'Three'], ['Home', 'One']]) {
      press(key)
      expect(tab(name)).toHaveFocus()
      expect(tab(name)).toHaveAttribute('aria-selected', 'true')
      expect(screen.getAllByRole('tab').filter((t) => t.tabIndex === 0)).toEqual([tab(name)])
    }
  })

  it('opens where it was left, each pane for itself', () => {
    const first = render(<SettingsTopics pane="c" label="Pane" topics={TOPICS} />)
    fireEvent.click(tab('Two'))
    first.unmount()
    const again = render(<SettingsTopics pane="c" label="Pane" topics={TOPICS} />)
    expect(tab('Two')).toHaveAttribute('aria-selected', 'true')
    again.unmount()
    render(<SettingsTopics pane="d" label="Pane" topics={TOPICS} />)
    expect(tab('One')).toHaveAttribute('aria-selected', 'true')
  })
})
