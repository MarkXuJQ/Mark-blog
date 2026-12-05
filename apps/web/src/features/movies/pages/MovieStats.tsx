import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AnimatePresence, motion } from 'framer-motion'
import summaryRaw from '@content/movies/movie-summary.json'
import { Link } from 'react-router-dom'
import { ArrowLeft, Sparkles } from 'lucide-react'
import { Seo } from '@/app/seo/Seo'
import { useMovieCatalog } from '@/features/movies/hooks/useMovieCatalog'
import { buildMovieMetadataStats } from '@/features/movies/lib/movieMetadataStats'
import { MOVIE_RATING_COLORS } from '@/features/movies/lib/movieConstants'
import {
  DonutChart,
  type DonutChartSegment,
} from '@/features/movies/charts/DonutChart'
import { DecadeChart } from '@/features/movies/charts/DecadeChart'
import { CountryDotMap } from '@/features/movies/charts/CountryDotMap'
import { GenreRadar } from '@/features/movies/charts/GenreRadar'
import { Leaderboard } from '@/features/movies/charts/Leaderboard'
import { RankedList } from '@/features/movies/charts/RankedList'
import { CinemaBackdrop } from '@/features/movies/components/CinemaBackdrop'
import { cn } from '@/lib/classNames'

/**
 * The full viewing breakdown.
 *
 * This page exists so the sidebar can stay a single ring; everything that needs
 * reading room (decades, genres, regions, recurring people, the written review)
 * lives here.
 */
export function MovieStats() {
  const { t, i18n } = useTranslation()
  const catalog = useMovieCatalog()

  const stats = useMemo(
    () => buildMovieMetadataStats(catalog.movieItems, { topLimit: 5 }),
    [catalog.movieItems]
  )

  const [hoveredRating, setHoveredRating] = useState<string | null>(null)

  const slices = useMemo<DonutChartSegment[]>(() => {
    const ratings = catalog.movieItems
      .map((movie) => movie.rating)
      .filter((rating): rating is number => rating !== null)
    return [5, 4, 3, 2, 1].map((rating) => ({
      label: t('movies.rating.value', { rating, count: rating }),
      value: ratings.filter((value) => value === rating).length,
      color: MOVIE_RATING_COLORS[rating],
    }))
  }, [catalog.movieItems, t])

  const localeKey = i18n.language?.startsWith('zh') ? 'zh' : 'en'
  const review = (summaryRaw as { summaries?: Record<string, string[]> })
    .summaries?.[localeKey]

  return (
    <>
      <Seo
        title={t('movies.statsPage.title')}
        description={t('movies.statsPage.description')}
      />

      <div className="relative isolate w-full">
        {/*
          Upper band only, mirroring the movies page hero: same stills, same
          timed rotation, same fade into the page background. Only the vertical
          extent differs, ending where the report's first grid begins.
        */}
        <div
          aria-hidden="true"
          // Pulled up by the layout's nav offset (-96px) so the stills start
          // behind the floating navbar, exactly as the movies page hero does.
          className="pointer-events-none absolute inset-x-0 -top-24 h-[520px] overflow-hidden sm:h-[560px]"
        >
          <CinemaBackdrop intensity="page" />
        </div>
        <div className="relative z-10 mx-auto w-full max-w-5xl px-4 pt-28 pb-16">
          <Link
            to="/movies"
            className="inline-flex items-center gap-1.5 text-xs text-slate-500 transition hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
          >
            <ArrowLeft size={14} />
            {t('movies.statsPage.back')}
          </Link>

          {/* Headline numbers — the page opens straight into the data, with the
              title carried only by <Seo> for the browser tab and search. */}
          <section className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <MetricCard
              label={t('movies.statsPage.metrics.watched')}
              value={String(stats.totalCount)}
            />
            <MetricCard
              label={t('movies.statsPage.metrics.average')}
              value={
                stats.averagePersonalRating
                  ? stats.averagePersonalRating.toFixed(2)
                  : '—'
              }
            />
            <MetricCard
              label={t('movies.statsPage.metrics.fiveStar')}
              value={
                stats.fiveStarShare !== null
                  ? `${Math.round(stats.fiveStarShare * 100)}%`
                  : '—'
              }
            />
            <MetricCard
              label={t('movies.statsPage.metrics.runtime')}
              value={
                stats.averageRuntimeMinutes
                  ? `${stats.averageRuntimeMinutes}`
                  : '—'
              }
              suffix={t('movies.statsPage.metrics.minutes')}
            />
          </section>

          {/* Rating + decades */}
          <section className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
            <Card className="flex flex-col items-center justify-center gap-4">
              <SectionTitle>{t('movies.stats.ratingBreakdown')}</SectionTitle>
              <DonutChart
                data={slices}
                size={200}
                strokeWidth={18}
                animationDuration={1.1}
                animationDelayPerSegment={0.06}
                highlightOnHover
                onSegmentHover={(segment) =>
                  setHoveredRating(segment?.label ?? null)
                }
                centerContent={
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={hoveredRating ?? 'average'}
                      initial={{ opacity: 0, scale: 0.92 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.92 }}
                      transition={{ duration: 0.18, ease: 'circOut' }}
                      className="flex flex-col items-center justify-center text-center"
                    >
                      <p className="max-w-[7.5rem] truncate text-[10px] font-medium tracking-[0.14em] text-slate-400 uppercase dark:text-slate-500">
                        {hoveredRating ?? t('movies.stats.averageLabel')}
                      </p>
                      <p className="mt-1 text-3xl leading-none font-semibold tracking-[-0.03em] text-slate-950 tabular-nums dark:text-slate-50">
                        {hoveredRating
                          ? (slices.find((s) => s.label === hoveredRating)
                              ?.value ?? 0)
                          : (stats.averagePersonalRating?.toFixed(1) ?? '—')}
                      </p>
                      {hoveredRating ? (
                        <p className="mt-0.5 text-[10px] text-slate-400 tabular-nums dark:text-slate-500">
                          {Math.round(
                            ((slices.find((s) => s.label === hoveredRating)
                              ?.value ?? 0) /
                              Math.max(
                                slices.reduce((sum, s) => sum + s.value, 0),
                                1
                              )) *
                              100
                          )}
                          %
                        </p>
                      ) : null}
                    </motion.div>
                  </AnimatePresence>
                }
              />
              <div className="flex flex-wrap justify-center gap-x-3 gap-y-1.5">
                {[5, 4, 3, 2, 1].map((rating, index) => {
                  const label = t('movies.rating.value', {
                    rating,
                    count: rating,
                  })
                  return (
                    <button
                      key={rating}
                      type="button"
                      onMouseEnter={() => setHoveredRating(label)}
                      onMouseLeave={() => setHoveredRating(null)}
                      onFocus={() => setHoveredRating(label)}
                      onBlur={() => setHoveredRating(null)}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-full px-1.5 py-0.5 text-[11px] text-slate-500 transition-colors dark:text-slate-400',
                        hoveredRating === label &&
                          'bg-slate-100 dark:bg-[#23262c]'
                      )}
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: MOVIE_RATING_COLORS[rating] }}
                      />
                      {label}
                      <span className="font-medium text-slate-700 tabular-nums dark:text-slate-200">
                        {slices[index].value}
                      </span>
                    </button>
                  )
                })}
              </div>
            </Card>

            <Card>
              <div className="flex items-baseline justify-between gap-3">
                <SectionTitle>{t('movies.stats.decades')}</SectionTitle>
                {stats.yearRange ? (
                  <span className="text-[11px] text-slate-400 tabular-nums dark:text-slate-500">
                    {stats.yearRange.from}–{stats.yearRange.to}
                  </span>
                ) : null}
              </div>
              <DecadeChart decades={stats.decades} className="mt-6" />
              <div className="mt-5 flex flex-wrap gap-x-5 gap-y-1.5 border-t border-slate-200/80 pt-4 text-[11px] text-slate-500 dark:border-[#2b2f36] dark:text-slate-400">
                {stats.medianYear ? (
                  <span>
                    {t('movies.stats.medianYear', { year: stats.medianYear })}
                  </span>
                ) : null}
                {stats.yearRange ? (
                  <span>
                    {t('movies.statsPage.span', {
                      years: stats.yearRange.to - stats.yearRange.from,
                    })}
                  </span>
                ) : null}
              </div>
            </Card>
          </section>

          {/* Genres + regions */}
          <section className="mt-6 grid gap-6 md:grid-cols-2">
            <Card>
              <SectionTitle>{t('movies.stats.genres')}</SectionTitle>
              {stats.genres.length >= 3 ? (
                <GenreRadar genres={stats.genres} axes={6} className="mt-2" />
              ) : (
                <p className="mt-4 text-xs text-slate-400 dark:text-slate-500">
                  {t('movies.statsPage.noMetadata')}
                </p>
              )}
              <RankedList
                items={stats.genres.slice(0, 3)}
                showRating={false}
                className="mt-2 border-t border-slate-200/80 pt-4 dark:border-[#2b2f36]"
              />
            </Card>
            <Card>
              <SectionTitle>{t('movies.stats.countries')}</SectionTitle>
              <CountryDotMap countries={stats.countries} className="mt-4" />
              <RankedList
                items={stats.countries.slice(0, 3)}
                showRating={false}
                className="mt-4 border-t border-slate-200/80 pt-4 dark:border-[#2b2f36]"
              />
            </Card>
          </section>

          {/* People */}
          <section className="mt-6 grid gap-6 md:grid-cols-2">
            <Card>
              <SectionTitle>{t('movies.stats.directors')}</SectionTitle>
              <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                {t('movies.statsPage.peopleHint')}
              </p>
              <Leaderboard
                items={stats.directors}
                className="mt-4"
                emptyHint={t('movies.statsPage.noMetadata')}
              />
            </Card>
            <Card>
              <SectionTitle>{t('movies.stats.actors')}</SectionTitle>
              <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                {t('movies.statsPage.peopleHint')}
              </p>
              <Leaderboard
                items={stats.actors}
                className="mt-4"
                emptyHint={t('movies.statsPage.noActors')}
              />
            </Card>
          </section>

          {/* Written take */}
          {Array.isArray(review) && review.length > 0 ? (
            <section className="mt-6">
              <div className="relative overflow-hidden rounded-[1.75rem] border border-slate-200/70 bg-white/72 p-6 shadow-[0_10px_28px_-24px_rgba(15,23,42,0.34)] backdrop-blur sm:p-8 dark:border-0 dark:bg-[#17191c]/92 dark:shadow-none">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-10 -right-10 h-40 w-40 rounded-full bg-gradient-to-br from-amber-200/40 to-rose-200/40 blur-3xl dark:from-amber-500/10 dark:to-rose-500/10"
                />
                <div className="relative">
                  <div className="flex items-center gap-2">
                    <Sparkles size={14} className="text-amber-500" />
                    <SectionTitle>
                      {t('movies.statsPage.reviewTitle')}
                    </SectionTitle>
                  </div>
                  <div className="mt-4 space-y-4">
                    {review.map((paragraph, index) => (
                      <p
                        key={index}
                        className="text-[0.94rem] leading-8 text-slate-700 dark:text-slate-300"
                      >
                        {paragraph}
                      </p>
                    ))}
                  </div>
                  <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-200/80 pt-4 text-[11px] text-slate-400 dark:border-[#2b2f36] dark:text-slate-500">
                    <span>
                      {(summaryRaw as { source?: string }).source === 'llm'
                        ? t('movies.statsPage.reviewSignatureLlm')
                        : t('movies.statsPage.reviewSignature')}
                    </span>
                    <span className="text-slate-300 dark:text-slate-600">
                      ·
                    </span>
                    <span>
                      {t('movies.statsPage.coverage', {
                        enriched: stats.enrichedCount,
                        total: stats.totalCount,
                      })}
                    </span>
                  </div>
                </div>
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </>
  )
}

function MetricCard({
  label,
  value,
  suffix,
}: {
  label: string
  value: string
  suffix?: string
}) {
  return (
    <div className="rounded-2xl border border-slate-200/70 bg-white/72 px-4 py-4 backdrop-blur dark:border-0 dark:bg-[#17191c]/92">
      <div className="text-[0.62rem] font-medium tracking-[0.18em] text-slate-500 uppercase dark:text-slate-400">
        {label}
      </div>
      <div className="mt-2 flex items-baseline gap-1">
        <span className="text-2xl leading-none font-semibold tracking-[-0.03em] text-slate-950 tabular-nums dark:text-slate-50">
          {value}
        </span>
        {suffix ? (
          <span className="text-[11px] text-slate-400 dark:text-slate-500">
            {suffix}
          </span>
        ) : null}
      </div>
    </div>
  )
}

function Card({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'rounded-[1.75rem] border border-slate-200/70 bg-white/72 p-6 shadow-[0_10px_28px_-24px_rgba(15,23,42,0.34)] backdrop-blur dark:border-0 dark:bg-[#17191c]/92 dark:shadow-none',
        className
      )}
    >
      {children}
    </div>
  )
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-[0.68rem] font-medium tracking-[0.22em] text-slate-500 uppercase dark:text-slate-400">
      {children}
    </h2>
  )
}
