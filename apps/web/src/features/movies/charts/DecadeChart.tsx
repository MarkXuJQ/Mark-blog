import { motion, useReducedMotion } from 'framer-motion'
import { cn } from '@/lib/classNames'

interface DecadeChartProps {
  decades: Array<{ decade: number; count: number }>
  className?: string
  /** Tallest bar height in px; the sidebar uses a compact value. */
  maxHeight?: number
}

/**
 * Vertical bars per release decade.
 *
 * Bars are scaled to the tallest decade and grow in sequence. The peak decade
 * uses the site's coral accent; the rest step through the brand blues so the
 * chart reads as part of the same palette as the rest of the page.
 */
export function DecadeChart({
  decades,
  className,
  maxHeight = 132,
}: DecadeChartProps) {
  const reduceMotion = useReducedMotion()
  if (decades.length === 0) return null

  const leader = Math.max(...decades.map((item) => item.count), 1)

  return (
    <div className={cn('flex items-end gap-1.5', className)}>
      {decades.map((item, index) => {
        // A 1-film decade is still visible, but keeping tiny bars short stops
        // the sparse early decades from reading as real volume.
        const height = Math.max((item.count / leader) * maxHeight, 2)
        const isPeak = item.count === leader

        return (
          <div
            key={item.decade}
            className="group flex flex-1 flex-col items-center gap-1.5"
            title={`${item.decade}s · ${item.count}`}
          >
            <span
              className={cn(
                'text-[10px] font-medium tabular-nums transition-colors',
                isPeak ? 'text-[#ff5941]' : 'text-slate-400 dark:text-slate-500'
              )}
            >
              {item.count}
            </span>
            {/* Fixed-height track with a bottom-anchored fill: animating
                scaleY would squash the corner radius, and animating height
                reflows the label above it. Growing the fill upward from the
                baseline keeps the bar's geometry fixed. */}
            <div
              className="relative flex w-full items-end"
              style={{ height: maxHeight }}
            >
              <motion.div
                className={cn(
                  'w-full rounded-t',
                  isPeak
                    ? 'bg-[#ff5941]'
                    : 'bg-[#2e7ea3]/45 dark:bg-[#4e98ba]/45'
                )}
                initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                animate={{ height, opacity: 1 }}
                transition={{
                  duration: reduceMotion ? 0 : 0.55,
                  delay: reduceMotion ? 0 : index * 0.045,
                  ease: 'easeOut',
                }}
              />
            </div>
            <span className="text-[9px] text-slate-400 tabular-nums dark:text-slate-500">
              {String(item.decade).slice(2)}s
            </span>
          </div>
        )
      })}
    </div>
  )
}
