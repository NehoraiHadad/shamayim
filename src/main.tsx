import '@fontsource/karantina/latin-700.css'
import '@fontsource/frank-ruhl-libre/500.css'
import '@fontsource/assistant/400.css'
import '@fontsource/assistant/600.css'
import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import { isDisplayPath } from './display/path'
import './ui/tokens.css'
import './index.css'
import './ui/motion/intro.css'
import { setupServiceWorker } from './pwa'

setupServiceWorker()

/** `/display`: the place alone, full screen (docs/design/DISPLAY.md). */
const Display = lazy(() => import('./display/Display'))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isDisplayPath(location.pathname) ? <Suspense><Display /></Suspense> : <App />}
  </StrictMode>,
)
