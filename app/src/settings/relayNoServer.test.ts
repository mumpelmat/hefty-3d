// @vitest-environment jsdom
/**
 * Hefty runs no hosted relay: cloud mode means "no server", and a relay
 * request answers `noServer` until a self-hosted origin is set. The pane's
 * Test connection and the Open on Phone dialog both say how to set one.
 */
import { describe, expect, it } from 'vitest'
import { RelayError, toRelayError } from '../io/relayClient'
import { describeUploadError } from '../panels/PhoneShareDialog'
import { CLOUD_ORIGIN, DEFAULT_SERVER_SETTING, effectiveOrigin } from './server'
import { describeTestFailure } from './serverForm'

describe('no server', () => {
  it('is the default: cloud mode has no origin, so nothing goes to app.hew3d.com', () => {
    expect(CLOUD_ORIGIN).toBe('')
    expect(DEFAULT_SERVER_SETTING.mode).toBe('cloud')
    expect(effectiveOrigin(DEFAULT_SERVER_SETTING)).toBe('')
  })

  it('keeps the noServer kind from the Rust error', () => {
    const e = toRelayError({ kind: 'noServer', message: 'no server is set' })
    expect(e).toBeInstanceOf(RelayError)
    expect(e.kind).toBe('noServer')
  })

  it('tells the pane and the dialog where to set a server', () => {
    const e = new RelayError('noServer', 'no server is set')
    expect(describeTestFailure(e, '')).toMatch(/Self-hosted/)
    expect(describeUploadError(e, null, 1024)).toMatch(/Settings ▸ Advanced ▸ Server/)
  })
})
