import { describe, expect, it } from 'vitest'
import { CURRENT_SCHEMA, migrate, schemaOf, validateBundle } from '../electron/migrations'

describe('save-file migrations', () => {
  it('wraps unversioned (schema 0) files without changing their content', () => {
    const store = { setupSeen: true, device: { lowestNote: 24 } }
    expect(migrate('store', store)).toEqual({ envelope: { schemaVersion: CURRENT_SCHEMA.store, data: store }, migrated: true })
    const attempts = [{ id: 'a' }, { id: 'b' }]
    expect(migrate('attempts', attempts).envelope.data).toEqual(attempts)
    expect(migrate('learning', { version: 1, parts: {} }).envelope.data).toEqual({ version: 1, parts: {} })
  })
  it('leaves current files alone', () => {
    const env = { schemaVersion: 1, data: [{ id: 'x' }] }
    expect(migrate('attempts', env)).toEqual({ envelope: env, migrated: false })
    expect(schemaOf(env)).toBe(1)
    expect(schemaOf([1])).toBe(0)
  })
  it('refuses files from a newer Keyfall rather than guessing', () => {
    expect(() => migrate('store', { schemaVersion: 99, data: {} })).toThrow(/newer Keyfall/)
  })
  it('repairs a wrong-shaped legacy file to an empty one', () => {
    expect(migrate('attempts', { not: 'a list' }).envelope.data).toEqual([])
  })
})

describe('export bundles', () => {
  const good = { format: 'keyfall-export', formatVersion: 1, appVersion: '1.0.0', exportedAt: '', store: {}, attempts: { 'mia-sebastian': [] }, learning: {}, songFiles: { 'mia-sebastian': { 'review.json': '{}' } } }
  it('accepts a well-formed export', () => expect(validateBundle(good)).toBeNull())
  it('rejects other files, future formats, bad ids and unexpected song files', () => {
    expect(validateBundle({ hello: 1 })).toMatch(/Not a Keyfall/)
    expect(validateBundle({ ...good, formatVersion: 2 })).toMatch(/not supported/)
    expect(validateBundle({ ...good, attempts: { '../etc': [] } })).toMatch(/Bad song id/)
    expect(validateBundle({ ...good, songFiles: { x: { 'source.pdf': '' } } })).toMatch(/Unexpected song file/)
  })
})
