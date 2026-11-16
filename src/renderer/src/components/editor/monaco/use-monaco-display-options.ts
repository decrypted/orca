import { useMemo } from 'react'
import { usePrefersReducedMotion } from '@/hooks/theme/usePrefersReducedMotion'
import {
  monacoTypographyOptions,
  type MonacoTypographyOptions
} from '@/lib/editor/appearance/editor-typography'
import type { EditorTypography } from '../../../../../shared/editor/editor-typography'

type MonacoDisplayOptions = MonacoTypographyOptions & { smoothScrolling: boolean }

/** Typography plus scroll animation, which follows Reduce motion. */
export function useMonacoDisplayOptions(typography: EditorTypography): MonacoDisplayOptions {
  const reduceMotion = usePrefersReducedMotion()
  return useMemo(
    () => ({ ...monacoTypographyOptions(typography), smoothScrolling: !reduceMotion }),
    [typography, reduceMotion]
  )
}
