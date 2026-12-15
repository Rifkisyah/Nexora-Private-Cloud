import { X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { branding, themeOptions, themeVariables, tokens } from './design'
import { useAppearance } from './store'

export function Brand() {
  return <Link className="brand" to="/" aria-label={branding.name}>
    <img src={branding.logo} alt="" width="40" height="40" />
    <span>{branding.name}</span>
  </Link>
}

export function Dialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])

  return <dialog className="dialog" ref={dialog} aria-labelledby={titleId} onCancel={(event) => {
    event.preventDefault()
    onClose()
  }}>
    <div className="dialog-head">
      <h2 id={titleId}>{title}</h2>
      <button className="icon-button" aria-label="Tutup" onClick={onClose}><X size={20} /></button>
    </div>
    {children}
  </dialog>
}

export function AppearancePage() {
  const { theme, setTheme, view, setView } = useAppearance()
  return <>
    <h1 className="page-heading">Pengaturan</h1>
    <section className="box settings-panel">
      <h2>Tampilan</h2>
      <fieldset><legend>Tema</legend><div className="option-group">
        {(Object.keys(themeOptions) as (keyof typeof themeOptions)[]).map((choice) =>
          <button key={choice} className="button" aria-pressed={theme === choice} onClick={() => setTheme(choice)}>{themeOptions[choice]}</button>,
        )}
      </div></fieldset>
      <fieldset><legend>Susunan file</legend><div className="option-group">
        <button className="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>Daftar</button>
        <button className="button" aria-pressed={view === 'grid'} onClick={() => setView('grid')}>Grid</button>
      </div></fieldset>
      <p>Pilihan berlaku selama aplikasi terbuka.</p>
    </section>
  </>
}

export function ThemeFrame({ children, className = '' }: { children: ReactNode; className?: string }) {
  const theme = useAppearance((state) => state.theme)
  const [systemDark, setSystemDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)

  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)')
    const sync = (event: MediaQueryListEvent) => setSystemDark(event.matches)
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])

  const mode = theme === 'system' ? (systemDark ? 'dark' : 'light') : theme
  useEffect(() => {
    document.title = branding.name
    document.querySelector('link[rel="icon"]')?.setAttribute('href', branding.logo)
  }, [])

  useEffect(() => {
    document.documentElement.style.colorScheme = mode
    const { background } = tokens[mode]
    document.documentElement.style.backgroundColor = background
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', background)
  }, [mode])

  return <div className={`app ${className}`} style={themeVariables(mode)} data-theme={mode}>{children}</div>
}
