import { motion, useReducedMotion } from 'framer-motion'
import { cn } from '@/lib/classNames'
import type { NamedCount } from '@/features/movies/lib/movieMetadataStats'

interface GenreRadarProps {
  genres: NamedCount[]
  className?: string
  /** Number of axes to draw; the stats page uses the top five plus "other". */
  axes?: number
}

const SIZE = 240
const CENTER = SIZE / 2
const RADIUS = SIZE / 2 - 34

/**
 * Radar plot for the genre mix.
 *
 * Genre counts are heavily skewed (action appears in 370 films, the fifth slot
 * in ~230), so each axis is normalised against the leader and the area is
 * filled at 22% to keep it readable without implying a shared scale.
 */
export function GenreRadar({ genres, className, axes = 6 }: GenreRadarProps) {
  const reduceMotion = useReducedMotion()
  const items = genres.slice(0, axes)

  if (items.length < 3) return null

  const leader = Math.max(...items.map((item) => item.filmCount), 1)
  const step = (Math.PI * 2) / items.length
  const start = -Math.PI / 2

  const point = (index: number, ratio: number) => {
    const angle = start + step * index
    return {
      x: CENTER + Math.cos(angle) * RADIUS * ratio,
      y: CENTER + Math.sin(angle) * RADIUS * ratio,
    }
  }

  const polygon = items
    .map((item, index) => {
      const { x, y } = point(index, Math.max(item.filmCount / leader, 0.12))
      return `${x.toFixed(2)},${y.toFixed(2)}`
    })
    .join(' ')

  const labelPoints = items.map((item, index) => {
    const { x, y } = point(index, 1.24)
    return { ...item, x, y }
  })

  return (
    <div className={cn('relative mx-auto', className)} style={{ width: SIZE }}>
      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="w-full overflow-visible"
        role="img"
        aria-label={items
          .map((item) => `${item.name}: ${item.filmCount}`)
          .join(', ')}
      >
        {/* Rings + spokes */}
        {[0.25, 0.5, 0.75, 1].map((ratio) => (
          <polygon
            key={ratio}
            points={items
              .map((_, index) => {
                const { x, y } = point(index, ratio)
                return `${x.toFixed(2)},${y.toFixed(2)}`
              })
              .join(' ')}
            fill="none"
            strokeWidth={1}
            className="stroke-slate-200/70 dark:stroke-[#2b2f36]"
          />
        ))}
        {items.map((item, index) => {
          const { x, y } = point(index, 1)
          return (
            <line
              key={item.name}
              x1={CENTER}
              y1={CENTER}
              x2={x}
              y2={y}
              strokeWidth={1}
              className="stroke-slate-200/70 dark:stroke-[#2b2f36]"
            />
          )
        })}

        {/* Filled area */}
        <motion.polygon
          points={polygon}
          fill="#ff5941"
          fillOpacity={0.22}
          stroke="#ff5941"
          strokeWidth={1.8}
          strokeLinejoin="round"
          initial={reduceMotion ? false : { opacity: 0, scale: 0.75 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.7, ease: 'easeOut' }}
          style={{ transformOrigin: `${CENTER}px ${CENTER}px` }}
        />

        {/* Vertices */}
        {items.map((item, index) => {
          const { x, y } = point(index, Math.max(item.filmCount / leader, 0.12))
          return (
            <motion.circle
              key={`dot-${item.name}`}
              cx={x}
              cy={y}
              r={2.6}
              fill="#ff5941"
              initial={reduceMotion ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{
                duration: 0.3,
                delay: reduceMotion ? 0 : 0.45 + index * 0.05,
              }}
            />
          )
        })}

        {/* Axis labels */}
        {labelPoints.map((item) => (
          <text
            key={`label-${item.name}`}
            x={item.x}
            y={item.y}
            textAnchor={
              item.x < CENTER - 4
                ? 'end'
                : item.x > CENTER + 4
                  ? 'start'
                  : 'middle'
            }
            dominantBaseline="middle"
            className="fill-slate-500 text-[9px] dark:fill-slate-400"
          >
            {item.name}
          </text>
        ))}
      </svg>
    </div>
  )
}
