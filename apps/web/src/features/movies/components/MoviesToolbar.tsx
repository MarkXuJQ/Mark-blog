import { useEffect, useRef, useState } from 'react'
import { Box } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  LibrarySearchField,
  LibrarySearchMobileField,
  LibrarySearchTrigger,
} from '@/components/ui/LibrarySearch'
import { SelectMenu } from '@/components/ui/SelectMenu'
import { cn } from '@/lib/classNames'
import type { MovieFilter } from '@/features/movies/lib/movieTypes'

interface MoviesToolbarProps {
  keyword: string
  onKeywordChange: (value: string) => void
  movieFilter: MovieFilter
  onMovieFilterChange: (value: MovieFilter) => void
  shelfDepth: boolean
  onShelfDepthChange: (value: boolean) => void
}

export function MoviesToolbar({
  keyword,
  onKeywordChange,
  movieFilter,
  onMovieFilterChange,
  shelfDepth,
  onShelfDepthChange,
}: MoviesToolbarProps) {
  const { t } = useTranslation()
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const hasSearch = keyword.trim().length > 0
  const isMobileSearchVisible = isMobileSearchOpen || hasSearch
  const searchInputId = 'movies-library-search'

  useEffect(() => {
    if (!isMobileSearchOpen) return

    const frameId = requestAnimationFrame(() => {
      searchInputRef.current?.focus()
    })

    return () => {
      cancelAnimationFrame(frameId)
    }
  }, [isMobileSearchOpen])

  const filterMenu = (
    <SelectMenu
      value={movieFilter}
      options={[
        {
          value: 'all',
          label: t('movies.filters.allMovies'),
        },
        {
          value: 'reviews',
          label: t('movies.filters.withReviews'),
        },
      ]}
      onValueChange={onMovieFilterChange}
      label={t('movies.filters.label')}
      ariaLabel={t('movies.filters.label')}
      className="shrink-0"
      containerClassName="h-10 gap-1 rounded-[1.1rem] px-2.5 pr-2 sm:h-11 sm:gap-2 sm:px-3.5 sm:pr-3"
      labelClassName="hidden sm:inline"
      buttonClassName="max-w-[5.25rem] gap-1 text-sm sm:max-w-[6.8rem]"
      menuClassName="w-52 max-w-[calc(100vw-2rem)]"
    />
  )

  const depthButton = (
    <button
      type="button"
      aria-pressed={shelfDepth}
      aria-label={
        shelfDepth ? t('movies.layout.flat') : t('movies.layout.depth3d')
      }
      title={shelfDepth ? t('movies.layout.flat') : t('movies.layout.depth3d')}
      onClick={() => onShelfDepthChange(!shelfDepth)}
      className={cn(
        'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 sm:h-11 sm:w-11',
        shelfDepth
          ? 'border-slate-200 bg-slate-900 text-white dark:border-[#3a3f48] dark:bg-slate-100 dark:text-slate-900'
          : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:text-slate-700 dark:border-[#2b2f36] dark:bg-[#101215] dark:text-slate-400 dark:hover:text-slate-200'
      )}
    >
      <Box className="h-4 w-4" aria-hidden="true" />
    </button>
  )

  return (
    <section className="mb-6 pb-2">
      <div className="hidden min-w-0 items-center gap-3 sm:flex">
        <LibrarySearchField
          value={keyword}
          onValueChange={onKeywordChange}
          placeholder={t('movies.searchPlaceholder')}
          clearLabel={t('movies.clearSearch')}
          className="max-w-[20rem]"
        />

        <div className="ml-auto flex shrink-0 items-center gap-2.5">
          {filterMenu}
          {depthButton}
        </div>
      </div>

      <div className="relative z-20 min-h-11 sm:hidden">
        <div
          className={cn(
            'flex items-center justify-end gap-2.5 transition duration-200',
            isMobileSearchVisible
              ? 'pointer-events-none translate-x-3 opacity-0'
              : 'translate-x-0 opacity-100'
          )}
        >
          <LibrarySearchTrigger
            onClick={() => setIsMobileSearchOpen(true)}
            controls={searchInputId}
            expanded={isMobileSearchVisible}
            ariaLabel={t('movies.searchToggle')}
          />
          {filterMenu}
          {depthButton}
        </div>

        <LibrarySearchMobileField
          id={searchInputId}
          value={keyword}
          onValueChange={onKeywordChange}
          onBlur={() => {
            if (!keyword) setIsMobileSearchOpen(false)
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return

            if (keyword) {
              onKeywordChange('')
              return
            }

            setIsMobileSearchOpen(false)
          }}
          onClear={() => {
            onKeywordChange('')
            setIsMobileSearchOpen(false)
          }}
          visible={isMobileSearchVisible}
          placeholder={t('movies.searchPlaceholder')}
          clearLabel={t('movies.clearSearch')}
          closeLabel={t('movies.closeSearch')}
          inputRef={searchInputRef}
        />
      </div>
    </section>
  )
}
