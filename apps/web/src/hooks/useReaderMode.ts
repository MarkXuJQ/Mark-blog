import { useEffect, useState } from 'react'

const LAYOUT_MODE_STORAGE_KEY = 'blog-layout-mode'
const LEGACY_READER_MODE_STORAGE_KEY = 'blog-reader-mode'

export type LayoutMode = 'rich' | 'simple' | 'clean'

const LAYOUT_MODES: LayoutMode[] = ['rich', 'simple', 'clean']

function isLayoutMode(value: string | null): value is LayoutMode {
  return value !== null && LAYOUT_MODES.includes(value as LayoutMode)
}

function readStoredLayoutMode(): LayoutMode {
  if (typeof window === 'undefined') return 'rich'

  const stored = window.localStorage.getItem(LAYOUT_MODE_STORAGE_KEY)
  if (isLayoutMode(stored)) return stored

  // Keep a reader's previous preference after the switch to three layouts.
  const legacy = window.localStorage.getItem(LEGACY_READER_MODE_STORAGE_KEY)
  if (legacy === 'simple') return 'simple'
  if (legacy === 'rich') return 'rich'

  return 'rich'
}

/**
 * Shared blog layout preference. `data-layout-mode` drives the layout styles,
 * while `data-simple-reading` stays in place for the existing simple-reading
 * typography and link-preview rules. The choice survives navigation and reloads.
 */
export function useReaderMode() {
  const [isMounted, setIsMounted] = useState(false)
  const [mode, setMode] = useState<LayoutMode>(readStoredLayoutMode)

  useEffect(() => {
    if (window.__PRERENDER__) return
    setIsMounted(true)
  }, [])

  useEffect(() => {
    if (!isMounted) return

    const root = document.documentElement
    root.setAttribute('data-layout-mode', mode)
    root.toggleAttribute('data-simple-reading', mode === 'simple')

    window.localStorage.setItem(LAYOUT_MODE_STORAGE_KEY, mode)
    window.localStorage.setItem(
      LEGACY_READER_MODE_STORAGE_KEY,
      mode === 'simple' ? 'simple' : 'rich'
    )

    return () => {
      root.removeAttribute('data-layout-mode')
      root.removeAttribute('data-simple-reading')
    }
  }, [isMounted, mode])

  return {
    isMounted,
    mode,
    setMode,
    simpleMode: mode === 'simple',
    cleanMode: mode === 'clean',
  }
}
