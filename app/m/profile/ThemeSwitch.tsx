'use client'

import { useEffect, useState } from 'react'
import { useTheme } from '@/components/theme/ThemeProvider'
import { SwitchRow } from './SwitchRow'

/** Light or dark. A member who had "system" sees what it resolves to, and a tap picks the other one. */
export function ThemeSwitch() {
  const { resolved, setChoice } = useTheme()

  // The server cannot know the stored theme, so the first client render must match its markup.
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  const dark = mounted && resolved === 'dark'
  return <SwitchRow title="Dark theme" checked={dark} onToggle={() => setChoice(dark ? 'light' : 'dark')} />
}
