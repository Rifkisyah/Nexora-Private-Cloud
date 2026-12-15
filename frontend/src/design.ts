import type { CSSProperties } from 'react'

export const branding = {
  name: 'Nexora Cloud',
  logo: `${import.meta.env.BASE_URL}brand.svg`,
  themeVersion: 1,
  defaultTheme: 'system',
} as const

export const themeOptions = {
  system: 'Sistem',
  light: 'Terang',
  dark: 'Gelap',
} as const

export type Theme = keyof typeof themeOptions

export const tokens = {
  primary: '#A78BFA',
  secondary: '#FDE047',
  accent: '#86EFAC',
  information: '#93C5FD',
  danger: '#FB7185',
  ink: '#181818',
  light: { background: '#FFFDF5', surface: '#FFFFFF', border: '#181818', text: '#181818' },
  dark: { background: '#18181B', surface: '#27272A', border: '#FAFAFA', text: '#FAFAFA' },
  'border-width': '2px',
  radius: '6px',
  offset: '5px',
  'font-heading': '"Space Grotesk Variable", system-ui, sans-serif',
  'font-body': '"Inter Variable", system-ui, sans-serif',
} as const

export function themeVariables(theme: Exclude<Theme, 'system'>) {
  const { light, dark, ...shared } = tokens
  const palette = theme === 'light' ? light : dark
  return Object.fromEntries(
    Object.entries({ ...shared, ...palette }).map(([key, value]) => [`--${key}`, value]),
  ) as CSSProperties
}
