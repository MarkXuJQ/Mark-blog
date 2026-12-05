import { motion, useReducedMotion } from 'framer-motion'
import baseMapUrl from '@/assets/travel/world-footprint-base.svg'
import { cn } from '@/lib/classNames'
import {
  MAP_VIEWBOX,
  findCountryPoint,
  projectToMap,
} from '@/features/movies/lib/movieMapPoints'
import type { NamedCount } from '@/features/movies/lib/movieMetadataStats'

interface CountryDotMapProps {
  countries: NamedCount[]
  className?: string
}

/**
 * A thumbnail world map that reuses the homepage's dotted base map.
 *
 * Markers are sized and coloured by how many films came from each country, so
 * the shape of the viewing footprint reads at a glance without shipping any
 * per-country polygon data.
 */
export function CountryDotMap({ countries, className }: CountryDotMapProps) {
  const reduceMotion = useReducedMotion()

  const plotted = countries
    .map((item) => {
      const point = findCountryPoint(item.name)
      if (!point) return null
      const { x, y } = projectToMap(point.lat, point.lon)
      return { ...item, x, y }
    })
    .filter((entry): entry is NamedCount & { x: number; y: number } =>
      Boolean(entry)
    )

  if (plotted.length === 0) return null

  const leader = Math.max(...plotted.map((item) => item.filmCount), 1)

  return (
    <div className={cn('relative w-full', className)}>
      <img
        src={baseMapUrl}
        alt=""
        aria-hidden="true"
        className="w-full opacity-45 saturate-0 dark:opacity-70 dark:invert"
        loading="lazy"
        decoding="async"
      />
      <svg
        viewBox={`0 0 ${MAP_VIEWBOX.width} ${MAP_VIEWBOX.height}`}
        className="absolute inset-0 h-full w-full"
        role="img"
        aria-label={plotted
          .map((item) => `${item.name}: ${item.filmCount}`)
          .join(', ')}
      >
        {plotted.map((item, index) => {
          // Dots appear one at a time, largest watching footprint first, so the
          // eye is drawn from the dominant region outward.
          const appearDelay = reduceMotion ? 0 : 0.1 + index * 0.12
          // Area-accurate scaling: a country with a quarter of the leader's
          // films gets half the radius, which reads more honestly than a
          // linear ramp on a map this small.
          const ratio = Math.sqrt(item.filmCount / leader)
          const radius = 0.9 + ratio * 2.4
          const opacity = 0.45 + ratio * 0.55

          return (
            <g key={item.name}>
              <motion.circle
                cx={item.x}
                cy={item.y}
                r={radius * 2.6}
                fill="#ff5941"
                initial={reduceMotion ? false : { opacity: 0, scale: 0.4 }}
                animate={{ opacity: 0.14, scale: 1 }}
                transition={{
                  duration: 0.5,
                  delay: appearDelay,
                  ease: 'easeOut',
                }}
                style={{ transformOrigin: `${item.x}px ${item.y}px` }}
              />
              <motion.circle
                cx={item.x}
                cy={item.y}
                r={radius}
                fill="#ff5941"
                initial={reduceMotion ? false : { opacity: 0, scale: 0.2 }}
                animate={{ opacity, scale: 1 }}
                transition={{
                  duration: 0.45,
                  delay: appearDelay,
                  ease: 'easeOut',
                }}
                style={{ transformOrigin: `${item.x}px ${item.y}px` }}
              >
                <title>{`${item.name} · ${item.filmCount}`}</title>
              </motion.circle>
            </g>
          )
        })}
      </svg>
    </div>
  )
}
