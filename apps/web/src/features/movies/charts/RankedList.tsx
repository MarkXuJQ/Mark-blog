import { motion, useReducedMotion } from 'framer-motion'
import { cn } from '@/lib/classNames'
import type { NamedCount } from '@/features/movies/lib/movieMetadataStats'

interface RankedListProps {
  items: NamedCount[]
  /** Shown when the list is empty, e.g. before metadata is synced. */
  emptyHint?: string
  showRating?: boolean
  className?: string
}

/**
 * A compact ranked bar list, used for facets that already have a richer
 * visualisation above them (the radar and the map) as a numeric summary.
 */
export function RankedList({
  items,
  emptyHint,
  showRating = true,
  className,
}: RankedListProps) {
  const reduceMotion = useReducedMotion()

  if (items.length === 0) {
    return emptyHint ? (
      <p className="text-xs leading-5 text-slate-400 dark:text-slate-500">
        {emptyHint}
      </p>
    ) : null
  }

  const leader = Math.max(...items.map((item) => item.filmCount), 1)

  return (
    <ol className={cn('space-y-3', className)}>
      {items.map((item, index) => (
        <li key={item.name} className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-3">
            <div className="flex min-w-0 items-baseline gap-2">
              <span className="text-[10px] font-medium text-slate-300 tabular-nums dark:text-slate-600">
                {String(index + 1).padStart(2, '0')}
              </span>
              <span className="truncate text-[13px] font-medium text-slate-700 dark:text-slate-200">
                {item.name}
              </span>
            </div>
            <div className="flex shrink-0 items-baseline gap-2 text-[11px] tabular-nums">
              {showRating && item.averageRating ? (
                <span className="text-amber-600 dark:text-amber-400">
                  {item.averageRating.toFixed(1)}
                </span>
              ) : null}
              <span className="font-medium text-slate-500 dark:text-slate-400">
                {item.filmCount}
              </span>
            </div>
          </div>
          <div className="relative h-1 overflow-hidden rounded-full bg-slate-200/60 dark:bg-[#23262c]">
            <motion.div
              className="absolute inset-y-0 left-0 rounded-full bg-[#2e7ea3] dark:bg-[#4e98ba]"
              initial={reduceMotion ? false : { width: 0 }}
              animate={{
                width: `${Math.max((item.filmCount / leader) * 100, 4)}%`,
              }}
              transition={{
                duration: reduceMotion ? 0 : 0.6,
                delay: reduceMotion ? 0 : index * 0.07,
                ease: 'easeOut',
              }}
            />
          </div>
        </li>
      ))}
    </ol>
  )
}
