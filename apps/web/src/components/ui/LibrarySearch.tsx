import type { KeyboardEvent, RefObject } from 'react'
import { Search, X } from 'lucide-react'
import { cn } from '@/lib/classNames'

interface SearchValueProps {
  value: string
  onValueChange: (value: string) => void
  placeholder: string
  clearLabel: string
}

export function LibrarySearchField({
  value,
  onValueChange,
  placeholder,
  clearLabel,
  className,
}: SearchValueProps & { className?: string }) {
  return (
    <label
      className={cn(
        'flex h-11 min-w-0 flex-1 items-center gap-2 rounded-[1.1rem] border border-slate-200 bg-white px-3.5 shadow-[0_8px_20px_-18px_rgba(15,23,42,0.3)] transition dark:border-[#2b2f36] dark:bg-[#17191c] dark:shadow-none',
        className
      )}
    >
      <Search
        className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400"
        aria-hidden="true"
      />
      <input
        type="search"
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        placeholder={placeholder}
        className="w-full min-w-0 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400 dark:text-slate-100 dark:placeholder:text-slate-500"
      />

      {value.trim() ? (
        <button
          type="button"
          onClick={() => onValueChange('')}
          aria-label={clearLabel}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-[#23262c] dark:hover:text-slate-200"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : null}
    </label>
  )
}

export function LibrarySearchTrigger({
  onClick,
  controls,
  expanded,
  ariaLabel,
  className,
}: {
  onClick: () => void
  controls: string
  expanded: boolean
  ariaLabel: string
  className?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-controls={controls}
      aria-expanded={expanded}
      aria-label={ariaLabel}
      className={cn(
        'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 shadow-[0_8px_20px_-18px_rgba(15,23,42,0.3)] transition hover:border-slate-300 hover:text-slate-700 hover:shadow-sm dark:border-[#2b2f36] dark:bg-[#17191c] dark:text-slate-300 dark:shadow-none dark:hover:border-[#3a3f48] dark:hover:text-slate-100',
        className
      )}
    >
      <Search className="h-4 w-4" aria-hidden="true" />
    </button>
  )
}

export function LibrarySearchMobileField({
  id,
  value,
  onValueChange,
  onBlur,
  onKeyDown,
  onClear,
  visible,
  placeholder,
  clearLabel,
  closeLabel,
  inputRef,
  className,
}: SearchValueProps & {
  id: string
  onBlur: () => void
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void
  onClear: () => void
  visible: boolean
  closeLabel: string
  inputRef: RefObject<HTMLInputElement | null>
  className?: string
}) {
  return (
    <label
      className={cn(
        'absolute inset-0 flex h-11 min-w-0 items-center gap-2 rounded-full border border-slate-200 bg-white px-3 shadow-[0_8px_20px_-18px_rgba(15,23,42,0.3)] transition duration-200 dark:border-[#2b2f36] dark:bg-[#17191c] dark:shadow-none',
        visible
          ? 'translate-x-0 opacity-100'
          : 'pointer-events-none translate-x-3 opacity-0',
        className
      )}
    >
      <Search
        className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400"
        aria-hidden="true"
      />
      <input
        ref={inputRef}
        id={id}
        type="search"
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        className="w-full min-w-0 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400 dark:text-slate-100 dark:placeholder:text-slate-500"
      />

      <button
        type="button"
        onClick={onClear}
        aria-label={value ? clearLabel : closeLabel}
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-[#23262c] dark:hover:text-slate-200"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </label>
  )
}
