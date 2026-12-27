/** Persistence via the main-process JSON store; in-memory fallback for tests and plain browsers. */
const memory = new Map<string, unknown>()

export async function loadSetting<T>(key: string, fallback: T): Promise<T> {
  const v = window.keyfall ? await window.keyfall.store.get(key) : memory.get(key)
  return v === undefined || v === null ? fallback : (v as T)
}

export async function saveSetting(key: string, value: unknown): Promise<void> {
  if (window.keyfall) await window.keyfall.store.set(key, value)
  else memory.set(key, value)
}
