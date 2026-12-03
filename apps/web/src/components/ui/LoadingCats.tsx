// Copyright (c) 2026 Bruno Delorence. MIT License.
// Adapted from https://brunodelorence.com/components/loading-cats
// One randomly chosen grey tile, used as the fallback for any slow load.
// The tile stays inline and disappears as soon as real page content is
// rendered — lazy widgets that never resolve must not leave a cat on screen.

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import '@/assets/styles/loading-cats.css'

type Eyes = 'open' | 'sleep' | 'star'
type LoadingCatTile = 'bounce' | 'word' | 'pile' | 'progress'

const TILES: LoadingCatTile[] = ['bounce', 'word', 'pile', 'progress']
let lastTile = -1

function pickTile() {
  let next = Math.floor(Math.random() * TILES.length)
  if (next === lastTile) {
    next =
      (next + 1 + Math.floor(Math.random() * (TILES.length - 1))) % TILES.length
  }
  lastTile = next
  return TILES[next]
}

// A loader that can never finish (cold Twikoo, failed lazy data, …) would
// otherwise keep a placeholder on screen forever. Keep the grace period short:
// content normally arrives well before it, and the timeout is only a ceiling.
const LOADER_TIMEOUT_MS = 1800

const IGNORED_CONTENT =
  '.lc-root, [aria-hidden="true"], [data-loading-placeholder], footer, script, style, noscript'

/** True when the page already shows readable text outside any loader. */
function pageHasContent() {
  const root = document.querySelector('main') ?? document.body
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const text = node.nodeValue?.trim()
      if (!text || !/[\p{L}\p{N}]/u.test(text)) {
        return NodeFilter.FILTER_REJECT
      }
      const parent = node.parentElement
      if (!parent || parent.closest(IGNORED_CONTENT)) {
        return NodeFilter.FILTER_REJECT
      }
      const range = document.createRange()
      range.selectNodeContents(node)
      const visible = Array.from(range.getClientRects()).some(
        (rect) => rect.width > 0 && rect.height > 0
      )
      return visible ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
    },
  })
  return walker.nextNode() !== null
}

// One observer shared by every cat on the page. Route fallbacks have no text
// in <main>, so the cat can still cover the initial blank load; once any
// article/heading/widget text appears, all cats unmount together.
let contentReady = false
const contentListeners = new Set<() => void>()
let contentObserver: MutationObserver | null = null
let contentFrame = 0

const getContentReady = () => contentReady
const getServerContentReady = () => false

function syncContentReady() {
  const next = pageHasContent()
  if (next === contentReady) return
  contentReady = next
  contentListeners.forEach((listener) => listener())
}

function scheduleContentCheck() {
  if (contentFrame) return
  contentFrame = window.requestAnimationFrame(() => {
    contentFrame = 0
    syncContentReady()
  })
}

function subscribeContent(listener: () => void) {
  contentListeners.add(listener)
  if (!contentObserver && typeof MutationObserver !== 'undefined') {
    contentObserver = new MutationObserver(scheduleContentCheck)
    contentObserver.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden'],
    })
  }
  document.addEventListener('visibilitychange', scheduleContentCheck)
  window.addEventListener('resize', scheduleContentCheck)
  syncContentReady()

  return () => {
    contentListeners.delete(listener)
    document.removeEventListener('visibilitychange', scheduleContentCheck)
    window.removeEventListener('resize', scheduleContentCheck)
    if (contentListeners.size === 0) {
      contentObserver?.disconnect()
      contentObserver = null
      if (contentFrame) window.cancelAnimationFrame(contentFrame)
      contentFrame = 0
    }
  }
}

function usePageContentReady() {
  return useSyncExternalStore(
    subscribeContent,
    getContentReady,
    getServerContentReady
  )
}

const u = (n: number) => `calc(var(--u) * ${n})`

function box(
  left: number,
  top: number,
  width: number,
  height: number,
  origin?: [number, number]
): CSSProperties {
  return {
    left: u(left),
    top: u(top),
    width: u(width),
    height: u(height),
    transformOrigin: origin ? `${u(origin[0])} ${u(origin[1])}` : undefined,
  }
}

const star = (x: number, y: number, r: number) =>
  `M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z`

function Cat({
  eyes = 'open',
  round = false,
  className,
  style,
}: {
  eyes?: Eyes
  round?: boolean
  className?: string
  style?: CSSProperties
}) {
  return (
    <svg
      className={className}
      style={style}
      viewBox={round ? '0 -4 150 108' : '0 0 150 104'}
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M23 38L29 4L52 22ZM76 22L99 4L105 38Z"
        transform={round ? 'translate(0 -7)' : undefined}
        fill="var(--lc-cat-eye)"
        stroke="currentColor"
        strokeWidth="6"
        strokeLinejoin="round"
      />
      <path
        d="M106 96C121 101 134 100 143 87"
        fill="none"
        stroke="currentColor"
        strokeWidth="7"
        strokeLinecap="round"
      />
      <path
        d={
          round
            ? 'M64 11C104 11 128 41 128 68C128 94 100 104 64 104C28 104 0 94 0 68C0 41 24 11 64 11Z'
            : 'M64 18C101 18 124 44 124 71C124 93 99 102 64 102C29 102 4 93 4 71C4 44 27 18 64 18Z'
        }
        fill="currentColor"
      />
      <g fill="var(--lc-cat-eye)">
        {eyes === 'open' ? (
          <>
            <rect x="39.5" y="38" width="11" height="20" rx="5.5" />
            <rect x="70.5" y="38" width="11" height="20" rx="5.5" />
          </>
        ) : null}
        {eyes === 'sleep' ? (
          <>
            <rect x="33" y="44.5" width="21" height="7" rx="3.5" />
            <rect x="64" y="44.5" width="21" height="7" rx="3.5" />
          </>
        ) : null}
        {eyes === 'star' ? (
          <path d={`${star(36.5, 63, 11)}${star(71, 63, 11)}`} />
        ) : null}
      </g>
    </svg>
  )
}

const LETTERS = {
  L: { width: 40, d: 'M0 0H14V52H40V66H0Z' },
  A: {
    width: 57,
    d: 'M20 0H37L57 66H43L38.8 52H18.2L14 66H0ZM28.5 16L22 40H35Z',
  },
  D: {
    width: 51,
    d: 'M0 0H22C39 0 51 14 51 33C51 52 39 66 22 66H0ZM14 14H22C31 14 37 22 37 33C37 44 31 52 22 52H14Z',
  },
}

function Letter({
  letter,
  className,
}: {
  letter: keyof typeof LETTERS
  className?: string
}) {
  const { width, d } = LETTERS[letter]
  return (
    <svg
      className={className}
      style={{ width: u(width) }}
      viewBox={`0 0 ${width} 66`}
      aria-hidden="true"
      focusable="false"
    >
      <path d={d} fillRule="evenodd" fill="currentColor" />
    </svg>
  )
}

function BounceTile() {
  return (
    <div className="lc-tile lc-bounce" role="img" aria-hidden="true">
      <span className="lc-puff lc-puff-big-left" />
      <span className="lc-puff lc-puff-big-right" />
      <span className="lc-puff lc-puff-small lc-puff-small-left" />
      <span className="lc-puff lc-puff-small lc-puff-small-right" />
      <Cat
        className="lc-cat lc-bounce-cat"
        style={box(124, 141, 150, 104, [64, 102])}
      />
      <span className="lc-pad" />
    </div>
  )
}

function WordTile() {
  return (
    <div className="lc-tile lc-word" role="img" aria-hidden="true">
      <div className="lc-word-row">
        <Letter letter="L" className="lc-letter-l" />
        <span className="lc-slot">
          <span className="lc-ring">
            <span className="lc-band" />
          </span>
        </span>
        <Letter letter="A" className="lc-letter-a" />
        <Letter letter="D" />
      </div>
    </div>
  )
}

const PILE: {
  eyes: Eyes
  tone: 'ink' | 'soft'
  name: string
  style: CSSProperties
}[] = [
  {
    eyes: 'sleep',
    tone: 'ink',
    name: 'pile-d',
    style: box(73.3, 23.4, 177.5, 107.7, [75.7, 105.7]),
  },
  {
    eyes: 'star',
    tone: 'soft',
    name: 'pile-a',
    style: box(3.4, 108.8, 171, 105, [73.1, 103]),
  },
  {
    eyes: 'open',
    tone: 'ink',
    name: 'pile-b',
    style: box(143, 94, 181.5, 119.6, [77.4, 117.3]),
  },
  {
    eyes: 'star',
    tone: 'soft',
    name: 'pile-c',
    style: {
      ...box(269.3, 74.7, 177.5, 111.3, [75.7, 64.3]),
      transform: 'rotate(-84deg)',
    },
  },
]

function PileTile() {
  return (
    <div className="lc-tile lc-pile" role="img" aria-hidden="true">
      <span className="lc-leaf lc-leaf-left" />
      <span className="lc-leaf lc-leaf-right" />
      {PILE.map(({ eyes, tone, name, style }) => (
        <Cat
          key={name}
          eyes={eyes}
          className={`lc-cat lc-${name} ${tone === 'soft' ? 'lc-soft' : ''}`}
          style={style}
        />
      ))}
    </div>
  )
}

const CORNERS = ['br', 'tl', 'bl', 'tr'] as const

function ProgressTile({ labels }: { labels: readonly string[] }) {
  const value = 0.5
  const stage = value >= 1 ? 3 : value >= 0.75 ? 2 : value >= 0.5 ? 1 : 0

  return (
    <div
      className="lc-tile lc-progress"
      role="progressbar"
      aria-label={labels[0]}
      data-stage={stage}
      data-mode="loop"
      style={{ '--p': value } as CSSProperties}
    >
      {CORNERS.map((corner) => (
        <span
          key={corner}
          className={`lc-corner ${corner === 'br' ? '' : `lc-${corner}`}`}
          aria-hidden="true"
        >
          <span className={`lc-swing lc-swing-${corner}`}>
            <Cat
              round
              className="lc-peek"
              style={box(263.5, 182.4, 157.5, 113.4, [63.5, 54.6])}
            />
          </span>
        </span>
      ))}
      <span className="lc-steps" aria-hidden="true">
        {labels.slice(0, 4).map((text, index) => (
          <span key={index} className={`lc-label lc-label-${index}`}>
            {text}
          </span>
        ))}
      </span>
      <span className="lc-track" aria-hidden="true">
        <span className="lc-fill" />
      </span>
    </div>
  )
}

export function LoadingCat({
  maxWidth,
  className,
  persistent = false,
  hideOnContent = false,
}: {
  maxWidth?: number | string
  className?: string
  // Callers that own their own loading lifecycle keep the cat until they
  // unmount it, instead of relying on the page-content/timeout heuristics.
  persistent?: boolean
  // Usually paired with persistent: keep the cat while data is loading, but
  // remove it immediately once real page content is visible.
  hideOnContent?: boolean
} = {}) {
  const { t } = useTranslation()
  const rootRef = useRef<HTMLDivElement | null>(null)
  const [tile, setTile] = useState<LoadingCatTile>(pickTile)
  const [running, setRunning] = useState(true)
  const contentReady = usePageContentReady()
  const [timedOut, setTimedOut] = useState(false)
  const hidden = hideOnContent
    ? contentReady
    : !persistent && (contentReady || timedOut)

  useEffect(() => {
    if (persistent) return

    const timer = window.setTimeout(() => setTimedOut(true), LOADER_TIMEOUT_MS)
    return () => window.clearTimeout(timer)
  }, [persistent])

  // A loader we keep on screen until data arrives should not look frozen on
  // one tile while a slow request is still in flight.
  useEffect(() => {
    if (!persistent) return

    const timer = window.setInterval(() => setTile(pickTile()), 2400)
    return () => window.clearInterval(timer)
  }, [persistent])

  useEffect(() => {
    const root = rootRef.current
    if (hidden || !root || typeof IntersectionObserver === 'undefined') return

    let visible = true
    const sync = () => setRunning(visible && !document.hidden)
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      sync()
    })
    observer.observe(root)
    document.addEventListener('visibilitychange', sync)

    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', sync)
    }
  }, [hidden])

  const labels = [
    t('loadingCat.loading'),
    t('loadingCat.halfway'),
    t('loadingCat.almost'),
    t('loadingCat.done'),
  ] as const

  const loader = (
    <div
      ref={rootRef}
      className={['lc-root', className].filter(Boolean).join(' ')}
      data-persistent={persistent || undefined}
      style={
        maxWidth === undefined
          ? undefined
          : ({
              '--lc-max-width':
                typeof maxWidth === 'number' ? `${maxWidth}px` : maxWidth,
            } as CSSProperties)
      }
      role="status"
      aria-busy="true"
      aria-label={t('loadingCat.label')}
    >
      <div className="lc-grid" data-run={running ? 'play' : 'still'}>
        {tile === 'bounce' ? (
          <BounceTile />
        ) : tile === 'word' ? (
          <WordTile />
        ) : tile === 'pile' ? (
          <PileTile />
        ) : (
          <ProgressTile labels={labels} />
        )}
      </div>
    </div>
  )

  if (hidden) return null

  // Portal to <body> so `position: fixed` is always relative to the viewport:
  // transformed/contained ancestors would otherwise shift the cat off-centre.
  // The content-aware hide above keeps this overlay from ever lingering.
  return typeof document === 'undefined'
    ? loader
    : createPortal(loader, document.body)
}
