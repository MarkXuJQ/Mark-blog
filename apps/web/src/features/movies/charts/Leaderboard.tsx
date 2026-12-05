import { motion, useReducedMotion } from 'framer-motion'
import { cn } from '@/lib/classNames'
import type { NamedCount } from '@/features/movies/lib/movieMetadataStats'

interface LeaderboardProps {
  items: NamedCount[]
  emptyHint?: string
  className?: string
}

/**
 * A podium-style leaderboard for people.
 *
 * The top three get a medal tint and a taller bar; the rest follow as a plain
 * ranked list. Bars are scaled by film count (the primary ranking key) and the
 * mean rating is shown alongside as the tie-break that the score blends in.
 */
export function Leaderboard({ items, emptyHint, className }: LeaderboardProps) {
  const reduceMotion = useReducedMotion()

  if (items.length === 0) {
    return emptyHint ? (
      <p className="text-xs leading-5 text-slate-400 dark:text-slate-500">
        {emptyHint}
      </p>
    ) : null
  }

  const leader = Math.max(...items.map((item) => item.filmCount), 1)
  const medals = ['#f59e0b', '#94a3b8', '#c2703f']

  return (
    <ol className={cn('space-y-2', className)}>
      {items.map((item, index) => {
        const isPodium = index < 3
        const width = Math.max((item.filmCount / leader) * 100, 6)
        const accent = medals[index] ?? '#2e7ea3'

        return (
          <motion.li
            key={item.name}
            initial={reduceMotion ? false : { opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{
              duration: 0.35,
              delay: reduceMotion ? 0 : index * 0.06,
              ease: 'easeOut',
            }}
            className="relative overflow-hidden rounded-xl"
          >
            <div
              aria-hidden="true"
              className="absolute inset-y-0 left-0 rounded-xl"
              style={{
                width: `${width}%`,
                backgroundColor: accent,
                opacity: 0.1,
              }}
            />
            <div className="relative flex items-center gap-3 px-2.5 py-2">
              <span
                className={cn(
                  'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[10px] font-semibold tabular-nums',
                  isPodium
                    ? 'text-white'
                    : 'bg-slate-100 text-slate-500 dark:bg-[#23262c] dark:text-slate-400'
                )}
                style={isPodium ? { backgroundColor: accent } : undefined}
              >
                {index + 1}
              </span>

              <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-slate-700 dark:text-slate-200">
                {item.name}
              </span>

              <span className="flex shrink-0 items-baseline gap-2 text-[11px] tabular-nums">
                {item.averageRating ? (
                  <span className="text-amber-600 dark:text-amber-400">
                    {item.averageRating.toFixed(1)}
                  </span>
                ) : null}
                <span className="min-w-[1.5rem] text-right font-semibold text-slate-600 dark:text-slate-300">
                  {item.filmCount}
                </span>
              </span>
            </div>
          </motion.li>
        )
      })}
    </ol>
  )
}
