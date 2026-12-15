import { create } from 'zustand'
import { branding, type Theme } from './design'

type Appearance = {
  theme: Theme
  view: 'list' | 'grid'
  setTheme: (theme: Theme) => void
  setView: (view: Appearance['view']) => void
}

export const useAppearance = create<Appearance>((set) => ({
  theme: branding.defaultTheme,
  view: 'list',
  setTheme: (theme) => set({ theme }),
  setView: (view) => set({ view }),
}))
