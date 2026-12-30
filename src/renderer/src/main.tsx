import './tauriPage'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { applyTheme, lastTheme } from './theme'

// The theme of the last run, before anything is drawn; App takes over once the settings are read.
applyTheme(lastTheme())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
