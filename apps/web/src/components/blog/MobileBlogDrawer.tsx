import { useContext, useEffect, useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { NavLink, useLocation } from 'react-router-dom'
import { AnimatePresence, motion, inView } from 'framer-motion'
import { FileText, Layers, X } from 'lucide-react'
import { FiSidebar } from 'react-icons/fi'
import { RiLinksLine, RiSubwayFill } from 'react-icons/ri'
import { cn } from '@/lib/classNames'
import { getImageUrl } from '@/lib/image'
import { TRAVELLINGS_URL } from '@/lib/links/socialLinks'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import type { LayoutMode } from '@/hooks/useReaderMode'
import { FloatingControlsContext } from '@/app/providers/FloatingControlsContext'

interface MobileBlogDrawerProps {
  mode: LayoutMode
  onModeChange: (mode: LayoutMode) => void
}

const PORTAL_ROOT_ID = 'mobile-blog-drawer-root'
// Mobile only offers the two reading surfaces: rich (丰富) and simple (简洁).
// The clean (无框) mode stays a desktop-only option.
const MOBILE_LAYOUT_MODES: LayoutMode[] = ['rich', 'simple']

export function MobileBlogDrawer({ mode, onModeChange }: MobileBlogDrawerProps) {
  const { t, i18n } = useTranslation()
  const location = useLocation()
  const { setHasMobileBlogDrawerTrigger, footerNode } = useContext(
    FloatingControlsContext
  )
  const [open, setOpen] = useState(false)
  const [portalRoot, setPortalRoot] = useState<HTMLElement | null>(null)
  const isDrawerTriggerVisible = useMediaQuery('(max-width: 1023px)')
  const isZh = i18n.language?.startsWith('zh')
  const shouldShowTrigger =
    location.pathname === '/blog' ||
    location.pathname === '/archive' ||
    location.pathname === '/links'
  const isTriggerAvailable = shouldShowTrigger && isDrawerTriggerVisible
  // The drawer only offers rich/simple; a desktop-chosen `clean` preference should
  // present as the rich surface here (display-only normalization — the stored
  // preference and desktop rendering are untouched).
  const mobileMode = mode === 'clean' ? 'rich' : mode

  // Library-backed footer-avoidance (framer-motion `inView` → IntersectionObserver):
  // lifts the trigger above the footer whenever it scrolls into view, replacing the
  // previous hand-rolled rAF + scroll/resize listener. Keyed on the footer node
  // itself: whenever RootLayout remounts the footer (e.g. an overlay closes), the
  // node identity changes and this effect re-subscribes to the fresh element.
  const [triggerBottom, setTriggerBottom] = useState(24)
  useEffect(() => {
    if (!footerNode) {
      setTriggerBottom(24)
      return
    }
    let measureFrame = 0
    const measure = () => {
      cancelAnimationFrame(measureFrame)
      measureFrame = requestAnimationFrame(() => {
        setTriggerBottom(footerNode.getBoundingClientRect().height + 8)
      })
    }
    // `onStart` fires on entering the viewport; the returned function runs on the
    // next leave, which is how we track the current visibility state.
    const onEnter = () => {
      measure()
      window.addEventListener('resize', measure)
      return () => {
        setTriggerBottom(24)
        window.removeEventListener('resize', measure)
      }
    }
    return inView(footerNode, onEnter, { margin: '0px 0px -16px 0px' })
  }, [footerNode])

  useEffect(() => {
    if (window.__PRERENDER__) return

    let root = document.getElementById(PORTAL_ROOT_ID)
    if (!root) {
      root = document.createElement('div')
      root.id = PORTAL_ROOT_ID
      document.body.appendChild(root)
    }
    setPortalRoot(root)
  }, [])

  useEffect(() => {
    setOpen(false)
  }, [location.pathname])

  useEffect(() => {
    if (!shouldShowTrigger) setOpen(false)
  }, [shouldShowTrigger])

  useLayoutEffect(() => {
    setHasMobileBlogDrawerTrigger(isTriggerAvailable)
    return () => {
      setHasMobileBlogDrawerTrigger(false)
    }
  }, [isTriggerAvailable, setHasMobileBlogDrawerTrigger])

  useEffect(() => {
    if (!open) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [open])

  useEffect(() => {
    if (!open) return

    window.dispatchEvent(
      new CustomEvent('app:overlay', { detail: { open: true } })
    )
    return () => {
      window.dispatchEvent(
        new CustomEvent('app:overlay', { detail: { open: false } })
      )
    }
  }, [open])

  const linksLabel = isZh ? '朋友们' : 'Friends'
  const signature = isZh
    ? '光阴分百份，此周占二分。'
    : 'One of fifty-two, two percent of the year.'

  return (
    <>
      {portalRoot
        ? createPortal(
            <>
              {isTriggerAvailable && !open ? (
                <motion.button
                  type="button"
                  className={styles.trigger}
                  animate={{ bottom: triggerBottom }}
                  initial={false}
                  transition={{
                    type: 'spring',
                    stiffness: 380,
                    damping: 32,
                    mass: 0.9,
                  }}
                  onClick={() => setOpen(true)}
                  data-mobile-blog-drawer-trigger="true"
                  aria-label={isZh ? '打开博客侧栏' : 'Open blog drawer'}
                >
                  <FiSidebar
                    size={20}
                    strokeWidth={1.6}
                    className="h-5 w-5"
                    aria-hidden="true"
                  />
                </motion.button>
              ) : null}

              <AnimatePresence>
                {open ? (
                  <>
                    <motion.button
                      type="button"
                      className={styles.backdrop}
                      aria-label={isZh ? '关闭博客侧栏' : 'Close blog drawer'}
                      onClick={() => setOpen(false)}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.18 }}
                    />

                    <motion.aside
                      className={styles.drawer}
                      role="dialog"
                      aria-modal="true"
                      aria-label={isZh ? '博客侧栏' : 'Blog drawer'}
                      initial={{ x: '-100%' }}
                      animate={{ x: 0 }}
                      exit={{ x: '-100%' }}
                      transition={{
                        type: 'spring',
                        stiffness: 350,
                        damping: 33,
                      }}
                    >
                      <div className={styles.profile}>
                        <div
                          className={styles.profileBackdrop}
                          aria-hidden="true"
                        />
                        <div
                          className={styles.profileScrim}
                          aria-hidden="true"
                        />
                        <button
                          type="button"
                          className={styles.closeButton}
                          onClick={() => setOpen(false)}
                          aria-label={isZh ? '关闭' : 'Close'}
                        >
                          <X size={18} aria-hidden="true" />
                        </button>
                        <div className={styles.avatarWrapper}>
                          <img
                            src={getImageUrl('/images/IMG_1766.JPG')}
                            alt="Profile Avatar"
                            width={72}
                            height={72}
                            loading="lazy"
                            decoding="async"
                            className={styles.avatar}
                          />
                        </div>
                        <h2 className={cn(styles.profileName, 'font-brand')}>Mark Xu</h2>
                        <p className={styles.profileSignature}>{signature}</p>
                      </div>

                      <nav
                        className={styles.nav}
                        aria-label={isZh ? '博客导航' : 'Blog navigation'}
                      >
                        <DrawerLink
                          to="/blog"
                          icon={<FileText size={18} aria-hidden="true" />}
                          label={t('nav.blog')}
                        />
                        <DrawerLink
                          to="/archive"
                          icon={<Layers size={18} aria-hidden="true" />}
                          label={t('blog.sidebar.archive.title')}
                        />
                        <DrawerLink
                          to="/links"
                          icon={<RiLinksLine size={18} aria-hidden="true" />}
                          label={linksLabel}
                        />
                        <DrawerExternalLink
                          href={TRAVELLINGS_URL}
                          icon={<RiSubwayFill size={18} aria-hidden="true" />}
                          label={t('travellings.title')}
                          ariaLabel={t('travellings.aria')}
                        />
                      </nav>

                      <div className={styles.modePanel}>
                        <p className={styles.modeTitle}>
                          {t('blog.layoutSwitcher.label')}
                        </p>
                        <div className="mt-2 grid grid-cols-2 gap-1.5">
                          {MOBILE_LAYOUT_MODES.map((option) => (
                            <button
                              key={option}
                              type="button"
                              onClick={() => onModeChange(option)}
                              aria-pressed={mobileMode === option}
                              className={cn(
                                styles.modeButton,
                                mobileMode === option && styles.modeButtonActive
                              )}
                            >
                              {t(`blog.layoutSwitcher.${option}`)}
                            </button>
                          ))}
                        </div>
                      </div>
                    </motion.aside>
                  </>
                ) : null}
              </AnimatePresence>
            </>,
            portalRoot
          )
        : null}
    </>
  )
}

function DrawerLink({
  to,
  icon,
  label,
}: {
  to: string
  icon: React.ReactNode
  label: string
}) {
  return (
    <NavLink to={to} className={({ isActive }) => styles.navLink(isActive)}>
      <span className={styles.navIcon}>{icon}</span>
      <span>{label}</span>
    </NavLink>
  )
}

function DrawerExternalLink({
  href,
  icon,
  label,
  ariaLabel,
}: {
  href: string
  icon: React.ReactNode
  label: string
  ariaLabel: string
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={styles.navLink(false)}
      aria-label={ariaLabel}
      title={ariaLabel}
    >
      <span className={styles.navIcon}>{icon}</span>
      <span>{label}</span>
    </a>
  )
}

const styles = {
  trigger:
    'fixed right-6 z-[88] inline-flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-white/90 text-slate-600 shadow-sm backdrop-blur transition-[background-color,color] duration-200 ease-out hover:bg-slate-50 lg:hidden dark:border-[var(--border-color)] dark:bg-[color-mix(in_srgb,var(--surface-card)_92%,transparent)] dark:text-[var(--text-secondary)] dark:hover:bg-[var(--surface-card)] dark:hover:text-[var(--text-primary)]',
  backdrop:
    'fixed inset-0 z-[89] bg-slate-950/24 backdrop-blur-[2px] lg:hidden',
  drawer:
    'font-round fixed inset-y-0 left-0 z-[90] flex w-[min(72vw,300px)] min-w-[260px] flex-col overflow-hidden border-r border-slate-200 bg-white shadow-2xl lg:hidden dark:border-[var(--border-color)] dark:bg-[var(--surface-card)]',
  profile:
    'relative flex min-h-[208px] flex-col items-center overflow-hidden px-5 pt-8 pb-5 text-center',
  profileBackdrop:
    "absolute inset-x-0 top-0 z-0 h-[14rem] bg-[image:url('/images/day-640.avif')] bg-cover bg-center blur-[1.2px] scale-[1.02] [mask-image:linear-gradient(to_bottom,black_0%,black_58%,rgba(0,0,0,0.82)_74%,transparent_100%)] [-webkit-mask-image:linear-gradient(to_bottom,black_0%,black_58%,rgba(0,0,0,0.82)_74%,transparent_100%)] dark:bg-[image:url('/images/night-640.avif')]",
  profileScrim:
    'absolute inset-x-0 top-0 z-[1] h-[14rem] bg-[linear-gradient(180deg,rgba(255,255,255,0.08),rgba(255,255,255,0)_24%,rgba(255,255,255,0.62)_58%,rgba(255,255,255,0.96)_82%,rgba(255,255,255,1)_100%)] dark:bg-[linear-gradient(180deg,rgba(20,20,20,0.12),rgba(28,29,31,0)_24%,rgba(28,29,31,0.56)_58%,rgba(28,29,31,0.94)_82%,var(--surface-card)_100%)]',
  closeButton:
    'absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-white/72 text-slate-600 backdrop-blur transition-colors hover:bg-white hover:text-slate-900 dark:bg-black/24 dark:text-slate-300 dark:hover:bg-black/36 dark:hover:text-white',
  avatarWrapper:
    'relative z-10 mb-3 overflow-hidden rounded-full border-4 border-slate-100 shadow-sm dark:border-[var(--border-color)]',
  avatar: 'h-[72px] w-[72px] object-cover',
  profileName:
    'relative z-10 text-lg font-semibold text-slate-900 drop-shadow-[0_1px_1px_rgba(255,255,255,0.35)] dark:text-slate-50 dark:drop-shadow-[0_1px_1px_rgba(0,0,0,0.35)]',
  profileSignature:
    'relative z-10 mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300',
  nav: 'flex flex-col gap-2 px-4 py-4',
  navLink: (isActive: boolean) =>
    cn(
      'flex items-center gap-3 rounded-lg px-3 py-3 text-sm transition-colors',
      isActive
        ? 'bg-slate-100 text-slate-950 dark:bg-[color-mix(in_srgb,var(--surface-card)_78%,var(--text-primary)_10%)] dark:text-[var(--text-primary)]'
        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-950 dark:text-[var(--text-secondary)] dark:hover:bg-[color-mix(in_srgb,var(--surface-card)_78%,var(--text-primary)_10%)] dark:hover:text-[var(--text-primary)]'
    ),
  navIcon: 'text-blue-500',
  modePanel:
    'mx-4 mt-auto mb-5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 dark:border-[var(--border-color)] dark:bg-[color-mix(in_srgb,var(--surface-card)_84%,var(--page-background)_16%)]',
  modeTitle: 'text-sm font-medium text-slate-900 dark:text-slate-100',
  modeButton:
    'rounded-md border border-transparent px-2 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 dark:text-[var(--text-secondary)] dark:hover:bg-slate-800',
  modeButtonActive:
    'border-[color-mix(in_srgb,var(--brand-400)_35%,transparent)] bg-[color-mix(in_srgb,var(--brand-400)_14%,transparent)] text-[var(--brand-600)] dark:text-[var(--brand-400)]',
}
