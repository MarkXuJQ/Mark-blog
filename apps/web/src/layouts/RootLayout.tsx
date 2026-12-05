import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { LayoutGroup } from 'framer-motion'
import { Outlet, useLocation } from 'react-router-dom'
import { FloatingControlsContext } from '@/app/providers/FloatingControlsContext'
import { Footer } from '@/components/layout/Footer'
import { NavBar } from '@/components/layout/NavBar'
import { GlobalSearchHost } from '@/components/search/GlobalSearchHost'
import { PageTransitionHost } from '@/components/transitions/PageTransitionHost'
import {
  ThemeCurtain,
  type ThemeCurtainState,
} from '@/components/theme/ThemeCurtain'
import { ThemeToggle } from '@/components/theme/ThemeToggle'
import { useScrollVisibility } from '@/hooks/useScrollVisibility'
import { POST_SHARED_LAYOUT_GROUP_ID } from '@/lib/transitions/postSharedTransition'
import {
  resolveThemeModeTone,
  type ThemeMode,
  useTheme,
} from '@/hooks/useTheme'

const LazyDraggableBackToTop = lazy(() =>
  import('@/components/layout/DraggableBackToTop').then((module) => ({
    default: module.DraggableBackToTop,
  }))
)
const LazyGlobalLinkPreview = lazy(() =>
  import('@/components/article/GlobalLinkPreview').then((module) => ({
    default: module.GlobalLinkPreview,
  }))
)

const CURTAIN_TIMING_SCALE = 1.5
const CURTAIN_ENTER_MS = Math.round(180 * CURTAIN_TIMING_SCALE)
const CURTAIN_SWITCH_HOLD_MS = Math.round(120 * CURTAIN_TIMING_SCALE)
const CURTAIN_SETTLE_MS = Math.round(320 * CURTAIN_TIMING_SCALE)
const CURTAIN_EXIT_MS = Math.round(180 * CURTAIN_TIMING_SCALE)

function getResolvedThemeTone(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'light'
  return window.document.documentElement.classList.contains('dark')
    ? 'dark'
    : 'light'
}

function prefersReducedMotion() {
  if (typeof window === 'undefined') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function restoreScrollPosition(targetScrollY: number) {
  let frameId = 0
  let attempts = 0

  const restore = () => {
    attempts += 1
    const maxScrollY = Math.max(
      0,
      document.documentElement.scrollHeight - window.innerHeight
    )
    const nextScrollY = Math.min(targetScrollY, maxScrollY)
    window.scrollTo(0, nextScrollY)

    if (nextScrollY < targetScrollY && attempts < 12) {
      frameId = window.requestAnimationFrame(restore)
    }
  }

  // Measure the shared-layout target at its final document position. Retry
  // only when the list is not tall enough yet, such as during lazy mounting.
  restore()
  return () => {
    window.cancelAnimationFrame(frameId)
  }
}

export function RootLayout() {
  const { mode, setMode } = useTheme()
  const location = useLocation()
  const { pathname, search, hash } = location
  const routeKey = `${pathname}${search}`
  const previousRouteKeyRef = useRef(routeKey)
  const isNavBarVisible = useScrollVisibility()
  const [isOverlayOpen, setIsOverlayOpen] = useState(false)
  const [hasMobileBlogDrawerTrigger, setHasMobileBlogDrawerTrigger] =
    useState(false)
  // The footer container node, kept in state so the mobile drawer's observer can
  // re-attach whenever the footer remounts (node identity changes → subscribers
  // re-run). A plain ref would keep observing the unmounted node. Stable callback
  // ref: React would otherwise invoke it with null on every render and re-trigger
  // the state update below.
  const [footerNode, setFooterNode] = useState<HTMLDivElement | null>(null)
  const footerRefCallback = useCallback((node: HTMLDivElement | null) => {
    setFooterNode((current) => (current === node ? current : node))
  }, [])
  const [isTransitionActive, setIsTransitionActive] = useState(false)
  const [isSearchOpen, setIsSearchOpen] = useState(false)
  const [areClientInteractionsReady, setAreClientInteractionsReady] =
    useState(false)
  const [themeCurtain, setThemeCurtain] = useState<ThemeCurtainState | null>(
    null
  )
  const themeCurtainTimers = useRef<number[]>([])
  const isHome = pathname === '/'
  // The lab/projects route uses the brand's pure-white surface in light mode
  // instead of the site-wide cream, across the whole page shell (nav gutters,
  // content, footer) so the page feels like one continuous white surface.
  const isLabRoute = pathname === '/projects'
  const hasPageBackgroundUnderNav =
    pathname === '/life' ||
    pathname.startsWith('/life/') ||
    pathname === '/movies' ||
    pathname.startsWith('/movies/reviews/') ||
    pathname === '/projects'
  const hideBackToTop = pathname === '/' || hasMobileBlogDrawerTrigger
  const supportsLinkPreviews = pathname.startsWith('/blog/')

  const routeState = location.state as {
    preserveScroll?: boolean
    viewState?: { scrollY?: number }
  } | null
  const preserveScrollOnRouteChange = Boolean(routeState?.preserveScroll)
  const restoreScrollY =
    preserveScrollOnRouteChange &&
    typeof routeState?.viewState?.scrollY === 'number'
      ? Math.max(0, routeState.viewState.scrollY)
      : null

  useLayoutEffect(() => {
    const previousRouteKey = previousRouteKeyRef.current
    previousRouteKeyRef.current = routeKey

    if (restoreScrollY !== null) {
      return restoreScrollPosition(restoreScrollY)
    }

    if (previousRouteKey === routeKey || hash) {
      return
    }

    window.scrollTo(0, 0)
  }, [hash, restoreScrollY, routeKey])

  const clearThemeCurtainTimers = () => {
    themeCurtainTimers.current.forEach((timerId) => {
      window.clearTimeout(timerId)
    })
    themeCurtainTimers.current = []
  }

  const scheduleThemeCurtainTimer = (callback: () => void, delay: number) => {
    const timerId = window.setTimeout(() => {
      themeCurtainTimers.current = themeCurtainTimers.current.filter(
        (id) => id !== timerId
      )
      callback()
    }, delay)
    themeCurtainTimers.current.push(timerId)
  }

  const handleThemeModeChange = (nextMode: ThemeMode) => {
    const fromTone = getResolvedThemeTone()
    const toTone = resolveThemeModeTone(nextMode)

    if (nextMode === mode || prefersReducedMotion() || fromTone === toTone) {
      clearThemeCurtainTimers()
      setThemeCurtain(null)
      setMode(nextMode)
      return
    }

    clearThemeCurtainTimers()
    setThemeCurtain({ phase: 'enter', fromTone, toTone })

    window.requestAnimationFrame(() => {
      setThemeCurtain({ phase: 'cover', fromTone, toTone })
    })

    scheduleThemeCurtainTimer(() => {
      scheduleThemeCurtainTimer(() => {
        setMode(nextMode)
        setThemeCurtain({ phase: 'settle', fromTone, toTone })

        scheduleThemeCurtainTimer(() => {
          setThemeCurtain({ phase: 'exit', fromTone, toTone })
        }, CURTAIN_SETTLE_MS)

        scheduleThemeCurtainTimer(() => {
          setThemeCurtain(null)
        }, CURTAIN_SETTLE_MS + CURTAIN_EXIT_MS)
      }, CURTAIN_SWITCH_HOLD_MS)
    }, CURTAIN_ENTER_MS)
  }

  useEffect(() => {
    const onOverlayChange = (event: Event) => {
      const e = event as CustomEvent<{ open?: boolean }>
      setIsOverlayOpen(Boolean(e.detail?.open))
    }

    window.addEventListener('app:overlay', onOverlayChange as EventListener)
    return () =>
      window.removeEventListener(
        'app:overlay',
        onOverlayChange as EventListener
      )
  }, [])

  useEffect(() => {
    return clearThemeCurtainTimers
  }, [])

  useEffect(() => {
    if (window.__PRERENDER__) return
    setAreClientInteractionsReady(true)
  }, [])

  return (
    <div
      className={`relative flex min-h-screen w-full flex-col bg-[var(--page-background)] text-[var(--text-primary)] transition-colors duration-300 ${
        isLabRoute ? 'lab-page-shell' : ''
      }`}
    >
      {/* Sticky NavBar Container - Floating Effect */}
      <div
        className={`z-50 w-full transition-transform duration-300 ${
          isHome || hasPageBackgroundUnderNav
            ? 'pointer-events-none fixed inset-x-0 top-4'
            : 'pointer-events-none sticky top-4 mb-6'
        } ${
          isNavBarVisible &&
          !isOverlayOpen &&
          !isTransitionActive &&
          !isSearchOpen
            ? 'translate-y-0'
            : '-translate-y-32'
        }`}
      >
        <div className="pointer-events-auto mx-auto w-full max-w-[640px] px-4 md:max-w-[680px] lg:max-w-[720px] xl:max-w-[760px]">
          <NavBar mode={mode} onModeChange={handleThemeModeChange} />
        </div>
      </div>

      {/* Main Content Wrapper */}
      <main className="relative z-10 flex flex-1 flex-col">
        {/* Content Container */}
        <div className="relative z-20 flex flex-1 flex-col">
          <FloatingControlsContext.Provider
            value={{
              setHasMobileBlogDrawerTrigger,
              footerNode,
            }}
          >
            <LayoutGroup id={POST_SHARED_LAYOUT_GROUP_ID}>
              <Outlet />
            </LayoutGroup>
          </FloatingControlsContext.Provider>
        </div>

        {/* Footer Container - Pushed to bottom naturally.
            Keep this BELOW the content column (z-20): comment popovers such as
            Twikoo's emotion picker overflow the content downwards. When both
            columns shared z-20 the later sibling (footer) painted over the
            picker and swallowed every click in the overlap. */}
        {!isHome && !isOverlayOpen && !isTransitionActive && !isSearchOpen && (
          <div
            ref={footerRefCallback}
            className="relative z-0 mx-auto mt-auto w-full max-w-3xl px-4 pt-8 pb-8"
          >
            <Footer />
          </div>
        )}
      </main>

      {!isOverlayOpen ? (
        <ThemeToggle mode={mode} onModeChange={handleThemeModeChange} />
      ) : null}
      <ThemeCurtain state={themeCurtain} />
      {areClientInteractionsReady && !hideBackToTop && !isOverlayOpen ? (
        <Suspense fallback={null}>
          <LazyDraggableBackToTop />
        </Suspense>
      ) : null}
      <PageTransitionHost onActiveChange={setIsTransitionActive} />
      <GlobalSearchHost onOpenChange={setIsSearchOpen} />
      {areClientInteractionsReady && supportsLinkPreviews ? (
        <Suspense fallback={null}>
          <LazyGlobalLinkPreview />
        </Suspense>
      ) : null}
    </div>
  )
}
