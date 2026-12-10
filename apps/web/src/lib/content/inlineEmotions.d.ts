import type MarkdownIt from 'markdown-it'

/** Pack groups authors may reference inline, in documentation order. */
export const INLINE_EMOTION_GROUPS: readonly string[]

export interface InlineEmotion {
  pack: string
  name: string
  url: string
}

export interface OwoPackGroup {
  type?: string
  container?: Array<{ icon?: string; text?: string }>
}

export function buildInlineEmotionIndex(
  packs: Record<string, OwoPackGroup>
): Map<string, InlineEmotion>

export function markdownItInlineEmotions(
  md: MarkdownIt,
  index: Map<string, InlineEmotion>
): void

export function stripInlineEmotionTokens(text: string): string
