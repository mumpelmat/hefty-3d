/**
 * SettingsTopics — a settings pane in two columns: its topics as vertical
 * tabs, and beside them the settings of the chosen one. Up and Down (Home,
 * End) move between the topics and show each at once, as the tab strip above
 * does with a click. The choice lasts for the session, so a pane opens where
 * it was left.
 */

import { useId, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'

export interface SettingsTopic {
  id: string
  label: string
  content: ReactNode
}

/** The topic last shown, by pane. */
const lastShown = new Map<string, string>()

const listStyle: CSSProperties = {
  // Stays in sight beside a long topic: the pane around both scrolls.
  position: 'sticky',
  top: 0,
  alignSelf: 'flex-start',
  flexShrink: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: '2px',
  minWidth: '116px',
  maxWidth: '180px',
}

const tabStyle: CSSProperties = {
  padding: '6px 10px',
  border: 'none',
  borderRadius: 'var(--radius-control, 7px)',
  background: 'transparent',
  color: 'var(--text-tertiary, #bbb)',
  fontFamily: 'inherit',
  fontSize: '13px',
  lineHeight: 1.3,
  textAlign: 'start',
  cursor: 'pointer',
}

const activeTabStyle: CSSProperties = {
  ...tabStyle,
  background: 'var(--accent-tint-15, rgba(91, 140, 255, 0.15))',
  color: 'var(--accent-text-on-tint, #bcd2ff)',
}

const panelStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  paddingInlineStart: '20px',
  borderInlineStart: '1px solid var(--border-hairline, rgba(128, 128, 128, 0.25))',
}

export function SettingsTopics({ pane, label, topics }: {
  /** Names the pane whose last topic is remembered. */
  pane: string
  /** What the topics are of, for a screen reader. */
  label: string
  topics: readonly SettingsTopic[]
}) {
  const base = useId()
  const [chosen, setChosen] = useState(() => lastShown.get(pane))
  const shown = topics.find((topic) => topic.id === chosen) ?? topics[0]

  function show(id: string): void {
    lastShown.set(pane, id)
    setChosen(id)
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>): void {
    const at = topics.indexOf(shown)
    const to = {
      ArrowDown: (at + 1) % topics.length,
      ArrowUp: (at - 1 + topics.length) % topics.length,
      Home: 0,
      End: topics.length - 1,
    }[e.key]
    if (to === undefined) return
    e.preventDefault()
    show(topics[to].id)
    e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')[to]?.focus()
  }

  return (
    <div style={{ display: 'flex', gap: '16px', minHeight: '100%' }}>
      <div role="tablist" aria-orientation="vertical" aria-label={label} style={listStyle} onKeyDown={onKeyDown}>
        {topics.map((topic) => {
          const selected = topic === shown
          return (
            <button
              key={topic.id}
              type="button"
              role="tab"
              id={`${base}-tab-${topic.id}`}
              aria-selected={selected}
              aria-controls={selected ? `${base}-panel` : undefined}
              tabIndex={selected ? 0 : -1}
              onClick={() => show(topic.id)}
              style={selected ? activeTabStyle : tabStyle}
            >
              {topic.label}
            </button>
          )
        })}
      </div>
      <div role="tabpanel" id={`${base}-panel`} aria-labelledby={`${base}-tab-${shown.id}`} style={panelStyle}>
        {shown.content}
      </div>
    </div>
  )
}
