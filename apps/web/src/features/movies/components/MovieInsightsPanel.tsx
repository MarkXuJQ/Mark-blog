import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ArrowUpRight, Sparkles } from 'lucide-react'
import type { MovieMetadataStats } from '@/features/movies/lib/movieMetadataStats'
import { DecadeChart } from '../charts/DecadeChart'
import { CountryDotMap } from '../charts/CountryDotMap'

interface MovieInsightsPanelProps {
  stats: MovieMetadataStats
}

/**
 * The sidebar insights card under the rating panel.
 *
 * Two shapes only, because a narrow column cannot carry a full report: when the
 * films were released, and where they came from as a dotted world map. The
 * written summary, genre radar and people rankings all live on /movies/stats,
 * reached by the button at the bottom.
 */
export function MovieInsightsPanel({ stats }: MovieInsightsPanelProps) {
  const { t } = useTranslation()

  // One chart per visit, picked at random. Two views sharing a narrow column
  // forced both to be small; a single one gets the whole card. The choice is
  // made once on mount so it stays stable while React re-renders.
  const [view] = useState<'decades' | 'regions'>(() =>
    Math.random() < 0.5 ? 'decades' : 'regions'
  )

  const peakDecade = stats.decades.reduce<{
    decade: number
    count: number
  } | null>(
    (best, item) => (!best || item.count > best.count ? item : best),
    null
  )

  const hasData = stats.enrichedCount > 0

  return (
    <section className="relative mt-5 overflow-hidden rounded-[1.75rem] border border-slate-200/70 bg-white/72 p-5 shadow-[0_10px_28px_-24px_rgba(15,23,42,0.34)] backdrop-blur dark:border-0 dark:bg-[#17191c]/92 dark:shadow-none">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-5 right-5 flex h-9 w-9 items-center justify-center rounded-full bg-[#ff5941] text-white shadow-[0_12px_28px_-18px_rgba(255,89,65,0.95)]"
      >
        <Sparkles size={16} strokeWidth={1.9} />
      </div>

      <div className="mb-4 pr-11">
        <h2 className="text-base font-semibold tracking-tight text-slate-950 dark:text-slate-50">
          {t('movies.insights.title')}
        </h2>
      </div>

      {hasData ? (
        view === 'decades' ? (
          <div>
            <div className="mb-3 flex items-baseline justify-between gap-3">
              <span className="text-[0.62rem] font-medium tracking-[0.18em] text-slate-500 uppercase dark:text-slate-400">
                {t('movies.stats.decades')}
              </span>
              {peakDecade ? (
                <span className="text-[10px] text-slate-400 tabular-nums dark:text-slate-500">
                  {t('movies.insights.peak', {
                    decade: peakDecade.decade,
                    count: peakDecade.count,
                  })}
                </span>
              ) : null}
            </div>
            <DecadeChart
              decades={stats.decades}
              className="mt-3"
              maxHeight={132}
            />
          </div>
        ) : (
          <div>
            <div className="mb-3 flex items-baseline justify-between gap-3">
              <span className="text-[0.62rem] font-medium tracking-[0.18em] text-slate-500 uppercase dark:text-slate-400">
                {t('movies.stats.countries')}
              </span>
              {stats.countries[0] ? (
                <span className="text-[10px] text-slate-400 dark:text-slate-500">
                  {stats.countries[0].name}
                </span>
              ) : null}
            </div>
            <CountryDotMap countries={stats.countries} />
          </div>
        )
      ) : (
        <p className="text-xs leading-5 text-slate-400 dark:text-slate-500">
          {t('movies.statsPage.noMetadata')}
        </p>
      )}

      <Link
        to="/movies/stats"
        className="mt-5 flex items-center justify-between gap-2 rounded-2xl bg-[#ff5941] px-4 py-3 text-[13px] font-semibold text-white shadow-[0_12px_26px_-16px_rgba(255,89,65,0.9)] transition hover:-translate-y-0.5 hover:bg-[#ff6a55] hover:shadow-[0_18px_34px_-18px_rgba(255,89,65,1)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ff5941]/45 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-[#17191c]"
      >
        <span>{t('movies.stats.openDetail')}</span>
        <ArrowUpRight size={15} strokeWidth={2.4} />
      </Link>
    </section>
  )
}
