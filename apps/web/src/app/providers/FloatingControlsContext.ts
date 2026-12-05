import { createContext } from 'react'
import type { Dispatch, SetStateAction } from 'react'

type FloatingControlsContextValue = {
  setHasMobileBlogDrawerTrigger: Dispatch<SetStateAction<boolean>>
  /** The footer container element owned by RootLayout, observed by the mobile drawer trigger. */
  footerNode: HTMLDivElement | null
}

export const FloatingControlsContext =
  createContext<FloatingControlsContextValue>({
    setHasMobileBlogDrawerTrigger: () => undefined,
    footerNode: null,
  })