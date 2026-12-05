import { createContext, useContext } from 'react'
import type {
  AnnotationGroup,
  TextAnchor,
} from '@/lib/comments/textAnnotations'

export type ComposerMode = 'detail' | 'quick'

export interface AnnotationContextValue {
  commentPath: string
  /** Selection currently being commented on; also drives the sidebar panel. */
  draft: TextAnchor | null
  /** Keeps the panel mounted for its exit animation before it unmounts. */
  closing: boolean
  composerMode: ComposerMode
  openComposer: (anchor: TextAnchor, mode?: ComposerMode) => void
  /** Article scroll tracking reports the marks it can see. */
  syncVisibleAnnotations: (ids: string[]) => void
  /** Marks currently crossing the viewport; `[0]` drives the thread highlight. */
  visibleAnnotationIds: string[]
  closeComposer: () => void
  /** Called by the panel when its exit animation has finished. */
  finishClose: () => void
  groups: AnnotationGroup[]
  refresh: () => void
  /** Show a freshly drawn line before the backend fetch resolves. */
  addLocalLine: (anchor: TextAnchor) => void
  /** Called after the side-panel composer posts to Twikoo. */
  onSaved: () => void
  /** Remove a locally drawn line (no comment attached). */
  deleteLine: (id: string) => void
  /** Remove one's own Twikoo comment and refresh both comment views. */
  deleteComment: (id: string) => Promise<void>
}

export const AnnotationContext = createContext<AnnotationContextValue | null>(
  null
)

export function useAnnotations(): AnnotationContextValue {
  const value = useContext(AnnotationContext)
  if (!value) {
    throw new Error('useAnnotations must be used inside AnnotationProvider')
  }
  return value
}
