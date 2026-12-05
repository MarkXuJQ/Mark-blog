import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AnimatePresence, motion } from 'framer-motion'
import { MovieResults } from '@/features/movies/components/MovieResults'
import { MovieInsightsPanel } from '@/features/movies/components/MovieInsightsPanel'
import { MovieStatsPanel } from '@/features/movies/components/MovieStatsPanel'
import { MoviesToolbar } from '@/features/movies/components/MoviesToolbar'
import { WatchActivityCalendar } from '@/features/movies/components/WatchActivityCalendar'
import { Seo } from '@/app/seo/Seo'
import { RevealText } from '@/features/movies/components/reveal-text'
import { useMovieCatalog } from '@/features/movies/hooks/useMovieCatalog'
import { useTmdbEnrichment } from '@/features/movies/hooks/useTmdbEnrichment'
import {
  CINEMA_BACKGROUND_INTERVAL_MS,
  CINEMA_REVEAL_TEXT,
  CINEMA_STILL_IMAGES,
  getCinemaStillObjectPosition,
  DOUBAN_PROFILE_URL,
  TMDB_PROFILE_URL,
} from '@/features/movies/lib/movieConstants'
import { buildMovieMetadataStats } from '@/features/movies/lib/movieMetadataStats'
import { shuffleItems } from '@/features/movies/lib/movieUtils'

export function Movies() {
  const { t, i18n } = useTranslation()
  const [cinemaLetterImages, setCinemaLetterImages] = useState(() =>
    CINEMA_STILL_IMAGES.slice(0, CINEMA_REVEAL_TEXT.length)
  )
  const [cinemaBackgroundIndex, setCinemaBackgroundIndex] = useState(0)
  const [activeCinemaLetterIndex, setActiveCinemaLetterIndex] = useState<
    number | null
  >(null)
  const [shelfDepth, setShelfDepth] = useState(true)
  const catalog = useMovieCatalog()
  const locale = i18n.language?.startsWith('zh') ? 'zh-CN' : 'en-US'
  const tmdbMap = useTmdbEnrichment(catalog.pageMovies, locale)
  const metadataStats = useMemo(
    () => buildMovieMetadataStats(catalog.movieItems),
    [catalog.movieItems]
  )
  const title = t('nav.movies')
  const description = t('movies.description')
  const cinemaBackgroundImage =
    cinemaLetterImages[
      activeCinemaLetterIndex ??
        cinemaBackgroundIndex % Math.max(cinemaLetterImages.length, 1)
    ] ?? CINEMA_STILL_IMAGES[0]

  useEffect(() => {
    if (window.__PRERENDER__) return
    setCinemaLetterImages(
      shuffleItems(CINEMA_STILL_IMAGES).slice(0, CINEMA_REVEAL_TEXT.length)
    )
  }, [])

  useEffect(() => {
    if (
      window.__PRERENDER__ ||
      activeCinemaLetterIndex !== null ||
      cinemaLetterImages.length <= 1
    ) {
      return
    }

    const timer = window.setTimeout(() => {
      setCinemaBackgroundIndex(
        (current) => (current + 1) % cinemaLetterImages.length
      )
    }, CINEMA_BACKGROUND_INTERVAL_MS)

    return () => window.clearTimeout(timer)
  }, [
    activeCinemaLetterIndex,
    cinemaBackgroundIndex,
    cinemaLetterImages.length,
  ])

  return (
    <>
      <Seo title={title} description={description} />
      <MoviesHero
        title={title}
        description={description}
        locale={locale}
        backgroundImage={cinemaBackgroundImage}
        letterImages={cinemaLetterImages}
        onActiveLetterChange={(index) => {
          setActiveCinemaLetterIndex(index)
          if (index !== null) setCinemaBackgroundIndex(index)
        }}
      />

      <div className="mx-auto w-full max-w-6xl px-4 pb-8 xl:max-w-[70vw]">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,3.8fr)_minmax(280px,1.2fr)] lg:items-start xl:grid-cols-[minmax(0,4fr)_minmax(296px,1.15fr)]">
          <div className="min-w-0">
            <WatchActivityCalendar
              watchDates={catalog.movieItems.map((movie) => movie.watchDate)}
              locale={locale}
              selectedDateKey={catalog.selectedDateKey}
              onSelectDateKey={catalog.setSelectedDateKey}
            />
            <MoviesToolbar
              keyword={catalog.keyword}
              onKeywordChange={catalog.setKeyword}
              movieFilter={catalog.movieFilter}
              onMovieFilterChange={catalog.setMovieFilter}
              shelfDepth={shelfDepth}
              onShelfDepthChange={setShelfDepth}
            />
            <MovieResults
              movieCount={catalog.movieItems.length}
              filteredCount={catalog.filteredMovies.length}
              pageMovies={catalog.pageMovies}
              tmdbMap={tmdbMap}
              locale={locale}
              currentPage={catalog.currentPage}
              totalPages={catalog.totalPages}
              onPageChange={catalog.setCurrentPage}
              listRef={catalog.listRef}
              flat={!shelfDepth}
            />
          </div>

          <aside className="lg:sticky lg:top-24 lg:self-start">
            <MovieStatsPanel
              watchCount={catalog.movieItems.length}
              ratings={catalog.movieItems.map((movie) => movie.rating)}
              doubanProfileUrl={DOUBAN_PROFILE_URL}
              tmdbProfileUrl={TMDB_PROFILE_URL}
              selectedRating={catalog.selectedRating}
              onSelectRating={catalog.setSelectedRating}
            />
            <MovieInsightsPanel stats={metadataStats} />
          </aside>
        </div>
      </div>
    </>
  )
}

function MoviesHero({
  title,
  description,
  locale,
  backgroundImage,
  letterImages,
  onActiveLetterChange,
}: {
  title: string
  description: string
  locale: string
  backgroundImage: string
  letterImages: string[]
  onActiveLetterChange: (index: number | null) => void
}) {
  return (
    <div className="relative isolate w-full pt-28">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
      >
        <div className="absolute inset-0 opacity-42 saturate-[0.82] sm:opacity-46 lg:opacity-50 dark:opacity-36">
          <AnimatePresence initial={false}>
            <motion.img
              key={backgroundImage}
              src={backgroundImage}
              alt=""
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 1.25, ease: 'easeInOut' }}
              className="absolute inset-0 h-full w-full object-cover"
              style={{
                objectPosition: getCinemaStillObjectPosition(backgroundImage),
              }}
              loading="eager"
              decoding="async"
              draggable={false}
            />
          </AnimatePresence>
        </div>
        <div className="absolute inset-0 bg-[var(--page-background)] opacity-18 dark:opacity-28" />
        <div className="absolute inset-0 bg-[linear-gradient(to_bottom,color-mix(in_srgb,var(--page-background)_32%,transparent)_0%,transparent_38%,var(--page-background)_100%)]" />
      </div>

      <div className="relative z-10 mx-auto w-full max-w-6xl px-4 pt-8 xl:max-w-[70vw]">
        <section className="pb-12 sm:pb-16">
          <div className="max-w-3xl">
            <div
              aria-hidden="true"
              className="-mb-6 sm:-mb-8 md:-mb-10 lg:-mb-12"
            >
              <RevealText
                text={CINEMA_REVEAL_TEXT}
                align="left"
                textColor="text-slate-200 dark:text-white/10"
                overlayColor="text-amber-400/70 dark:text-amber-200/40"
                imageStartPosition="40% center"
                imageHoverPosition="52% center"
                fontSize="text-[clamp(4.25rem,17vw,9.5rem)]"
                letterDelay={0.065}
                overlayDelay={0.045}
                overlayDuration={0.45}
                springDuration={720}
                letterImages={letterImages}
                className="max-w-[44rem]"
                onActiveLetterChange={onActiveLetterChange}
              />
            </div>
            <div className="relative z-10 mb-4 text-[0.72rem] font-medium tracking-[0.28em] text-slate-500 uppercase dark:text-slate-400">
              {locale === 'zh-CN' ? '观影档案' : 'Movie Archive'}
            </div>
            <h1 className="relative z-10 -mt-1 text-4xl font-semibold tracking-[-0.04em] text-slate-950 sm:-mt-2 sm:text-5xl dark:text-slate-50">
              {title}
            </h1>
            <p className="mt-4 max-w-2xl text-[0.98rem] leading-7 text-slate-600 dark:text-slate-400">
              {description}
            </p>
          </div>
        </section>
      </div>
    </div>
  )
}
