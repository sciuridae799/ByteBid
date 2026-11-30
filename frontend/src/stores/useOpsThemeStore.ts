import { create } from 'zustand'

type OpsTheme = 'light' | 'dark'

const STORAGE_KEY = 'bytebid_ops_theme'

function readInitialTheme(): OpsTheme {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'light' ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}

interface OpsThemeState {
  theme: OpsTheme
  toggleTheme: () => void
}

export const useOpsThemeStore = create<OpsThemeState>((set) => ({
  theme: readInitialTheme(),
  toggleTheme: () =>
    set((s) => {
      const next: OpsTheme = s.theme === 'dark' ? 'light' : 'dark'
      try {
        localStorage.setItem(STORAGE_KEY, next)
      } catch {
        // ignore storage errors
      }
      return { theme: next }
    }),
}))
