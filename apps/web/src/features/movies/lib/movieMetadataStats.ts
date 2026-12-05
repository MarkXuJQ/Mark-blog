import type { CsvMovieItem } from './movieTypes'

export interface NamedCount {
  name: string
  count: number
  /** Mean star rating of the films this person or facet appears in. */
  averageRating: number | null
  /** Films watched, used to rank recurring collaborators above one-offs. */
  filmCount: number
  /** Rank score: watch count weighted by how highly the films were rated. */
  score: number
}

export interface MovieMetadataStats {
  /** Movies that carry detail metadata, i.e. the denominator for the facets. */
  enrichedCount: number
  totalCount: number
  /** Decade buckets such as `2010s`, oldest first. */
  decades: Array<{ decade: number; count: number }>
  /** Most-watched production countries. */
  countries: NamedCount[]
  /** Most-watched genres. */
  genres: NamedCount[]
  /** Most-watched directors, ranked by volume and rating. */
  directors: NamedCount[]
  /** Most-watched lead actors, ranked by volume and rating. */
  actors: NamedCount[]
  /** Average runtime of the enriched films, in minutes. */
  averageRuntimeMinutes: number | null
  /** Median release year, a compact "when was this made" signal. */
  medianYear: number | null
  /** Oldest and newest release year seen. */
  yearRange: { from: number; to: number } | null
  /** Mean personal star rating across the whole archive. */
  averagePersonalRating: number | null
  /** Five-star share of rated films, as a 0-1 fraction. */
  fiveStarShare: number | null
  /** Top-rated films, by personal rating then recency. */
  highlights: Array<{
    title: string
    year: number | null
    rating: number
    watchDate: string
  }>
}

/**
 * Rank score for a person/facet.
 *
 * The author asked for "highly rated AND often watched", so both terms matter:
 * film count dominates (a director you follow), and the mean rating of those
 * films breaks ties upward. A single five-star film should not outrank a
 * director you watched eight times, hence the sqrt on count.
 */
export function rankScore(filmCount: number, averageRating: number | null) {
  if (filmCount <= 0) return 0
  const quality = averageRating ?? 3
  return Math.sqrt(filmCount) * quality
}

function accumulate(
  bucket: Map<string, { films: number; ratings: number[] }>,
  name: string,
  rating: number | null
) {
  const key = name.trim()
  if (!key) return
  const entry = bucket.get(key) ?? { films: 0, ratings: [] }
  entry.films += 1
  if (rating !== null) entry.ratings.push(rating)
  bucket.set(key, entry)
}

function toRanked(
  bucket: Map<string, { films: number; ratings: number[] }>,
  limit: number,
  mode: 'volume' | 'blended' = 'volume'
): NamedCount[] {
  return (
    [...bucket.entries()]
      .map(([name, entry]) => {
        const averageRating =
          entry.ratings.length > 0
            ? entry.ratings.reduce((sum, value) => sum + value, 0) /
              entry.ratings.length
            : null
        return {
          name,
          count: entry.films,
          filmCount: entry.films,
          averageRating,
          score: rankScore(entry.films, averageRating),
        }
      })
      // People use the blended score, because the author asked for "highly rated
      // and often watched"; genres and regions are plain volume counts, where
      // nudging a 135-film region below a 111-film one by rating would just look
      // like a broken sort.
      .sort(
        (a, b) =>
          (mode === 'blended' ? b.score - a.score : 0) ||
          b.filmCount - a.filmCount ||
          a.name.localeCompare(b.name)
      )
      .slice(0, limit)
  )
}

/**
 * Aggregate Douban/TMDB facets for the movies page.
 *
 * Only entries that have metadata contribute to the facet counts, so
 * `totalCount` is reported alongside `enrichedCount` and the UI can disclose
 * partial coverage instead of presenting a subset as the whole library.
 */
export function buildMovieMetadataStats(
  movies: CsvMovieItem[],
  options: { topLimit?: number } = {}
): MovieMetadataStats {
  const topLimit = options.topLimit ?? 5
  const enriched = movies.filter((movie) => movie.metadata)

  const genres = new Map<string, { films: number; ratings: number[] }>()
  const countries = new Map<string, { films: number; ratings: number[] }>()
  const directors = new Map<string, { films: number; ratings: number[] }>()
  const actors = new Map<string, { films: number; ratings: number[] }>()
  const decadeCounts = new Map<number, number>()
  const years: number[] = []
  const runtimes: number[] = []
  const ratings: number[] = []

  for (const movie of movies) {
    if (movie.rating !== null) ratings.push(movie.rating)
  }

  for (const movie of enriched) {
    const metadata = movie.metadata
    if (!metadata) continue

    for (const genre of metadata.genres) {
      accumulate(genres, genre, movie.rating)
    }
    for (const country of metadata.countries) {
      accumulate(countries, country, movie.rating)
    }
    for (const director of metadata.directors) {
      accumulate(directors, director, movie.rating)
    }
    for (const actor of metadata.actors ?? []) {
      accumulate(actors, actor, movie.rating)
    }

    if (metadata.year) {
      years.push(metadata.year)
      const decade = Math.floor(metadata.year / 10) * 10
      decadeCounts.set(decade, (decadeCounts.get(decade) ?? 0) + 1)
    }

    if (metadata.durationMinutes && metadata.durationMinutes > 0) {
      runtimes.push(metadata.durationMinutes)
    }
  }

  const sortedYears = [...years].sort((a, b) => a - b)
  const medianYear =
    sortedYears.length > 0
      ? sortedYears[Math.floor(sortedYears.length / 2)]
      : null

  const averagePersonalRating =
    ratings.length > 0
      ? ratings.reduce((sum, value) => sum + value, 0) / ratings.length
      : null
  const fiveStarShare =
    ratings.length > 0
      ? ratings.filter((value) => value === 5).length / ratings.length
      : null

  const highlights = movies
    .filter((movie) => movie.rating !== null)
    .slice()
    .sort(
      (a, b) =>
        (b.rating ?? 0) - (a.rating ?? 0) ||
        (b.watchDate ?? '').localeCompare(a.watchDate ?? '')
    )
    .slice(0, 6)
    .map((movie) => ({
      title: movie.title,
      year: movie.metadata?.year ?? null,
      rating: movie.rating as number,
      watchDate: movie.watchDate,
    }))

  return {
    enrichedCount: enriched.length,
    totalCount: movies.length,
    decades: [...decadeCounts.entries()]
      .map(([decade, count]) => ({ decade, count }))
      .sort((a, b) => a.decade - b.decade),
    countries: toRanked(countries, topLimit),
    genres: toRanked(genres, topLimit),
    directors: toRanked(directors, topLimit, 'blended'),
    actors: toRanked(actors, topLimit, 'blended'),
    averageRuntimeMinutes:
      runtimes.length > 0
        ? Math.round(
            runtimes.reduce((total, value) => total + value, 0) /
              runtimes.length
          )
        : null,
    medianYear,
    yearRange:
      sortedYears.length > 0
        ? { from: sortedYears[0], to: sortedYears[sortedYears.length - 1] }
        : null,
    averagePersonalRating,
    fiveStarShare,
    highlights,
  }
}
