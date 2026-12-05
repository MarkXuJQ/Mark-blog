import { useEffect, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import {
  CINEMA_BACKGROUND_INTERVAL_MS,
  CINEMA_STILL_IMAGES,
  getCinemaStillObjectPosition,
} from '@/features/movies/lib/movieConstants'
import { shuffleItems } from '@/features/movies/lib/movieUtils'
import { cn } from '@/lib/classNames'

interface CinemaBackdropProps {
  /** Rotate through the stills on a timer (disabled for reduced motion). */
  rotating?: boolean
  /** Dim the imagery further, for pages with more text on top. */
  intensity?: 'hero' | 'page'
  className?: string
}

/**
 * The film-still backdrop shared by the movies page and the stats page.
 *
 * A single absolutely positioned layer: it crossfades between shuffled stills
 * and fades into the page background at both ends so content stays readable.
 */
export function CinemaBackdrop({
  rotating = true,
  intensity = 'hero',
  className,
}: CinemaBackdropProps) {
  const reduceMotion = useReducedMotion()
  const [images, setImages] = useState(() => CINEMA_STILL_IMAGES.slice(0, 4))
  const [index, setIndex] = useState(0)

  useEffect(() => {
    if (window.__PRERENDER__) return
    setImages(shuffleItems(CINEMA_STILL_IMAGES))
  }, [])

  useEffect(() => {
    if (window.__PRERENDER__ || !rotating || reduceMotion || images.length <= 1)
      return

    const timer = window.setTimeout(() => {
      setIndex((current) => (current + 1) % images.length)
    }, CINEMA_BACKGROUND_INTERVAL_MS)

    return () => window.clearTimeout(timer)
  }, [index, images.length, rotating, reduceMotion])

  const current = images[index % Math.max(images.length, 1)] ?? images[0]

  return (
    <div
      aria-hidden="true"
      className={cn(
        'pointer-events-none absolute inset-0 z-0 overflow-hidden',
        className
      )}
    >
      <div
        className={cn(
          'absolute inset-0 saturate-[0.82]',
          intensity === 'hero'
            ? 'opacity-42 sm:opacity-46 lg:opacity-50 dark:opacity-36'
            : 'opacity-22 dark:opacity-20'
        )}
      >
        <AnimatePresence initial={false}>
          <motion.img
            key={current}
            src={current}
            alt=""
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1.25, ease: 'easeInOut' }}
            className="absolute inset-0 h-full w-full object-cover"
            style={{ objectPosition: getCinemaStillObjectPosition(current) }}
            loading="eager"
            decoding="async"
            draggable={false}
          />
        </AnimatePresence>
      </div>
      <div className="absolute inset-0 bg-[var(--page-background)] opacity-18 dark:opacity-28" />
      {intensity === 'page' ? (
        <div className="absolute inset-0 bg-[linear-gradient(to_bottom,color-mix(in_srgb,var(--page-background)_70%,transparent)_0%,color-mix(in_srgb,var(--page-background)_45%,transparent)_55%,transparent_100%)]" />
      ) : null}
      <div className="absolute inset-0 bg-[linear-gradient(to_bottom,color-mix(in_srgb,var(--page-background)_32%,transparent)_0%,transparent_38%,var(--page-background)_100%)]" />
    </div>
  )
}
