import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import "./secureid-design-system.css"
import "./secureid-dashboard-workspaces.css"
import "./secureid-global-product-ui.css"
import "./secureid-premium-neutral.css"
import "./secureid-consistent-sizing.css"
import "./scholarship-finder.css"
import "./secureid-final-polish.css"
import "./secureid-sitewide-quality.css"
import "./secureid-unified-experience.css"

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/service-worker.js').catch((error) => {
      console.warn('SecureID offline shell registration failed:', error);
    });
  }, { once: true });
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
