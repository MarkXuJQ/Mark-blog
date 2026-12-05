import React, { useState } from 'react'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { cn } from '@/lib/classNames'
import { DropdownContext, useDropdown } from '@/hooks/useDropdown'

export function Dropdown({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  const [isOpen, setIsOpen] = useState(false)

  return (
    <DropdownContext.Provider
      value={{ isOpen, setIsOpen, toggle: () => setIsOpen((open) => !open) }}
    >
      <DropdownMenu.Root open={isOpen} onOpenChange={setIsOpen} modal={false}>
        <div className={cn('relative', isOpen && 'z-50', className)}>
          {children}
        </div>
      </DropdownMenu.Root>
    </DropdownContext.Provider>
  )
}

export function DropdownTrigger({
  children,
  className,
  onClick,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  // Radix owns open state: clicking the trigger fires Root's onOpenChange,
  // so the switch must not toggle manually here or the menu would flip twice.
  return (
    <DropdownMenu.Trigger asChild>
      <button onClick={onClick} className={className} type="button" {...props}>
        {children}
      </button>
    </DropdownMenu.Trigger>
  )
}

export function DropdownContent({
  children,
  className,
  align = 'end',
}: {
  children: React.ReactNode
  className?: string
  align?: 'start' | 'end'
}) {
  const { setIsOpen } = useDropdown()
  return (
    <DropdownMenu.Portal>
      <DropdownMenu.Content
        align={align}
        sideOffset={8}
        // modal={false} menus stay open on outside clicks, but the previous
        // custom implementation closed on any outside pointerdown — restore.
        onPointerDownOutside={() => setIsOpen(false)}
        className={cn(
          'z-50 max-w-[calc(100vw-2rem)] min-w-[8rem] rounded-lg border border-slate-200 bg-white p-1 shadow-lg ring-1 ring-black/5 duration-150 dark:border-[#2b2f36] dark:bg-[#17191c] dark:ring-white/10',
          className
        )}
      >
        {children}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  )
}

export function DropdownItem({
  children,
  className,
  onClick,
  asChild = false,
}: {
  children: React.ReactNode
  className?: string
  onClick?: () => void
  asChild?: boolean
}) {
  const { setIsOpen } = useDropdown()

  const handleSelect = () => {
    setIsOpen(false)
    onClick?.()
  }

  // asChild passes the className through to the child element (e.g. a
  // router NavLink) — matching the previous cloneElement behaviour.
  return (
    <DropdownMenu.Item
      asChild={asChild}
      onSelect={handleSelect}
      className={
        asChild
          ? undefined
          : cn(
              'relative flex cursor-pointer items-center rounded-md px-2 py-1.5 text-sm transition-colors outline-none select-none hover:bg-slate-100 focus:bg-slate-100 dark:hover:bg-[#23262c] dark:focus:bg-[#23262c]',
              className
            )
      }
    >
      {children}
    </DropdownMenu.Item>
  )
}
