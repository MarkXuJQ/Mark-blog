import { createContext, useContext } from 'react'
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'

export interface DropdownContextValue {
  isOpen: boolean
  setIsOpen: Dispatch<SetStateAction<boolean>>
  toggle: () => void
  /**
   * True while the latest interaction with the page came from a pointer.
   * Radix returns focus to the trigger whenever the menu closes, which made
   * the navbar show a focus box after a plain mouse click; pointer-driven
   * closes skip that restore so no focus styling flashes.
   */
  pointerInteractionRef: MutableRefObject<boolean>
}

export const DropdownContext = createContext<DropdownContextValue | undefined>(
  undefined
)

export function useDropdown() {
  const context = useContext(DropdownContext)
  if (!context) {
    throw new Error('useDropdown must be used within a Dropdown')
  }
  return context
}
