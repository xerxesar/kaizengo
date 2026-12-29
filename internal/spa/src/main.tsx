import { createRoot } from 'react-dom/client'
import { initTheme, setI18nLocale, syncDocumentLocale } from '@/lib'
import '@/styles/index.css'
import '@/styles/app.css'
import App from './App'

initTheme()
void syncDocumentLocale().then(({ locale, dir }) => setI18nLocale(locale, dir))

const root = document.getElementById('app')
if (root) {
  createRoot(root).render(<App />)
}

if (import.meta.hot) {
  import.meta.hot.on('kaizengo:app-updated', () => {
    window.dispatchEvent(new Event('kaizengo:app-updated'))
  })
}
