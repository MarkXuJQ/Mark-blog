import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LinkGuard } from './LinkGuard'
import {
  getTwikooApi,
  getTwikooConfig,
  getTwikooEnvId,
  installEmotionPackInterceptor,
  installTwikooStyleGuard,
  loadTwikooScript,
  TWIKOO_COMMENTS_CHANGED_EVENT,
  TWIKOO_LOCALE_BASE_URL,
  type TwikooCommentPayload,
} from '@/lib/comments/twikooLoader'
import { decorateCommentAvatars } from '@/lib/comments/commentAvatar'
import { cn } from '@/lib/classNames'

// Declare Twikoo on window
declare global {
  interface Window {
    __PRERENDER__?: boolean
  }
}

// Re-entrancy guard: our own DOM edits below are observed by the MutationObserver
// and would otherwise re-trigger applyCustomizations in an endless loop, freezing
// the page. Set/check this flag around every pass.
let applyingCustomizations = false

// One document-level listener for every composer on the page. Twikoo re-creates
// the submit node on some re-renders, so binding a new listener per node used to
// leak handlers that all referenced detached elements.
const openComposers = new Set<HTMLElement>()
let composerOutsideHandlerBound = false

function ensureComposerOutsideHandler() {
  if (composerOutsideHandlerBound || typeof document === 'undefined') return
  composerOutsideHandlerBound = true
  document.addEventListener(
    'click',
    (event) => {
      for (const submit of openComposers) {
        if (!submit.isConnected) {
          openComposers.delete(submit)
          continue
        }
        if (!submit.contains(event.target as Node)) {
          submit.classList.remove('is-open')
        }
      }
    },
    { capture: true }
  )
}

/**
 * Twikoo opens the emotion panel downwards from the action row. For a composer
 * near the bottom of the page (top-level or a reply box) that puts the lower
 * half of the panel in the footer band / below the viewport. Flip it above the
 * row whenever there is more room above than below. `applyCustomizations` runs
 * from a 250 ms poll as well as the MutationObserver, so this also follows
 * scrolling and resizing while the panel is open.
 *
 * Horizontal placement/sizing is pure CSS (see .OwO-body below): one rule for
 * every device, anchored at the OUTERMOST comment area's left edge and sized
 * to that area with a container query (100cqw). A cramped reply editor still
 * gets the full-width picker. No viewport measurement and no mobile-only
 * branch are needed.
 *
 * Attributes only: the panel and its Vue-owned children are never moved.
 */
function syncEmotionPanelPlacement(wrap: HTMLElement) {
  // There can be several pickers (top-level composer + one per open reply
  // editor), so tag each trigger individually instead of the wrapper.
  wrap.querySelectorAll<HTMLElement>('.OwO').forEach((owo) => {
    const panel = owo.querySelector<HTMLElement>('.OwO-body')
    if (!panel) return
    if (!owo.classList.contains('OwO-open')) {
      if (owo.dataset.owoPlacement) delete owo.dataset.owoPlacement
      return
    }
    // The panel is absolutely positioned against ".tk-row.actions", not the
    // OwO trigger, so that row is the anchor we measure against.
    const anchor = panel.offsetParent as HTMLElement | null
    if (!anchor) return
    const { top, bottom } = anchor.getBoundingClientRect()
    const height = panel.offsetHeight || 240
    const gap = 12
    const spaceBelow = window.innerHeight - bottom
    const fitsBelow = spaceBelow >= height + gap
    const fitsAbove = top >= height + gap
    const isFlipped = owo.dataset.owoPlacement === 'top'
    // 48px of hysteresis keeps the panel from flickering while scrolling near
    // the flip threshold.
    const placement =
      (!fitsBelow && fitsAbove) || (isFlipped && spaceBelow < height + gap + 48)
        ? 'top'
        : 'bottom'
    if (owo.dataset.owoPlacement !== placement) {
      owo.dataset.owoPlacement = placement
    }
  })
}

/**
 * Twikoo's UI is a Vue app. Replacing children or inner text of any node Vue
 * renders detaches its anchor/comment nodes; the next patch then throws
 * "Cannot read properties of null (reading 'insertBefore')" and the app stops
 * reacting — sorting, search and the admin panel all appear dead afterwards.
 * Only ever mutate a text node's value (Vue can safely overwrite it later).
 */
function setVueText(container: Element | null, text: string) {
  if (!container) return
  const textNodes = Array.from(container.childNodes).filter(
    (node): node is Text => node.nodeType === Node.TEXT_NODE
  )
  if (textNodes.length > 0) {
    // Vue keeps a dynamic-text node plus empty anchor text nodes in some
    // slots. Write into the last non-empty one (the one Vue patches) and blank
    // the others, so an earlier pass can never leave a duplicated label.
    const target =
      textNodes
        .slice()
        .reverse()
        .find((node) => node.nodeValue?.trim()) ?? textNodes[0]
    for (const node of textNodes) {
      const value = node === target ? text : ''
      if (node.nodeValue !== value) node.nodeValue = value
    }
    return
  }
  // Twikoo 2 renders the empty state as <!--v-if--><span>没有评论</span>.
  const inner = container.querySelector(':scope > span')
  if (inner) setVueText(inner, text)
}

// Custom OwO pack shipped with the site: the stock 颜文字/Emoji/Bilibili groups
// plus alu / Heybox / weisumeng / 罗小黑, merged into public/emotions/owo.json.
// Resolved against the current origin so it works in dev, preview and prod.
const EMOTION_CDN =
  import.meta.env.VITE_TWIKOO_EMOTION_CDN ||
  (typeof window === 'undefined'
    ? '/emotions/owo.json'
    : new URL('/emotions/owo.json', window.location.origin).toString())

export function Comments({
  containerId = 'twikoo-container',
  path,
  eager = false,
  layout = 'auto',
  variant = 'default',
  composerState = 'open',
  className,
  showTitle = true,
  onCommentLoaded,
  onSubmit,
  annotationQuotes,
}: {
  containerId?: string
  path?: string
  eager?: boolean
  layout?: 'auto' | 'stacked'
  variant?: 'default' | 'compact'
  composerState?: 'open' | 'collapsed'
  className?: string
  showTitle?: boolean
  onCommentLoaded?: () => void
  onSubmit?: (comment: TwikooCommentPayload) => void | Promise<void>
  /** Comment id → highlighted text, rendered as a one-line quote preview. */
  annotationQuotes?: Record<string, string>
} = {}) {
  const { t, i18n } = useTranslation()
  // Twikoo reads `lang` from its init options; keep it in sync with the site.
  const currentLang = i18n.resolvedLanguage || i18n.language || 'zh'
  const commentRef = useRef<HTMLElement>(null)
  const mountHostRef = useRef<HTMLDivElement>(null)
  const onCommentLoadedRef = useRef(onCommentLoaded)
  // `onSubmit` may close over the currently selected annotation. Keep the
  // function Twikoo receives stable so changing the selection never remounts
  // the whole Vue comment widget.
  const onSubmitRef = useRef(onSubmit)
  const annotationQuotesRef = useRef(annotationQuotes)
  const [isAdmin, setIsAdmin] = useState(false)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [commentCount, setCommentCount] = useState(0)
  const commentCountRef = useRef(0)
  const commentSignatureRef = useRef<string | null>(null)
  // One random line per page load, reused across Twikoo re-renders.
  const placeholderPickRef = useRef<number | null>(null)
  const emptyPickRef = useRef<number | null>(null)

  const TWIKOO_ENV_ID = getTwikooEnvId()

  const hasRenderedTwikooContent = (target: HTMLElement | null) => {
    if (!target) return false
    if (
      target.querySelector(
        '.tk-comments, .tk-comments-container, .tk-submit, .tk-login'
      )
    ) {
      return true
    }
    return false
  }

  // Does the heavy DOM work; split out so the re-entrancy guard around it is
  // a single, auditable try/finally.
  const applyCustomizationsInner = useCallback(
    (wrap: HTMLElement) => {
      // --- keep the emotion picker clear of the footer / viewport bottom ---
      syncEmotionPanelPlacement(wrap)

      // --- click-to-expand composer (JS-managed so emotion picker doesn't collapse it) ---
      // Only the top-level composer collapses; reply editors stay fully usable.
      const submit = wrap.querySelector<HTMLElement>(
        '.tk-comments > .tk-submit'
      )
      if (submit) {
        const open = () => submit.classList.add('is-open')
        ensureComposerOutsideHandler()
        openComposers.add(submit)
        if (!submit.dataset.openBound) {
          submit.dataset.openBound = 'true'
          submit.addEventListener('click', (e) => {
            e.stopPropagation()
            open()
          })
        }
        // Keep open while an emotion panel is up.
        const isOwOOpen = () =>
          !!wrap.querySelector('.OwO-body')?.classList.contains('OwO-open')
        if (isOwOOpen()) open()
      }

      // --- toolbar chrome is styled, never removed ---
      // These nodes belong to Twikoo's Vue app. Removing them from the DOM
      // breaks Vue's virtual-DOM bookkeeping: on the next re-render (sort,
      // refresh, search) Vue patches against a detached tree and throws
      // "Cannot read properties of null (reading 'insertBefore')", which
      // aborts the whole update — the comment list then keeps the old order
      // (sorting appears dead) or is left empty. The refresh button and the
      // preview button are both back; only the counter and the markdown hint
      // are hidden, and only via CSS.
      // See the `.tk-comments-actions` rules in the component's <style> block.

      // --- label the otherwise unlabelled toolbar icons ---
      // Twikoo renders them as bare <span class="tk-icon __comments"> with an
      // inline SVG, so match on the icon path rather than sibling order (the
      // admin cog only exists once the crypt is entered). Setting attributes
      // is safe: Vue patches class/style here, not `title` or `aria-label`.
      const iconLabels: Array<[string, string, string]> = [
        ['M416 208c0 45.9', t('comments.searchLabel', '搜索评论'), 'search'],
        [
          'M65.9 228.5C79.2 135.5',
          t('comments.refreshLabel', '刷新评论'),
          'refresh',
        ],
        ['M195.1 9.5c3-14.8', t('comments.adminLabel', '评论管理'), 'admin'],
      ]
      wrap
        .querySelectorAll<HTMLElement>(
          '.tk-comments-actions > .tk-icon.__comments'
        )
        .forEach((icon) => {
          const path = icon.querySelector('svg path')?.getAttribute('d') ?? ''
          const match = iconLabels.find(([prefix]) => path.startsWith(prefix))
          if (!match) return
          const [, label, action] = match
          if (icon.title !== label) icon.title = label
          if (icon.getAttribute('aria-label') !== label) {
            icon.setAttribute('aria-label', label)
          }
          // Safe Vue-DOM mutation (attribute only) and lets other UI trigger
          // the same refresh without knowing Twikoo's icon paths.
          if (icon.dataset.twikooAction !== action) {
            icon.dataset.twikooAction = action
          }
        })

      // --- label the emotion button like the toolbar icons ---
      // Twikoo's OwO trigger is a bare <div class="OwO-logo"> holding an inline
      // SVG. Attributes only: this element and its children belong to Vue.
      const emotionLabel = t('comments.emotionLabel', '插入表情')
      wrap.querySelectorAll<HTMLElement>('.OwO .OwO-logo').forEach((logo) => {
        if (logo.title !== emotionLabel) logo.title = emotionLabel
        if (logo.getAttribute('aria-label') !== emotionLabel) {
          logo.setAttribute('aria-label', emotionLabel)
        }
      })

      // --- tag the dislike button so CSS can hide it ---
      // Twikoo 2 renders these as <button> siblings; the order is
      // [delete (admin only)], like, dislike, reply, so dislike is always the
      // second-to-last control.
      wrap.querySelectorAll<HTMLElement>('.tk-action').forEach((action) => {
        const buttons = action.querySelectorAll<HTMLButtonElement>(
          ':scope > button.tk-action-link'
        )
        if (buttons.length < 3) return
        buttons[buttons.length - 2].dataset.tkDislike = 'true'
      })

      // --- one fun placeholder, picked once per page load ---
      const textarea =
        wrap.querySelector<HTMLTextAreaElement>('.tk-input textarea')
      if (textarea) {
        const lines = [
          t('comments.placeholder1', '来都来了，说点什么吧 ✨'),
          t('comments.placeholder2', '这里需要一条查重率0%的评论'),
          t('comments.placeholder3', '宫廷玉液酒，评论走一走'),
          t('comments.placeholder4', '你猜我的评论区在等谁？'),
          t('comments.placeholder5', '其实，才不是不想评论呢'),
        ]
        let pick = placeholderPickRef.current
        if (pick === null) {
          pick = Math.floor(Math.random() * lines.length)
          placeholderPickRef.current = pick
        }
        const picked = lines[pick]
        textarea.dataset.hintText = picked
        // Twikoo rebinds the server-side COMMENT_PLACEHOLDER on re-render, so
        // restore our pick whenever it gets clobbered. Never overwrite typing.
        if (!textarea.value && textarea.placeholder !== picked) {
          textarea.placeholder = picked
        }
      }

      // --- meta fields: restore our fill hints, leave the labels alone ---
      // Twikoo 2 already ships exactly the labels we want (昵称/邮箱/网址 and
      // Nickname/Email/Website). Rewriting `.tk-input-group__prepend` used to
      // produce "昵称昵称": Vue renders that slot as several text nodes, so
      // writing a short label into one of them duplicates the original.
      // Identify fields by the input's stable `name` attribute instead.
      wrap
        .querySelectorAll<HTMLElement>('.tk-meta-input .tk-input--group')
        .forEach((input) => {
          const inner =
            input.querySelector<HTMLInputElement>('.tk-input__inner')
          if (!inner) return
          const isMail = inner.name === 'mail'
          const isLink = inner.name === 'link'
          // Restore the email fill-hint (QQ auto-avatar) that we must keep.
          const wantPlaceholder = isMail
            ? t('comments.emailHint', '必填,QQ邮箱可自动获取头像')
            : isLink
              ? t('comments.optional', '选填')
              : t('comments.required', '必填')
          if (
            inner.placeholder &&
            inner.placeholder !== wantPlaceholder &&
            (isMail || !/QQ|邮箱/i.test(inner.placeholder))
          ) {
            inner.placeholder = wantPlaceholder
          }
        })

      // --- make the management panel entry appear while the crypt is typed ---
      // Twikoo 2 checks HIDE_ADMIN_CRYPT in TkMetaInput's `onChange` handler
      // (native `change` = blur/Enter), not on `input`. After the upgrade that
      // reads as "entering the admin nickname does nothing". Mirror `input`
      // onto a debounced `change` so the cog shows as soon as the crypt matches.
      // QQ numbers are skipped: Twikoo's change handler fires GET_QQ_NICK for
      // those, and we don't want a network call on every keystroke.
      if (!wrap.dataset.adminCryptBound) {
        wrap.dataset.adminCryptBound = 'true'
        let cryptTimer: number | undefined
        wrap.addEventListener('input', (event) => {
          const input = event.target
          if (!(input instanceof HTMLInputElement) || input.name !== 'nick') {
            return
          }
          window.clearTimeout(cryptTimer)
          if (/^[1-9][0-9]{4,10}(@qq\.com)?$/i.test(input.value)) return
          cryptTimer = window.setTimeout(() => {
            if (input.isConnected) {
              input.dispatchEvent(new Event('change', { bubbles: true }))
            }
          }, 250)
        })
      }

      // --- read live comment count from Twikoo title ---
      const countEl = wrap.querySelector<HTMLElement>(
        '.tk-comments-count > span:first-child'
      )
      if (countEl) {
        const n = parseInt(countEl.textContent ?? '', 10)
        if (!Number.isNaN(n) && n !== commentCountRef.current) {
          commentCountRef.current = n
          setCommentCount(n)
        }
      }
      // Hide Twikoo's own "X 条评论" counter text (数字 + suffix) while keeping
      // the sort buttons and refresh button next to it on the right.
      // Twikoo 2 renders both parts inside `.tk-comments-count`, and moved the
      // controls into the sibling `.tk-comments-actions`.
      // The counter is hidden with CSS (see the <style> block below) rather than
      // by mutating inline styles, so we never touch nodes Vue owns.

      // Diminish comment actions to just 反馈+回复; the dislike button is
      // hidden below via CSS (it is the 2nd link: 点赞, 点踩, 回复). Deleting
      // nodes here is unreliable across Twikoo rerenders, so CSS hides it.
      // (no JS node removal for action buttons)

      // --- one creative empty-state message, picked once per page load ---
      const emptyEl = wrap.querySelector<HTMLElement>('.tk-comments-no')
      if (emptyEl) {
        const lines = [
          t('comments.empty1', '还没人评论，沙发是你的 ~'),
          t('comments.empty2', '来做第一位留言的人吧 🎈'),
          t('comments.empty3', '此刻的评论区一片宁静...'),
          t('comments.empty4', '期待你的第一条留言 🌱'),
        ]
        let pick = emptyPickRef.current
        if (pick === null) {
          pick = Math.floor(Math.random() * lines.length)
          emptyPickRef.current = pick
        }
        const picked = lines[pick]
        emptyEl.dataset.rotatorText = picked
        // Never replace the container's children: Vue keeps anchor comment
        // nodes in there and needs them on the next patch.
        if (emptyEl.textContent?.trim() !== picked) {
          setVueText(emptyEl, picked)
        }
      }
    },
    [t]
  )

  // Runtime DOM customization for the Twikoo composer, applied idempotently
  // whenever Twikoo (re)renders. Only active for the unified 'default' layout.
  const applyCustomizations = useCallback(
    (target: HTMLElement | null) => {
      if (!target) return
      const wrap = target.closest<HTMLElement>('.twikoo-wrap')
      if (!wrap) return

      // Avatars are swapped for every variant: the compact layout hides them,
      // but the same nodes can be reused when Twikoo re-renders.
      void decorateCommentAvatars(wrap).catch((error) => {
        console.error('Comment avatar decoration failed:', error)
      })

      // Inline comments carry an anchor marker in their body. Show the
      // highlighted text above the comment in the bottom list too. Attribute
      // writes only: these nodes belong to Twikoo's Vue app.
      const quotes = annotationQuotesRef.current
      if (quotes) {
        wrap.querySelectorAll<HTMLElement>('.tk-comment').forEach((node) => {
          const quote = quotes[node.id]
          // `attr()` on `.tk-content::before` reads that element's own
          // attributes, so mirror the quote onto the inner content block too.
          const targets = [
            node,
            node.querySelector<HTMLElement>('.tk-content'),
          ].filter((target): target is HTMLElement => !!target)
          for (const target of targets) {
            if (quote) {
              if (target.dataset.annotationQuote !== quote) {
                target.dataset.annotationQuote = quote
              }
            } else if (target.dataset.annotationQuote !== undefined) {
              delete target.dataset.annotationQuote
            }
          }
        })
      }

      if (variant !== 'default') return
      // Guard against observer-triggered re-entry from our own DOM writes.
      if (applyingCustomizations) return
      applyingCustomizations = true
      try {
        applyCustomizationsInner(wrap)
      } finally {
        applyingCustomizations = false
      }
    },
    [variant, applyCustomizationsInner]
  )

  useEffect(() => {
    onCommentLoadedRef.current = onCommentLoaded
  }, [onCommentLoaded])

  useEffect(() => {
    onSubmitRef.current = onSubmit
  }, [onSubmit])

  useEffect(() => {
    annotationQuotesRef.current = annotationQuotes
    // Re-apply the quote attributes when annotation data arrives or changes.
    const host = mountHostRef.current
    if (host) applyCustomizationsRef.current(host)
  }, [annotationQuotes])

  useEffect(() => {
    if (window.__PRERENDER__) return
    void getTwikooConfig().then((config) => {
      setIsAdmin(config.IS_ADMIN === true || config.IS_ADMIN === 'true')
    })
  }, [])

  const annotationCount = annotationQuotes
    ? Object.keys(annotationQuotes).length
    : 0

  // Keep the DOM customizer fresh without making the Twikoo init effect depend
  // on `t` (whose identity changes whenever i18next re-binds). Re-running that
  // effect tears down the mounted Vue app and is what made the comment area
  // blink away on the first visit and come back only after a page refresh.
  const applyCustomizationsRef = useRef(applyCustomizations)
  useEffect(() => {
    applyCustomizationsRef.current = applyCustomizations
  }, [applyCustomizations])

  useEffect(() => {
    if (!TWIKOO_ENV_ID || window.__PRERENDER__) return

    let cancelled = false
    let fallbackTimer: number | null = null
    let initTimer: number | null = null
    let pollTimer: number | null = null
    let observer: MutationObserver | null = null
    let rafId: number | null = null
    const host = mountHostRef.current

    if (!host) return

    const markReady = () => {
      if (cancelled) return
      setStatus('ready')
    }

    /**
     * Whether Twikoo has actually rendered the comment list (or an explicit
     * empty state) — as opposed to just having mounted its shell.
     *
     * The composer renders immediately, so "Twikoo is on the page" is not the
     * same as "the comments are here". Marking the section ready on the shell
     * hides the loading hint while the list is still empty, which looks like
     * the comments vanished.
     */
    const hasCommentList = () => {
      if (!host) return false
      return (
        host.querySelector('.tk-comment') !== null ||
        host.querySelector('.tk-comments-no') !== null ||
        host.querySelector('.tk-error') !== null
      )
    }

    // The fallback re-init is only meant to rescue a failed FIRST mount. Once
    // the list has rendered at least once, an empty list is just a
    // sort/refresh/search re-fetch in flight. Re-initialising in that window
    // rebuilds Twikoo from scratch and silently resets 最新/最早/热门 to 最新
    // (especially easy to hit after using the emotion picker, whose extra
    // interactions push the sort click right onto the 7s fallback deadline).
    let hasRenderedList = false
    const noteListPresent = () => {
      if (!hasCommentList()) return false
      hasRenderedList = true
      markReady()
      return true
    }

    // The side annotation panel only needs to know when the visible comment
    // set changes (deletions, refreshes, sorts), not when Twikoo repaints
    // attributes or avatars. Stable node ids make those signals precise.
    const noteCommentSignature = () => {
      const ids = Array.from(host.querySelectorAll<HTMLElement>('.tk-comment'))
        .map((node) => node.id)
        .join(',')
      if (commentSignatureRef.current === null) {
        commentSignatureRef.current = ids
        return false
      }
      if (commentSignatureRef.current === ids) return false
      commentSignatureRef.current = ids
      return true
    }
    const announceCommentChange = () => {
      if (noteCommentSignature()) {
        window.dispatchEvent(new Event(TWIKOO_COMMENTS_CHANGED_EVENT))
      }
    }

    // Arm the emotion-pack interceptor immediately: it is synchronous now and
    // fetches the pack in the background, so mounting Twikoo does not wait on
    // that (large) JSON. The comment list itself never depends on it.
    installEmotionPackInterceptor(EMOTION_CDN)
    // Twikoo injects a *global* Prism theme <link> when code highlighting is
    // enabled. Drop it so it cannot restyle the article's code blocks.
    installTwikooStyleGuard()

    let initAttempts = 0

    // Tear down only the bookkeeping around one mount attempt. Importantly we
    // do NOT clear `host` here: clearing it in the effect cleanup is what made
    // the whole comment section blink away whenever the effect re-ran.
    const teardownRuntime = () => {
      observer?.disconnect()
      observer = null
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId)
        rafId = null
      }
      if (pollTimer !== null) {
        window.clearInterval(pollTimer)
        pollTimer = null
      }
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer)
        fallbackTimer = null
      }
    }

    const initTwikoo = async () => {
      try {
        teardownRuntime()
        setStatus('loading')
        await loadTwikooScript()
        const twikooApi = getTwikooApi()
        if (cancelled || !twikooApi) return

        host.replaceChildren()
        commentSignatureRef.current = null

        const target = document.createElement('div')
        target.id = containerId
        target.className = 'min-h-[120px]'
        host.appendChild(target)

        if (hasRenderedTwikooContent(host)) {
          // The list may already be there (e.g. a remount onto a cached
          // render); otherwise the observer below keeps checking.
          noteListPresent()
          applyCustomizationsRef.current(host)
          return
        }

        if (host) {
          // Debounce with rAF: Twikoo inserts DOM node-by-node, and running a
          // full customization pass on every insertion multiplies work.
          const schedule = () => {
            if (rafId !== null) return
            rafId = window.requestAnimationFrame(() => {
              rafId = null
              if (cancelled || !hasRenderedTwikooContent(host)) return
              // Only drop the loading state once the list itself is there, so
              // the section never looks empty while the request is in flight.
              noteListPresent()
              applyCustomizationsRef.current(host)
              announceCommentChange()
            })
          }

          observer = new MutationObserver(schedule)
          observer.observe(host, {
            childList: true,
            subtree: true,
            // characterData: false — text-value churn (placeholders, counts,
            // empty-state copy) shouldn't re-trigger applyCustomizations.
          })

          pollTimer = window.setInterval(() => {
            if (hasRenderedTwikooContent(host)) {
              noteListPresent()
              applyCustomizationsRef.current(host)
              announceCommentChange()
            }
          }, 250)
        }

        // `init` is async in Twikoo 2. An unhandled rejection there used to
        // leave the section stuck on "loading" with no visible explanation.
        const initResult = twikooApi.init({
          envId: TWIKOO_ENV_ID,
          el: `#${containerId}`,
          path,
          // Force Twikoo's own UI strings to follow the site language.
          // Without this Twikoo falls back to navigator.language, which shows
          // English placeholders ("Required", "Optional") in a Chinese page.
          lang: currentLang.startsWith('en') ? 'en-us' : 'zh-cn',
          // Twikoo 2 loads UI strings lazily from `<script dir>/locales/<lang>.js`.
          // Pin it explicitly: the script is injected from JS, so `currentScript`
          // inference is not always reliable once the loader has moved on.
          localeBaseUrl: TWIKOO_LOCALE_BASE_URL,
          onCommentLoaded: () => {
            // Twikoo calls this once the list has been fetched and rendered.
            noteListPresent()
            applyCustomizationsRef.current(host)
            announceCommentChange()
            onCommentLoadedRef.current?.()
          },
          // Twikoo awaits this hook and sends the mutated payload. The wrapper
          // stays identical across re-inits; the ref follows the live draft.
          onSubmit: (comment) => onSubmitRef.current?.(comment),
        })
        if (initResult && typeof initResult.catch === 'function') {
          void initResult.catch((error: unknown) => {
            console.error('Twikoo init rejected:', error)
            if (!cancelled) setStatus('error')
          })
        }

        // Safety net. A cold serverless backend can answer GET_CONFIG so late
        // that Twikoo mounts its shell but never renders the list; a manual
        // page refresh fixes it because init runs again. Do that automatically
        // once instead of leaving an empty section on the very first visit.
        fallbackTimer = window.setTimeout(
          () => {
            if (cancelled) return
            if (noteListPresent()) {
              applyCustomizationsRef.current(host)
              return
            }
            // A list has already been rendered once: this is a transient reload,
            // so leave the widget alone and let Twikoo finish the request.
            if (hasRenderedList) {
              markReady()
              applyCustomizationsRef.current(host)
              return
            }
            if (initAttempts < 1 && !host.querySelector('.tk-error')) {
              initAttempts += 1
              void initTwikoo()
              return
            }
            setStatus('error')
          },
          eager ? 7000 : 10000
        )
      } catch (error) {
        console.error('Twikoo init error:', error)
        if (!cancelled) {
          setStatus('error')
        }
      }
    }

    // Start as soon as the browser is idle instead of a fixed delay: the
    // component only mounts when the reader is already near the comments.
    initTimer = window.setTimeout(() => {
      void initTwikoo()
    }, 0)

    return () => {
      cancelled = true
      teardownRuntime()
      if (initTimer !== null) {
        window.clearTimeout(initTimer)
      }
      // Deliberately keep `host`'s children. React may re-run this effect (or
      // unmount/remount under StrictMode); wiping the mounted Vue tree here is
      // what made the comment area disappear until a full page refresh.
    }
  }, [TWIKOO_ENV_ID, containerId, eager, path, variant, currentLang])

  const statusMessage = !TWIKOO_ENV_ID
    ? null
    : status === 'error'
      ? t('comments.unavailable', '评论区加载失败，请稍后重试。')
      : t('comments.loading', '正在加载评论...')
  const shouldShowStatus = Boolean(TWIKOO_ENV_ID) && status !== 'ready'

  return (
    <section
      ref={commentRef}
      id={containerId === 'twikoo-container' ? 'twikoo' : undefined}
      className={cn('mt-12 mb-8', className)}
      data-comment-variant={variant}
    >
      {showTitle ? (
        <div className="mb-6 flex items-center gap-2">
          <h3 className="text-xl font-bold text-slate-800 dark:text-slate-100">
            {t('comments.title', '评论区')}
          </h3>
          {commentCount > 0 ? (
            <span
              className="text-sm font-medium text-slate-500 opacity-80 dark:text-slate-400"
              aria-label={`${commentCount}`}
            >
              {commentCount}
            </span>
          ) : null}
          {showTitle && isAdmin && annotationCount > 0 ? (
            <span className="text-sm font-medium text-[#ff5941] opacity-90">
              {annotationCount}{' '}
              {t(
                annotationCount === 1
                  ? 'annotation.lineComment'
                  : 'annotation.lineComments',
                '条划线评论'
              )}
            </span>
          ) : null}
          <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800"></div>
        </div>
      ) : null}

      <LinkGuard containerRef={commentRef} />

      <div
        className="twikoo-wrap"
        data-layout={layout}
        data-variant={variant}
        data-composer={composerState}
        data-status={TWIKOO_ENV_ID ? status : 'unconfigured'}
      >
        <p
          aria-live="polite"
          aria-hidden={!shouldShowStatus}
          className={
            shouldShowStatus && status === 'error'
              ? 'mx-4 mb-3 text-sm text-slate-500 transition-opacity dark:text-slate-400'
              : 'pointer-events-none mx-4 mb-0 h-0 overflow-hidden text-sm opacity-0'
          }
        >
          {statusMessage}
        </p>
        <div ref={mountHostRef} />
        {shouldShowStatus && status === 'loading' ? (
          <div className="twikoo-loading" aria-hidden="true">
            <span className="twikoo-loading-spinner" />
          </div>
        ) : null}
        {!TWIKOO_ENV_ID ? (
          <div className="mx-4 flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 py-12 text-slate-500 dark:border-[#2b2f36] dark:bg-[#17191c]">
            <p className="mb-2 font-medium">评论区未配置</p>
            <p className="max-w-md px-4 text-center text-sm">
              请在{' '}
              <code className="rounded bg-slate-200 px-1 py-0.5 text-xs dark:bg-slate-700">
                .env
              </code>{' '}
              文件中配置{' '}
              <code className="rounded bg-slate-200 px-1 py-0.5 text-xs dark:bg-slate-700">
                VITE_TWIKOO_ENV_ID
              </code>
              ， 或者在{' '}
              <code className="rounded bg-slate-200 px-1 py-0.5 text-xs dark:bg-slate-700">
                src/components/Comments.tsx
              </code>{' '}
              中直接填入您的 Twikoo 环境 ID。
            </p>
          </div>
        ) : null}
      </div>

      <style>{`
        /* The outermost comment area is the width reference for every emotion
           picker: 100cqw = this wrapper's content-box width. Twikoo anchors
           ".OwO-body" to an inner ".tk-row.actions", which reply editors
           indent by 3.5rem plus the avatar column, so 100% of that row is
           much narrower on phones. A container query lets ONE CSS rule give
           every picker (top-level OR reply) the full comment-area width on
           every device. Layout-neutral here: it changes neither this box's
           size nor Twikoo's fixed-position lightbox. */
        .twikoo-wrap {
            container-type: inline-size;
        }
        .twikoo-wrap .tk-admin-container {
            z-index: 100;
        }
        .twikoo-loading {
            display: flex;
            justify-content: center;
            padding: 1.1rem 0 0.4rem;
        }
        .twikoo-loading-spinner {
            box-sizing: border-box;
            width: 1.15rem;
            height: 1.15rem;
            border: 2px solid rgba(148, 163, 184, 0.35);
            border-top-color: #ff5941;
            border-radius: 50%;
            animation: twikoo-loading-spin 0.75s linear infinite;
        }
        .dark .twikoo-loading-spinner {
            border-color: rgba(100, 116, 139, 0.45);
            border-top-color: #ff9b88;
        }
        /* Twikoo covers the list with a full-area mask on refresh. Keep only a
           small spinner at the bottom so the list underneath stays clean. */
        .twikoo-wrap .tk-comments-container > .tk-loading-mask {
            inset: auto 0 0.35rem 0 !important;
            height: 1.5rem !important;
            align-items: center !important;
            background: transparent !important;
            -webkit-backdrop-filter: none !important;
            backdrop-filter: none !important;
            pointer-events: none;
            z-index: 1;
        }
        .twikoo-wrap .tk-comments-container > .tk-loading-mask .tk-loading-spinner,
        .twikoo-wrap .tk-comments-container > .tk-loading-mask .circular {
            width: 1.15rem !important;
            height: 1.15rem !important;
        }
        .twikoo-wrap .tk-comments-container > .tk-loading-mask .path {
            stroke: #ff5941 !important;
            stroke-width: 3px !important;
        }
        .dark .twikoo-wrap .tk-comments-container > .tk-loading-mask .path {
            stroke: #ff9b88 !important;
        }
        /* Once Twikoo renders its own spinner, drop the pre-mount one. */
        .twikoo-wrap:has(.tk-comments-container > .tk-loading-mask) .twikoo-loading {
            display: none;
        }
        .twikoo-wrap .tk-input {
            background-color: transparent !important;
        }
        .twikoo-wrap .tk-meta-input {
            background-color: transparent !important;
        }

        /* ---- Unified composer: a single gray box by default; expands on click. ---- */
        /* Collapsed: center the avatar and the placeholder on the SAME baseline.
           Twikoo's default flex-start puts the 2.5rem avatar at the top of a
           taller input box, while the textarea placeholder hugs its own top
           padding — the two end up ~8px apart and look crooked. */
        .twikoo-wrap[data-variant="default"] .tk-comments > .tk-submit > .tk-row:first-child {
            display: flex !important;
            align-items: center !important;
            gap: 0.7rem !important;
        }
        /* Expanded editor: the avatar goes back to the top of the tall textarea. */
        .twikoo-wrap[data-variant="default"] .tk-comments > .tk-submit.is-open > .tk-row:first-child {
            align-items: flex-start !important;
        }
        /* Only the input column is the gray box, so the avatar stays outside it. */
        .twikoo-wrap[data-variant="default"] .tk-comments > .tk-submit .tk-col {
            flex: 1 1 auto !important;
            min-width: 0 !important;
            border: 1px solid rgba(148, 163, 184, 0.22) !important;
            border-radius: 0.9rem !important;
            background: rgba(148, 163, 184, 0.1) !important;
            padding: 0.45rem 0.7rem !important;
            transition:
                border-color 0.2s ease,
                background 0.2s ease;
        }
        .dark .twikoo-wrap[data-variant="default"] .tk-comments > .tk-submit .tk-col {
            border-color: rgba(71, 85, 105, 0.45) !important;
            background: rgba(71, 85, 105, 0.14) !important;
        }
        .twikoo-wrap[data-variant="default"] .tk-comments > .tk-submit .tk-avatar {
            margin-top: 0 !important;
        }
        /* Textarea transparent inside the gray box. */
        .twikoo-wrap[data-variant="default"] .tk-input {
            border: 0 !important;
        }
        .twikoo-wrap[data-variant="default"] .tk-input textarea {
            border: 0 !important;
            box-shadow: none !important;
            background: transparent !important;
            border-radius: 0 !important;
            min-height: 2.6rem !important;
            height: 2.6rem !important;
            /* A single line with line-height == height is vertically centered,
               so the placeholder shares the avatar's center line. */
            line-height: 2.6rem !important;
            padding-top: 0 !important;
            padding-bottom: 0 !important;
            resize: none !important;
            transition:
                min-height 0.25s ease,
                height 0.25s ease;
        }
        .twikoo-wrap[data-variant="default"] .tk-comments > .tk-submit.is-open .tk-input textarea {
            line-height: 1.6 !important;
            padding-top: 0.4rem !important;
            padding-bottom: 0.4rem !important;
        }
        .twikoo-wrap[data-variant="default"] .tk-input .tk-input__count {
            display: none !important;
        }
        .twikoo-wrap[data-variant="default"] .tk-input textarea::-webkit-resizer {
            display: none !important;
        }
        /* Closed by default: meta fields + action row hidden. The preview
           button lives in the action row and comes back once the composer
           expands (Twikoo 2 renders it as .tk-preview). */
        .twikoo-wrap[data-variant="default"] .tk-comments > .tk-submit .tk-meta-input,
        .twikoo-wrap[data-variant="default"] .tk-comments > .tk-submit .tk-row.actions,
        .twikoo-wrap[data-variant="default"] .tk-comments > .tk-submit .tk-submit-action-icon.__markdown,
        .twikoo-wrap[data-variant="default"] .tk-comments > .tk-submit input.tk-input-image {
            display: none !important;
        }
        .twikoo-wrap[data-variant="default"] .tk-comments > .tk-submit .tk-preview {
            border: 1px solid rgba(148, 163, 184, 0.28) !important;
            border-radius: 0.55rem !important;
            background: rgba(148, 163, 184, 0.08) !important;
            color: rgba(100, 116, 139, 0.95) !important;
            font-size: 0.8rem !important;
        }
        .dark .twikoo-wrap[data-variant="default"] .tk-comments > .tk-submit .tk-preview {
            border-color: rgba(71, 85, 105, 0.5) !important;
            background: rgba(71, 85, 105, 0.16) !important;
            color: rgba(148, 163, 184, 0.9) !important;
        }
        /* .is-open (toggled by JS) reveals meta fields + actions. */
        .twikoo-wrap[data-variant="default"] .tk-comments > .tk-submit.is-open {
            border-color: rgba(148, 163, 184, 0.45) !important;
        }
        .dark .twikoo-wrap[data-variant="default"] .tk-comments > .tk-submit.is-open {
            border-color: rgba(100, 116, 139, 0.6) !important;
        }
        .twikoo-wrap[data-variant="default"] .tk-comments > .tk-submit.is-open .tk-meta-input,
        .twikoo-wrap[data-variant="default"] .tk-comments > .tk-submit.is-open .tk-row.actions {
            display: flex !important;
        }
        .twikoo-wrap[data-variant="default"] .tk-comments > .tk-submit.is-open textarea {
            min-height: 8rem !important;
            height: 8rem !important;
        }
        /* Clean meta inputs: hairline underlines only, no stacked cards. */
        .twikoo-wrap[data-variant="default"] .tk-meta-input {
            flex-wrap: wrap !important;
            gap: 0.9rem !important;
            margin: 0 0 0.4rem !important;
        }
        .twikoo-wrap[data-variant="default"] .tk-meta-input .tk-input--group {
            flex: 1 1 0 !important;
            min-width: 7rem !important;
            margin-left: 0 !important;
        }
        .twikoo-wrap[data-variant="default"] .tk-meta-input .tk-input__inner {
            border: 0 !important;
            border-bottom: 1px solid rgba(148, 163, 184, 0.25) !important;
            border-radius: 0 !important;
            background: transparent !important;
            box-shadow: none !important;
            padding-left: 0.1rem !important;
        }
        .dark .twikoo-wrap[data-variant="default"] .tk-meta-input .tk-input__inner {
            border-bottom-color: rgba(71, 85, 105, 0.5) !important;
        }
        .twikoo-wrap[data-variant="default"] .tk-meta-input .tk-input-group__prepend {
            border: 0 !important;
            background: transparent !important;
            box-shadow: none !important;
            padding: 0 0.35rem !important;
            color: rgba(100, 116, 139, 0.85) !important;
            font-size: 0.8rem !important;
        }
        .dark .twikoo-wrap[data-variant="default"] .tk-meta-input .tk-input-group__prepend {
            color: rgba(148, 163, 184, 0.8) !important;
        }
        /* Actions row: right-aligned, NO top divider. Twikoo 2 indents this row
           by 3.5rem to clear the avatar column, which the merged composer here
           does not need. */
        .twikoo-wrap[data-variant="default"] .tk-comments > .tk-submit .tk-row.actions {
            margin-top: 0.4rem !important;
            margin-left: 0 !important;
            margin-bottom: 0 !important;
            justify-content: flex-end !important;
            align-items: center !important;
        }
        /* Comment search box (new in Twikoo 2): keep it, but quiet. */
        .twikoo-wrap[data-variant="default"] .tk-comments-search {
            margin-bottom: 0.9rem !important;
            gap: 0.4rem !important;
        }
        .twikoo-wrap[data-variant="default"] .tk-comments-search .tk-input__inner {
            height: 2.1rem !important;
            font-size: 0.8rem !important;
            border-radius: 0.55rem !important;
            border-color: rgba(148, 163, 184, 0.25) !important;
            background: rgba(148, 163, 184, 0.08) !important;
        }
        .dark .twikoo-wrap[data-variant="default"] .tk-comments-search .tk-input__inner {
            border-color: rgba(71, 85, 105, 0.45) !important;
            background: rgba(71, 85, 105, 0.18) !important;
        }
        .twikoo-wrap[data-variant="default"] .tk-comments-search .tk-button {
            height: 2.1rem !important;
            padding: 0 0.85rem !important;
            border-radius: 0.55rem !important;
            font-size: 0.8rem !important;
        }
        /* Comment list: separated by whitespace only (no divider bar). */
        .twikoo-wrap[data-variant="default"] .tk-comments-container {
            margin-top: 1.2rem !important;
        }
        /* Inline comments show their highlighted sentence below the normal
           nickname/time row and above the comment body. Attribute-only writes. */
        .twikoo-wrap[data-variant="default"] .tk-comment[data-annotation-quote] .tk-content::before {
            content: '❝ ' attr(data-annotation-quote);
            display: block;
            box-sizing: border-box;
            width: 100%;
            margin: 0 0 0.6rem;
            padding: 0.35rem 0.6rem;
            border-left: 3px solid #ff5941;
            border-radius: 0 0.4rem 0.4rem 0;
            background: rgba(255, 89, 65, 0.07);
            color: #64748b;
            font-size: 0.78rem;
            line-height: 1.5;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .dark .twikoo-wrap[data-variant="default"] .tk-comment[data-annotation-quote] .tk-content::before {
            background: rgba(255, 89, 65, 0.12);
            color: #9aa4b2;
        }
        /* The backlink sits on its own line, quiet and link-styled. */
        .twikoo-wrap .tk-comment a[data-annotation-link] {
            display: inline-block;
            margin-top: 0.2rem;
            color: #ff5941;
            font-size: 0.72rem;
            opacity: 0.55;
            text-decoration: underline;
            text-underline-offset: 2px;
        }
        .twikoo-wrap .tk-comment a[data-annotation-link]:hover {
            opacity: 0.95;
        }
        /* ---- Hide the "X 条评论" counter with CSS, never by removing it. ----
           The comment UI is a Vue app. Detaching nodes it owns (the refresh
           button, the preview/markdown hints, the counter's children) leaves
           Vue's virtual DOM pointing at a detached tree. On the next re-render
           (sorting, refresh, search) Vue patches against that tree and throws
           "Cannot read properties of null (reading 'insertBefore')", which
           aborts the whole update: the list keeps the old order (so
           最新/最早/热门 appear to do nothing) and the list can end up empty.
           Only the counter and the markdown hint are hidden, and only via CSS;
           the refresh and preview controls stay visible and functional. */
        .twikoo-wrap .tk-comments-count {
            display: none !important;
        }
        /* Toolbar layout: filter on the left, search + refresh (+ the admin cog
           when unlocked) grouped together on the far right.
           Twikoo renders .tk-comments-title as "justify-content: space-between"
           with [counter, actions]. The counter is hidden above, so the actions
           container would otherwise shrink to its content and sit on the left.
           Growing it to the full row width and giving the sort group an auto
           right margin pushes every icon after it to the right edge without
           spreading the icons apart (so search and refresh stay adjacent). */
        .twikoo-wrap[data-variant="default"] .tk-comments-actions {
            flex: 1 1 auto !important;
            min-width: 0 !important;
            gap: 0.4rem !important;
            /* Twikoo omits the sort group entirely on posts with no comments.
               With no auto margin to consume the free space, right-aligning the
               row itself keeps search/refresh at the far right in that case. */
            justify-content: flex-end !important;
        }
        .twikoo-wrap[data-variant="default"] .tk-comments-sort {
            margin-right: auto !important;
        }
        /* Refresh is back. Style all three bare icons as small, quiet pills so
           they match the 最新/最早/热门 filter group instead of Twikoo's
           default 12px bright-blue glyphs. */
        .twikoo-wrap[data-variant="default"] .tk-comments-actions > .tk-icon.__comments {
            display: inline-flex !important;
            align-items: center !important;
            justify-content: center !important;
            width: 1.85rem !important;
            height: 1.85rem !important;
            padding: 0 !important;
            border: 1px solid rgba(148, 163, 184, 0.25) !important;
            border-radius: 0.55rem !important;
            background: rgba(148, 163, 184, 0.08) !important;
            color: rgba(100, 116, 139, 0.85) !important;
            line-height: 1 !important;
            box-shadow: none !important;
            transition:
                color 0.2s ease,
                background 0.2s ease,
                border-color 0.2s ease !important;
        }
        .twikoo-wrap[data-variant="default"] .tk-comments-actions > .tk-icon.__comments > .tk-icon,
        .twikoo-wrap[data-variant="default"] .tk-comments-actions > .tk-icon.__comments > .tk-icon > svg {
            display: block !important;
            width: 0.9rem !important;
            height: 0.9rem !important;
        }
        .twikoo-wrap[data-variant="default"] .tk-comments-actions > .tk-icon.__comments:hover {
            color: var(--text-primary, #334155) !important;
            background: rgba(148, 163, 184, 0.16) !important;
        }
        /* Twikoo marks the search icon __active while the search box is open. */
        .twikoo-wrap[data-variant="default"] .tk-comments-actions > .tk-icon.__comments.__active {
            color: #ff5941 !important;
            border-color: rgba(255, 89, 65, 0.3) !important;
            background: rgba(255, 89, 65, 0.12) !important;
            box-shadow: none !important;
        }
        .dark .twikoo-wrap[data-variant="default"] .tk-comments-actions > .tk-icon.__comments {
            border-color: rgba(71, 85, 105, 0.45) !important;
            background: rgba(71, 85, 105, 0.18) !important;
            color: rgba(148, 163, 184, 0.9) !important;
        }
        .dark .twikoo-wrap[data-variant="default"] .tk-comments-actions > .tk-icon.__comments:hover {
            color: #e2e8f0 !important;
            background: rgba(71, 85, 105, 0.32) !important;
        }
        /* Only the markdown hint icon is hidden; the preview BUTTON stays. */
        .twikoo-wrap .tk-submit-action-icon.__markdown {
            display: none !important;
        }
        /* Site-styled sorting (最新/最早/热门). Twikoo 2 replaced the <select>
           with a row of text buttons and moved them into .tk-comments-actions. */
        .twikoo-wrap[data-variant="default"] .tk-comments-sort {
            gap: 0.15rem !important;
            padding: 0.18rem !important;
            border: 1px solid rgba(148, 163, 184, 0.25) !important;
            border-radius: 0.55rem !important;
            background: rgba(148, 163, 184, 0.08) !important;
        }
        .dark .twikoo-wrap[data-variant="default"] .tk-comments-sort {
            border-color: rgba(71, 85, 105, 0.45) !important;
            background: rgba(71, 85, 105, 0.18) !important;
        }
        .twikoo-wrap[data-variant="default"] .tk-sort-item {
            padding: 0.28rem 0.6rem !important;
            border-radius: 0.42rem !important;
            font-size: 0.8rem !important;
            font-weight: 500 !important;
            color: rgba(100, 116, 139, 0.85) !important;
            transition:
                color 0.2s ease,
                background 0.2s ease;
        }
        .dark .twikoo-wrap[data-variant="default"] .tk-sort-item {
            color: rgba(148, 163, 184, 0.8) !important;
        }
        .twikoo-wrap[data-variant="default"] .tk-sort-item:hover {
            color: var(--text-primary, #334155) !important;
            background: rgba(148, 163, 184, 0.14) !important;
        }
        .twikoo-wrap[data-variant="default"] .tk-sort-item.__active {
            color: #ff5941 !important;
            background: rgba(255, 89, 65, 0.12) !important;
        }

        /* ---- Emotion (OwO) picker -----------------------------------------
           Twikoo ships a bare 20px smiley and a square, bordered white card.
           Its built-in dark rules only match "night", "darkmode", "DarkMode"
           and [data-theme="dark"]; this site toggles "dark" on <html>, so the
           panel stayed white at night. All styling here is CSS-only — the
           picker is Vue-owned, so no node is moved, removed or rewritten.
           The panel is absolutely positioned against ".tk-row.actions" (its
           nearest positioned ancestor), NOT against the trigger, so the
           trigger must stay "position: static" and the width must be set
           explicitly once "right: 0" is dropped. Horizontal sizing uses the
           container query declared on ".twikoo-wrap" above, so the card spans
           the whole comment area even when opened from an indented reply box. */
        .twikoo-wrap[data-variant="default"] .OwO {
            display: inline-flex !important;
            align-items: center !important;
            justify-content: center !important;
            width: 1.85rem !important;
            height: 1.85rem !important;
            padding: 0 !important;
            border: 1px solid rgba(148, 163, 184, 0.25) !important;
            border-radius: 0.55rem !important;
            background: rgba(148, 163, 184, 0.08) !important;
            color: rgba(100, 116, 139, 0.85) !important;
            cursor: pointer !important;
            line-height: 1 !important;
            transition:
                color 0.2s ease,
                background 0.2s ease,
                border-color 0.2s ease !important;
        }
        .twikoo-wrap[data-variant="default"] .OwO .OwO-logo {
            display: flex !important;
            align-items: center !important;
            justify-content: center !important;
            width: 0.95rem !important;
            height: 0.95rem !important;
        }
        .twikoo-wrap[data-variant="default"] .OwO .OwO-logo svg {
            display: block !important;
            width: 100% !important;
            height: 100% !important;
            margin: 0 !important;
            vertical-align: middle !important;
        }
        .dark .twikoo-wrap[data-variant="default"] .OwO {
            border-color: rgba(71, 85, 105, 0.45) !important;
            background: rgba(71, 85, 105, 0.18) !important;
            color: rgba(148, 163, 184, 0.9) !important;
        }
        .twikoo-wrap[data-variant="default"] .OwO:hover {
            color: var(--text-primary, #334155) !important;
            background: rgba(148, 163, 184, 0.16) !important;
        }
        .dark .twikoo-wrap[data-variant="default"] .OwO:hover {
            color: #e2e8f0 !important;
            background: rgba(71, 85, 105, 0.32) !important;
        }
        /* Keep the accent state last so it also wins while hovered. */
        .twikoo-wrap[data-variant="default"] .OwO.OwO-open,
        .dark .twikoo-wrap[data-variant="default"] .OwO.OwO-open {
            color: #ff5941 !important;
            border-color: rgba(255, 89, 65, 0.3) !important;
            background: rgba(255, 89, 65, 0.12) !important;
        }
        /* Safety net for every variant (including "compact"): the panel must
           never be wider than the OUTER comment area. Twikoo's own fixed pixel
           width can otherwise push it past the viewport on small screens. */
        .twikoo-wrap .OwO .OwO-body {
            min-width: 0 !important;
            max-width: 100% !important;
            max-width: 100cqw !important;
            box-sizing: border-box !important;
        }
        .twikoo-wrap .OwO .OwO-body .OwO-items,
        .twikoo-wrap .OwO .OwO-body .OwO-bar {
            max-width: 100% !important;
        }
        .twikoo-wrap[data-variant="default"] .OwO .OwO-body {
            top: calc(100% + 0.45rem) !important;
            right: auto !important;
            /* Fallbacks for engines without container-query units: keep the
               old "fill this action row" behaviour instead of an invalid
               value. (100vw was wrong here: the row is inset, so at 375px a
               339px card starting at x=41 ended at x=380 and made the page
               horizontally scrollable.) */
            left: 0 !important;
            width: min(500px, 100%) !important;
            max-width: 100% !important;
            /* One rule for every device, sized to the OUTERMOST comment area
               rather than ".tk-row.actions". That row is inset for reply
               editors (3.5rem margin + avatar column), and its right edge
               lines up with the area's right edge, so
                 rowLeft + rowWidth - areaWidth === areaLeft
               — that is exactly calc(100% - 100cqw). The top-level composer
               has an offset of 0; a reply editor on a 375px phone gets about
               -104px, turning a cramped 189px card into the full 293px area.
               500px keeps the desktop card from getting huge. */
            left: calc(100% - 100cqw) !important;
            width: min(500px, 100cqw) !important;
            max-width: 100cqw !important;
            min-width: 0 !important;
            box-sizing: border-box !important;
            border: 1px solid rgba(148, 163, 184, 0.28) !important;
            border-radius: 0.8rem !important;
            background: #ffffff !important;
            color: rgba(51, 65, 85, 0.92) !important;
            box-shadow:
                0 1.1rem 2.2rem -1rem rgba(15, 23, 42, 0.35),
                0 0.2rem 0.7rem -0.3rem rgba(15, 23, 42, 0.2) !important;
            /* The image hover preview floats above the card: never clip it. */
            overflow: visible !important;
        }
        /* When the composer sits near the page bottom the downward panel would
           land in the footer band / below the fold. JS tags that picker's
           trigger and we flip the card above the action row instead. */
        .twikoo-wrap[data-variant="default"] .OwO[data-owo-placement="top"] .OwO-body {
            top: auto !important;
            bottom: calc(100% + 0.45rem) !important;
        }
        .twikoo-wrap[data-variant="default"] .OwO .OwO-body .OwO-items {
            box-sizing: border-box !important;
            padding: 0.5rem !important;
            font-size: 0 !important;
            scrollbar-width: thin !important;
        }
        .twikoo-wrap[data-variant="default"] .OwO .OwO-body .OwO-items .OwO-item {
            margin: 0.1rem 0 !important;
            padding: 0.38rem 0.55rem !important;
            border-radius: 0.5rem !important;
            color: inherit !important;
            font-size: 0.78rem !important;
            line-height: 1.5 !important;
            box-shadow: none !important;
            transition:
                background-color 0.18s ease,
                color 0.18s ease !important;
        }
        .twikoo-wrap[data-variant="default"] .OwO .OwO-body .OwO-items-emoji .OwO-item {
            font-size: 1.15rem !important;
            line-height: 1.45 !important;
        }
        .twikoo-wrap[data-variant="default"] .OwO .OwO-body .OwO-items .OwO-item:hover {
            background: rgba(148, 163, 184, 0.16) !important;
            color: var(--text-primary, #334155) !important;
            box-shadow: none !important;
        }
        /* Category strip: rounded pills on a soft, horizontally scrollable bar. */
        .twikoo-wrap[data-variant="default"] .OwO .OwO-body .OwO-bar {
            box-sizing: border-box !important;
            padding: 0.35rem 0.4rem !important;
            border-top: 1px solid rgba(148, 163, 184, 0.2) !important;
            border-radius: 0 0 0.8rem 0.8rem !important;
            background: rgba(148, 163, 184, 0.06) !important;
            overflow-x: auto !important;
            scrollbar-width: none !important;
        }
        .twikoo-wrap[data-variant="default"] .OwO .OwO-bar::-webkit-scrollbar {
            display: none !important;
        }
        .twikoo-wrap[data-variant="default"] .OwO .OwO-body .OwO-bar .OwO-packages {
            white-space: nowrap !important;
            font-size: 0 !important;
        }
        .twikoo-wrap[data-variant="default"] .OwO .OwO-body .OwO-bar .OwO-packages li {
            margin: 0 0.12rem !important;
            padding: 0 0.65rem !important;
            border-radius: 0.45rem !important;
            font-size: 0.78rem !important;
            line-height: 1.9rem !important;
            color: rgba(100, 116, 139, 0.9) !important;
            transition:
                color 0.18s ease,
                background-color 0.18s ease !important;
        }
        .twikoo-wrap[data-variant="default"] .OwO .OwO-body .OwO-bar .OwO-packages li:hover {
            background: rgba(148, 163, 184, 0.16) !important;
            color: var(--text-primary, #334155) !important;
        }
        /* Match the full "li" chain above: otherwise the generic tab rule wins
           on specificity and the active pill keeps its muted text colour. */
        .twikoo-wrap[data-variant="default"] .OwO .OwO-body .OwO-bar .OwO-packages li.OwO-package-active,
        .dark .twikoo-wrap[data-variant="default"] .OwO .OwO-body .OwO-bar .OwO-packages li.OwO-package-active {
            background: rgba(255, 89, 65, 0.12) !important;
            color: #ff5941 !important;
            font-weight: 600 !important;
        }
        .twikoo-wrap[data-variant="default"] .OwO .OwO-body .OwO-bar .OwO-packages li.OwO-package-active:hover,
        .dark .twikoo-wrap[data-variant="default"] .OwO .OwO-body .OwO-bar .OwO-packages li.OwO-package-active:hover {
            background: rgba(255, 89, 65, 0.2) !important;
            color: #ff5941 !important;
        }
        .twikoo-wrap[data-variant="default"] .OwO .tk-owo-preview-panel {
            padding: 0.5rem !important;
            border: 1px solid rgba(148, 163, 184, 0.28) !important;
            border-radius: 0.65rem !important;
            background: #ffffff !important;
            box-shadow: 0 0.8rem 1.6rem -0.9rem rgba(15, 23, 42, 0.35) !important;
        }
        .dark .twikoo-wrap[data-variant="default"] .OwO .OwO-body {
            border-color: rgba(71, 85, 105, 0.55) !important;
            background: #1b1e24 !important;
            color: #cbd5e1 !important;
            box-shadow:
                0 1.1rem 2.2rem -1rem rgba(0, 0, 0, 0.7),
                0 0.2rem 0.7rem -0.3rem rgba(0, 0, 0, 0.45) !important;
        }
        .dark .twikoo-wrap[data-variant="default"] .OwO .OwO-body .OwO-bar {
            border-top-color: rgba(71, 85, 105, 0.5) !important;
            background: rgba(71, 85, 105, 0.12) !important;
        }
        .dark .twikoo-wrap[data-variant="default"] .OwO .OwO-body .OwO-bar .OwO-packages li {
            color: rgba(148, 163, 184, 0.9) !important;
        }
        .dark .twikoo-wrap[data-variant="default"] .OwO .OwO-body .OwO-items .OwO-item:hover,
        .dark .twikoo-wrap[data-variant="default"] .OwO .OwO-body .OwO-bar .OwO-packages li:hover {
            background: rgba(71, 85, 105, 0.35) !important;
            color: #e2e8f0 !important;
        }
        .dark .twikoo-wrap[data-variant="default"] .OwO .tk-owo-preview-panel {
            border-color: rgba(71, 85, 105, 0.55) !important;
            background: #1b1e24 !important;
            box-shadow: 0 0.8rem 1.6rem -0.9rem rgba(0, 0, 0, 0.7) !important;
        }

        .dark .twikoo-wrap .tk-content {
            color: #cbd5e1;
        }
        .dark .twikoo-wrap .tk-time,
        .dark .twikoo-wrap .tk-extras {
            color: #9aa4b2;
        }
        .dark .twikoo-wrap .tk-nick {
            color: #e2e8f0;
        }
        .dark .twikoo-wrap .tk-input textarea {
            color: #e2e8f0;
            background-color: #17191c;
            border-color: #2b2f36;
        }
        .dark .twikoo-wrap .tk-meta-input input {
            color: #e2e8f0;
            background-color: #17191c;
            border-color: #2b2f36;
        }
        .dark .twikoo-wrap .tk-action-icon {
            color: #9aa4b2;
        }
        .dark .twikoo-wrap .tk-submit-action-icon {
            color: #9aa4b2;
        }
        .twikoo-wrap .tk-action-icon svg,
        .twikoo-wrap .tk-submit-action-icon svg {
            width: 1em;
            height: 1em;
            display: inline-block;
            vertical-align: -0.125em;
        }
        /* Hide dislike — tagged in JS as the 2nd-to-last action button. */
        .twikoo-wrap .tk-action > button.tk-action-link[data-tk-dislike='true'] {
            display: none !important;
        }
        .twikoo-wrap .tk-action-icon svg path,
        .twikoo-wrap .tk-submit-action-icon svg path {
            fill: currentColor;
        }
        .twikoo-wrap .tk-avatar {
          width: 2.5rem !important;
          height: 2.5rem !important;
          min-width: 2.5rem !important;
          flex: 0 0 2.5rem !important;
          overflow: hidden !important;
          border-radius: 0.72rem !important;
        }
        .twikoo-wrap .tk-avatar img {
          display: block !important;
          width: 100% !important;
          height: 100% !important;
          max-width: none !important;
          margin: 0 !important;
          border-radius: inherit !important;
          object-fit: cover !important;
        }
        /* Generated avatars (boring-avatars) for visitors without a real one. */
        .twikoo-wrap .tk-avatar img[data-boring-avatar-hidden='true'] {
          display: none !important;
        }
        .twikoo-wrap .tk-avatar > svg[data-boring-avatar] {
          display: block !important;
          width: 100% !important;
          height: 100% !important;
        }
        /* Hold the placeholder back until the "does this person have a real
           avatar?" probe resolves, so a rebohash never flashes on screen. */
        .twikoo-wrap .tk-avatar[data-avatar-state='pending'] > img {
          opacity: 0 !important;
        }
        .twikoo-wrap .tk-avatar {
          transition: opacity 0.2s ease;
        }

        .twikoo-wrap[data-layout="stacked"] .tk-meta-input {
          display: flex !important;
          flex-direction: column !important;
          align-items: stretch !important;
          gap: 0.5rem !important;
        }
        .twikoo-wrap[data-layout="stacked"] .tk-meta-input .tk-input--group,
        .twikoo-wrap[data-layout="stacked"] .tk-meta-input input,
        .twikoo-wrap[data-layout="stacked"] .tk-input textarea {
          width: 100% !important;
          max-width: 100% !important;
        }
        .twikoo-wrap[data-layout="stacked"] .tk-meta-input {
          margin-left: 0 !important;
          margin-right: 0 !important;
        }
        .twikoo-wrap[data-layout="stacked"] .tk-row {
          gap: 0.5rem !important;
        }
        .twikoo-wrap[data-layout="stacked"] .tk-row.actions {
          flex-wrap: wrap;
          gap: 0.5rem;
        }
        .twikoo-wrap[data-layout="stacked"] .tk-footer {
          display: none !important;
        }

        [data-comment-variant="compact"] > .flex:first-child {
          display: none !important;
        }
        .twikoo-wrap[data-variant="compact"] {
          font-size: 0.875rem;
        }
        .twikoo-wrap[data-variant="compact"] > div,
        .twikoo-wrap[data-variant="compact"] .tk-submit,
        .twikoo-wrap[data-variant="compact"] .tk-input,
        .twikoo-wrap[data-variant="compact"] .tk-meta-input,
        .twikoo-wrap[data-variant="compact"] .tk-comments,
        .twikoo-wrap[data-variant="compact"] .tk-comments-container {
          width: 100% !important;
          max-width: 100% !important;
        }
        .twikoo-wrap[data-variant="compact"] .tk-submit {
          margin: 0 !important;
        }
        .twikoo-wrap[data-variant="compact"] .tk-submit {
          transition:
            max-height 360ms cubic-bezier(0.33, 1, 0.68, 1),
            opacity 220ms ease,
            transform 320ms cubic-bezier(0.33, 1, 0.68, 1),
            margin 320ms ease !important;
          will-change: max-height, opacity, transform;
        }
        .twikoo-wrap[data-variant="compact"][data-composer="collapsed"] .tk-submit {
          max-height: 0 !important;
          margin: 0 !important;
          opacity: 0 !important;
          overflow: hidden !important;
          pointer-events: none !important;
          transform: translateY(-0.4rem) scale(0.985) !important;
        }
        .twikoo-wrap[data-variant="compact"][data-composer="open"] .tk-submit {
          max-height: 28rem !important;
          opacity: 1 !important;
          overflow: hidden !important;
          transform: translateY(0) scale(1) !important;
        }
        .twikoo-wrap[data-variant="compact"] .tk-meta-input {
          display: block !important;
          margin: 0 0 0.55rem !important;
        }
        .twikoo-wrap[data-variant="compact"] .tk-meta-input .tk-input--group {
          width: 100% !important;
          max-width: 100% !important;
          margin: 0 !important;
        }
        .twikoo-wrap[data-variant="compact"] .tk-meta-input .tk-input--group:nth-child(n + 2) {
          display: none !important;
        }
        .twikoo-wrap[data-variant="compact"] .tk-meta-input input,
        .twikoo-wrap[data-variant="compact"] .tk-input textarea {
          border-radius: 0.9rem !important;
          border: 1px solid rgba(148, 163, 184, 0.22) !important;
          background: rgba(255, 255, 255, 0.72) !important;
          box-shadow: none !important;
        }
        .dark .twikoo-wrap[data-variant="compact"] .tk-meta-input input,
        .dark .twikoo-wrap[data-variant="compact"] .tk-input textarea {
          border-color: rgba(71, 85, 105, 0.5) !important;
          background: rgba(15, 23, 42, 0.36) !important;
        }
        .twikoo-wrap[data-variant="compact"] .tk-input textarea {
          min-height: 5rem !important;
          resize: vertical !important;
        }
        .twikoo-wrap[data-variant="compact"] .tk-row {
          margin-top: 0.55rem !important;
          gap: 0.5rem !important;
        }
        .twikoo-wrap[data-variant="compact"] .tk-row.actions {
          justify-content: flex-end !important;
        }
        .twikoo-wrap[data-variant="compact"] .tk-submit-action-icon,
        .twikoo-wrap[data-variant="compact"] .tk-action-icon,
        .twikoo-wrap[data-variant="compact"] .tk-preview,
        .twikoo-wrap[data-variant="compact"] .tk-owo-emotion,
        .twikoo-wrap[data-variant="compact"] .tk-footer,
        .twikoo-wrap[data-variant="compact"] .tk-comments-title,
        .twikoo-wrap[data-variant="compact"] .tk-extras,
        .twikoo-wrap[data-variant="compact"] .tk-time,
        .twikoo-wrap[data-variant="compact"] .tk-avatar,
        .twikoo-wrap[data-variant="compact"] .tk-replies,
        .twikoo-wrap[data-variant="compact"] .tk-reply,
        .twikoo-wrap[data-variant="compact"] .tk-like,
        .twikoo-wrap[data-variant="compact"] .tk-admin-config {
          display: none !important;
        }
        .twikoo-wrap[data-variant="compact"] .tk-button {
          min-height: 2.25rem !important;
          border: 0 !important;
          border-radius: 999px !important;
          padding: 0 0.95rem !important;
          background: #ff5941 !important;
          color: #fff !important;
          font-weight: 700 !important;
          box-shadow: 0 0.6rem 1.2rem -0.9rem rgba(255, 89, 65, 0.8) !important;
        }
        .twikoo-wrap[data-variant="compact"] .tk-comments {
          margin-top: 1rem !important;
        }
        .twikoo-wrap[data-variant="compact"] .tk-comment {
          padding: 0.8rem 0 !important;
          border-top: 1px solid rgba(148, 163, 184, 0.16) !important;
        }
        .twikoo-wrap[data-variant="compact"] .tk-main {
          margin-left: 0 !important;
        }
        .twikoo-wrap[data-variant="compact"] .tk-nick {
          color: #ff5941 !important;
          font-size: 0.78rem !important;
          font-weight: 800 !important;
          letter-spacing: 0.08em !important;
          text-transform: uppercase !important;
        }
        .twikoo-wrap[data-variant="compact"] .tk-content {
          margin-top: 0.25rem !important;
          color: #475569 !important;
          font-size: 0.86rem !important;
          line-height: 1.65 !important;
        }
        .dark .twikoo-wrap[data-variant="compact"] .tk-content {
          color: #cbd5e1 !important;
        }
        .twikoo-wrap[data-variant="compact"] .tk-content p {
          margin: 0 !important;
        }
        .twikoo-wrap[data-variant="compact"] .tk-expand,
        .twikoo-wrap[data-variant="compact"] .tk-pagination {
          margin-top: 0.8rem !important;
          color: #ff5941 !important;
          font-size: 0.78rem !important;
          font-weight: 700 !important;
        }

        /* ---- Code blocks inside comments, scoped to the comment widget. ----
           Twikoo 2 injects a *global* Prism theme <link> (installTwikooStyleGuard
           removes it, since its unscoped pre[class*=language-]/.token rules used
           to restyle every code block on the host page). These rules restore
           highlighting for comment code only. */
        .twikoo-wrap .tk-content,
        .twikoo-wrap .tk-preview-container {
            --tk-code-bg: #f6f8fa;
            --tk-code-fg: #334155;
            --tk-code-comment: #6a737d;
            --tk-code-keyword: #d73a49;
            --tk-code-string: #032f62;
            --tk-code-number: #005cc5;
            --tk-code-function: #6f42c1;
            --tk-code-operator: #d73a49;
        }
        .dark .twikoo-wrap .tk-content,
        .dark .twikoo-wrap .tk-preview-container {
            --tk-code-bg: #0f172a;
            --tk-code-fg: #c9d1d9;
            --tk-code-comment: #8b98a5;
            --tk-code-keyword: #cc99cc;
            --tk-code-string: #99cc99;
            --tk-code-number: #f99157;
            --tk-code-function: #6699cc;
            --tk-code-operator: #66cccc;
        }
        .twikoo-wrap .tk-content pre,
        .twikoo-wrap .tk-preview-container pre {
            margin: 0.7em 0 !important;
            padding: 0.85em 1em !important;
            border: 1px solid rgba(148, 163, 184, 0.18) !important;
            border-radius: 0.5rem !important;
            background: var(--tk-code-bg) !important;
            color: var(--tk-code-fg) !important;
            font-size: 0.84rem !important;
            line-height: 1.65 !important;
            tab-size: 2 !important;
            max-width: 100% !important;
            overflow-x: auto !important;
        }
        .twikoo-wrap .tk-content pre code,
        .twikoo-wrap .tk-preview-container pre code {
            display: block !important;
            padding: 0 !important;
            background: transparent !important;
            color: inherit !important;
            text-shadow: none !important;
            white-space: pre !important;
            font-family: var(--font-code, ui-monospace, SFMono-Regular, Menlo, monospace) !important;
        }
        .twikoo-wrap .tk-content :not(pre) > code,
        .twikoo-wrap .tk-preview-container :not(pre) > code {
            padding: 0.12em 0.35em !important;
            border-radius: 0.3rem !important;
            background: rgba(148, 163, 184, 0.16) !important;
            color: var(--tk-code-fg) !important;
            font-size: 0.88em !important;
        }
        .twikoo-wrap .tk-content .token.comment,
        .twikoo-wrap .tk-content .token.prolog,
        .twikoo-wrap .tk-content .token.doctype,
        .twikoo-wrap .tk-content .token.cdata,
        .twikoo-wrap .tk-preview-container .token.comment,
        .twikoo-wrap .tk-preview-container .token.prolog,
        .twikoo-wrap .tk-preview-container .token.doctype,
        .twikoo-wrap .tk-preview-container .token.cdata {
            color: var(--tk-code-comment) !important;
        }
        .twikoo-wrap .tk-content .token.punctuation,
        .twikoo-wrap .tk-preview-container .token.punctuation {
            color: var(--tk-code-fg) !important;
            opacity: 0.8 !important;
        }
        .twikoo-wrap .tk-content .token.property,
        .twikoo-wrap .tk-content .token.tag,
        .twikoo-wrap .tk-content .token.constant,
        .twikoo-wrap .tk-content .token.symbol,
        .twikoo-wrap .tk-content .token.deleted,
        .twikoo-wrap .tk-content .token.atrule,
        .twikoo-wrap .tk-content .token.keyword,
        .twikoo-wrap .tk-preview-container .token.property,
        .twikoo-wrap .tk-preview-container .token.tag,
        .twikoo-wrap .tk-preview-container .token.constant,
        .twikoo-wrap .tk-preview-container .token.symbol,
        .twikoo-wrap .tk-preview-container .token.deleted,
        .twikoo-wrap .tk-preview-container .token.atrule,
        .twikoo-wrap .tk-preview-container .token.keyword {
            color: var(--tk-code-keyword) !important;
        }
        .twikoo-wrap .tk-content .token.selector,
        .twikoo-wrap .tk-content .token.attr-name,
        .twikoo-wrap .tk-content .token.string,
        .twikoo-wrap .tk-content .token.char,
        .twikoo-wrap .tk-content .token.builtin,
        .twikoo-wrap .tk-content .token.inserted,
        .twikoo-wrap .tk-content .token.attr-value,
        .twikoo-wrap .tk-preview-container .token.selector,
        .twikoo-wrap .tk-preview-container .token.attr-name,
        .twikoo-wrap .tk-preview-container .token.string,
        .twikoo-wrap .tk-preview-container .token.char,
        .twikoo-wrap .tk-preview-container .token.builtin,
        .twikoo-wrap .tk-preview-container .token.inserted,
        .twikoo-wrap .tk-preview-container .token.attr-value {
            color: var(--tk-code-string) !important;
        }
        .twikoo-wrap .tk-content .token.boolean,
        .twikoo-wrap .tk-content .token.number,
        .twikoo-wrap .tk-content .token.regex,
        .twikoo-wrap .tk-content .token.important,
        .twikoo-wrap .tk-preview-container .token.boolean,
        .twikoo-wrap .tk-preview-container .token.number,
        .twikoo-wrap .tk-preview-container .token.regex,
        .twikoo-wrap .tk-preview-container .token.important {
            color: var(--tk-code-number) !important;
        }
        .twikoo-wrap .tk-content .token.function,
        .twikoo-wrap .tk-content .token.class-name,
        .twikoo-wrap .tk-preview-container .token.function,
        .twikoo-wrap .tk-preview-container .token.class-name {
            color: var(--tk-code-function) !important;
        }
        .twikoo-wrap .tk-content .token.operator,
        .twikoo-wrap .tk-content .token.entity,
        .twikoo-wrap .tk-content .token.url,
        .twikoo-wrap .tk-content .token.variable,
        .twikoo-wrap .tk-preview-container .token.operator,
        .twikoo-wrap .tk-preview-container .token.entity,
        .twikoo-wrap .tk-preview-container .token.url,
        .twikoo-wrap .tk-preview-container .token.variable {
            color: var(--tk-code-operator) !important;
        }

        @keyframes twikoo-loading-spin {
          to {
            transform: rotate(360deg);
          }
        }

        @media (max-width: 520px) {
          .twikoo-wrap {
            margin-left: 0 !important;
            margin-right: 0 !important;
          }
          .twikoo-wrap .tk-comments-container {
            padding-left: 0.5rem !important;
            padding-right: 0.5rem !important;
          }
          .twikoo-wrap .tk-input,
          .twikoo-wrap .tk-meta-input {
            padding-left: 0.5rem !important;
            padding-right: 0.5rem !important;
          }
          .twikoo-wrap .tk-meta-input,
          .twikoo-wrap .tk-meta-input input,
          .twikoo-wrap .tk-input textarea {
            width: 100% !important;
            max-width: 100% !important;
          }
          .twikoo-wrap .tk-meta-input {
            margin-left: 0 !important;
            margin-right: 0 !important;
          }
          .twikoo-wrap .tk-avatar {
            width: 2rem !important;
            height: 2rem !important;
            min-width: 2rem !important;
            flex-basis: 2rem !important;
            border-radius: 0.58rem !important;
          }
          .twikoo-wrap .tk-content {
            overflow-wrap: anywhere;
            word-break: break-word;
          }
          .twikoo-wrap img,
          .twikoo-wrap video {
            max-width: 100% !important;
            height: auto !important;
          }
          .twikoo-wrap[data-layout="stacked"] .tk-row.actions {
            flex-direction: column;
            align-items: stretch;
          }
          .twikoo-wrap[data-layout="stacked"] .tk-row.actions .tk-button,
          .twikoo-wrap[data-layout="stacked"] .tk-row.actions a {
            width: 100% !important;
          }
        }
      `}</style>
    </section>
  )
}
