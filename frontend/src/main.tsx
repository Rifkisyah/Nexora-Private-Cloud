import './styles.css'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'

const queryClient = new QueryClient()
const Root = import.meta.env.MODE === 'demo'
  ? lazy(() => import('./DemoApp').then(({ DemoApp }) => ({ default: DemoApp })))
  : lazy(() => import('./CloudApp').then(({ CloudApp }) => ({ default: CloudApp })))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <Suspense fallback={<main aria-busy="true">Memuat Nexora Cloud…</main>}>
          <Root />
        </Suspense>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)
