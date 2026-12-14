/**
 * Theme (Phase H4): dark mode through design tokens.
 *
 * "Design tokens" = named colors (background, surface, text, border…)
 * defined once in index.css with a light value and a dark value; the
 * components only use the token names, never a raw slate hex. Switching
 * themes is just toggling the `.dark` class on <html> — every token
 * flips at once. The choice is saved in localStorage; "system" follows
 * the operating system's light/dark setting.
 */
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'

export type Theme = 'light' | 'dark' | 'system'

const THEME_KEY = 'be-brand-theme'

interface ThemeState {
  theme: Theme
  resolved: 'light' | 'dark'
  setTheme: (t: Theme) => void
  toggle: () => void
}

const ThemeContext = createContext<ThemeState | null>(null)

function systemIsDark(): boolean {
  // jsdom (Vitest) has no matchMedia — default to light there; a real
  // browser always has it.
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    (window.matchMedia('(prefers-color-scheme: dark)')?.matches ?? false)
  )
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem(THEME_KEY)
    return saved === 'light' || saved === 'dark' || saved === 'system'
      ? saved
      : 'system'
  })

  const resolved: 'light' | 'dark' =
    theme === 'system' ? (systemIsDark() ? 'dark' : 'light') : theme

  useEffect(() => {
    document.documentElement.classList.toggle('dark', resolved === 'dark')
    localStorage.setItem(THEME_KEY, theme)
  }, [resolved, theme])

  // Follow the OS while the user is on "system".
  useEffect(() => {
    if (theme !== 'system') return
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    if (!mq) return
    const onChange = () => {
      document.documentElement.classList.toggle('dark', mq.matches)
    }
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [theme])

  const value = useMemo<ThemeState>(
    () => ({
      theme,
      resolved,
      setTheme,
      // Step 5: toggle from the RESOLVED theme, not the stored one —
      // with theme='system' on a dark OS the old toggle set 'dark'
      // (already dark), so the label flipped but nothing changed.
      toggle: () => setTheme(resolved === 'dark' ? 'light' : 'dark'),
    }),
    [theme, resolved],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeState {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider')
  return ctx
}
