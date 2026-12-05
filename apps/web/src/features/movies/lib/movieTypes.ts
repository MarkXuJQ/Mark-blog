export type MovieFilter = 'all' | 'reviews'

export interface MovieOverride {
  platform?: string
  note?: string
  tmdbId?: number | string
  tmdbQuery?: string
  reviewSlug?: string
}

/** Douban detail facets captured by `scripts/sync-douban-movies.js --metadata`. */
export interface MovieMetadata {
  year: number | null
  type: string
  genres: string[]
  countries: string[]
  languages: string[]
  directors: string[]
  /** Top-billed cast, captured by the TMDB path. */
  actors?: string[]
  durationMinutes: number | null
  rating: string
  originalTitle: string
  /** TMDB poster URL from the sync (`/w342/` on the CDN); '' when unknown. */
  cover: string
  fetchedAt?: string
}

/** Shape of `content/movies/movie-metadata.json`. */
export interface MovieMetadataFile {
  syncedAt?: string | null
  source?: string
  complete?: boolean
  movies?: Record<string, MovieMetadata>
}

export interface CsvMovieItem {
  id: string
  subjectId: string
  title: string
  originalTitle: string
  link: string
  watchDate: string
  rating: number | null
  platform: string
  note: string
  tmdbId: number | null
  tmdbQuery: string
  reviewSlug: string
  reviewSummary: string
  metadata: MovieMetadata | null
}

export interface TmdbSearchMovie {
  id: number
  title?: string
  original_title?: string
  poster_path?: string | null
  backdrop_path?: string | null
  release_date?: string
}

export interface TmdbEnrichedMovie {
  tmdbId: number
  tmdbTitle: string
  tmdbOriginalTitle: string
  posterUrl: string
  backdropUrl: string
  releaseDate: string
}
