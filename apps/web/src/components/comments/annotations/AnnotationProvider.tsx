import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  deleteLocalLine,
  loadAnnotationGroups,
  type AnnotationComment,
  type AnnotationGroup,
  type TextAnchor,
} from '@/lib/comments/textAnnotations'
import {
  deleteTwikooComment,
  TWIKOO_COMMENTS_CHANGED_EVENT,
} from '@/lib/comments/twikooLoader'
import { AnnotationContext, type ComposerMode } from './AnnotationContext'

export function AnnotationProvider({
  commentPath,
  children,
}: {
  commentPath: string
  children: ReactNode
}) {
  const [draft, setDraft] = useState<TextAnchor | null>(null)
  const [closing, setClosing] = useState(false)
  const closeTimerRef = useRef<number | null>(null)
  const closingRef = useRef(false)
  const [composerMode, setComposerMode] = useState<ComposerMode>('detail')
  const [groups, setGroups] = useState<AnnotationGroup[]>([])
  const groupsVersionRef = useRef(0)
  const [visibleAnnotationIds, setVisibleAnnotationIds] = useState<string[]>([])

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current === null) return
    window.clearTimeout(closeTimerRef.current)
    closeTimerRef.current = null
  }, [])

  useEffect(() => clearCloseTimer, [clearCloseTimer])

  const unmountComposer = useCallback(() => {
    if (!closingRef.current) return
    clearCloseTimer()
    setDraft(null)
    setClosing(false)
    closingRef.current = false
  }, [clearCloseTimer])

  const reload = useCallback(() => {
    const version = ++groupsVersionRef.current
    void loadAnnotationGroups(commentPath).then((next) => {
      if (version === groupsVersionRef.current) setGroups(next)
    })
  }, [commentPath])

  const refresh = useCallback(() => {
    const version = ++groupsVersionRef.current
    void loadAnnotationGroups(commentPath).then((next) => {
      if (version === groupsVersionRef.current) setGroups(next)
    })
    return () => {
      if (version === groupsVersionRef.current) groupsVersionRef.current += 1
    }
  }, [commentPath])

  useEffect(() => {
    const stop = refresh()
    return stop
  }, [refresh])

  useEffect(() => {
    // Bottom Twikoo deletions/refreshes change its DOM; reload the side panel
    // and article marks without touching the widget (no second Twikoo init).
    const syncFromBottom = () => reload()
    window.addEventListener(TWIKOO_COMMENTS_CHANGED_EVENT, syncFromBottom)
    return () =>
      window.removeEventListener(TWIKOO_COMMENTS_CHANGED_EVENT, syncFromBottom)
  }, [reload])

  const addLocalLine = useCallback((anchor: TextAnchor) => {
    groupsVersionRef.current += 1
    setGroups((prev) =>
      prev.some((group) => group.anchor.id === anchor.id)
        ? prev
        : [...prev, { anchor, comments: [] }]
    )
  }, [])

  const openComposer = useCallback(
    (anchor: TextAnchor, mode: ComposerMode = 'detail') => {
      clearCloseTimer()
      closingRef.current = false
      setClosing(false)
      setDraft(anchor)
      setComposerMode(mode)
    },
    [clearCloseTimer]
  )
  const closeComposer = useCallback(() => {
    clearCloseTimer()
    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true
    closingRef.current = true
    setClosing(true)
    if (reduceMotion) {
      unmountComposer()
      return
    }
    // Safety net for browsers that never fire animationend.
    closeTimerRef.current = window.setTimeout(unmountComposer, 1200)
  }, [clearCloseTimer, unmountComposer])

  const refreshBottomWidget = useCallback(() => {
    document
      .querySelector<HTMLElement>(
        '#twikoo-container [data-twikoo-action="refresh"]'
      )
      ?.click()
  }, [])

  // Word-style tracking: report which highlighted lines cross the middle band
  // of the viewport, top to bottom. The ids drive the aside's only automatic
  // behavior — closing when every mark leaves the viewport — and the browse
  // list highlight. Opening is always explicit (click a mark, chip, thread
  // row, or the draw-line buttons); the provider never opens the panel itself.
  const syncVisibleAnnotations = useCallback((ids: string[]) => {
    setVisibleAnnotationIds((prev) =>
      prev.length === ids.length && prev.every((id, index) => id === ids[index])
        ? prev
        : ids
    )
  }, [])

  // Keep the list honest when comments or local lines are removed.
  useEffect(() => {
    if (!visibleAnnotationIds.length) return
    const alive = new Set(groups.map((group) => group.anchor.id))
    if (visibleAnnotationIds.every((id) => alive.has(id))) return
    setVisibleAnnotationIds((prev) => prev.filter((id) => alive.has(id)))
  }, [groups, visibleAnnotationIds])

  useEffect(() => {
    if (closingRef.current) return

    // The panel's only automatic behavior is closing: when every dashed mark
    // leaves the viewport, hand the aside back to the TOC/related posts.
    // Opening is click-driven only, so a mark entering the viewport never
    // pops the panel open by itself.
    if (visibleAnnotationIds.length === 0 && draft) closeComposer()
  }, [closeComposer, draft, visibleAnnotationIds])

  const onSaved = useCallback(() => {
    // Keep the composer open after a successful post so the new comment is
    // visible in place; only the draft text is cleared by the composer.
    reload()
    // The side composer posts straight to Twikoo, so ask the still-mounted
    // bottom widget to reload — both comment views stay in sync.
    refreshBottomWidget()
  }, [reload, refreshBottomWidget])

  const deleteLine = useCallback(
    (id: string) => {
      deleteLocalLine(commentPath, id)
      groupsVersionRef.current += 1
      setGroups((prev) =>
        prev.flatMap((group) =>
          group.anchor.id === id && group.comments.length === 0 ? [] : [group]
        )
      )
      if (draft?.id === id) closeComposer()
      reload()
    },
    [closeComposer, commentPath, draft?.id, reload]
  )

  const deleteComment = useCallback(
    async (id: string) => {
      await deleteTwikooComment(id)
      groupsVersionRef.current += 1
      const withoutComment = (
        comments: AnnotationComment[]
      ): AnnotationComment[] =>
        comments
          .filter((comment) => comment.id !== id)
          .map((comment) => ({
            ...comment,
            replies: withoutComment(comment.replies),
          }))
      setGroups((prev) =>
        prev.map((group) => ({
          ...group,
          comments: withoutComment(group.comments),
        }))
      )
      if (draft?.id === id) closeComposer()
      reload()
      refreshBottomWidget()
    },
    [closeComposer, draft?.id, reload, refreshBottomWidget]
  )

  const value = useMemo(
    () => ({
      commentPath,
      draft,
      closing,
      composerMode,
      openComposer,
      syncVisibleAnnotations,
      visibleAnnotationIds,
      closeComposer,
      finishClose: unmountComposer,
      groups,
      refresh,
      addLocalLine,
      onSaved,
      deleteLine,
      deleteComment,
    }),
    [
      commentPath,
      draft,
      closing,
      composerMode,
      openComposer,
      syncVisibleAnnotations,
      visibleAnnotationIds,
      closeComposer,
      unmountComposer,
      groups,
      refresh,
      addLocalLine,
      onSaved,
      deleteLine,
      deleteComment,
    ]
  )

  return (
    <AnnotationContext.Provider value={value}>
      {children}
    </AnnotationContext.Provider>
  )
}
