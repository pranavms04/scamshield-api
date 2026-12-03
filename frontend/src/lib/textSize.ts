/**
 * Text size for people who find the normal size hard to read. Scales the whole page (not just text) because many
 * sizes in the design are fixed pixels; the layout is fluid, so it reflows instead of overflowing.
 */
import { useSyncExternalStore } from 'react'

export const TEXT_SIZES = ['normal', 'large', 'larger'] as const
export type TextSize = (typeof TEXT_SIZES)[number]
const KEY = 'scamshield.textSize'
const listeners = new Set<() => void>()

export function getTextSize(): TextSize {
  const v = localStorage.getItem(KEY)
  return (TEXT_SIZES as readonly string[]).includes(v ?? '') ? (v as TextSize) : 'normal'
}

export function applyTextSize(size: TextSize = getTextSize()) {
  document.documentElement.dataset.textSize = size
}

export function setTextSize(size: TextSize) {
  localStorage.setItem(KEY, size)
  applyTextSize(size)
  listeners.forEach((l) => l())
}

export function useTextSize(): TextSize {
  return useSyncExternalStore((fn) => { listeners.add(fn); return () => listeners.delete(fn) }, getTextSize)
}
