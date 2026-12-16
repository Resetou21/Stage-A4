import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import './index.css'
import App from './App.tsx'
import { ErpErrorBoundary } from './components/ErpErrorBoundary'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErpErrorBoundary>
      <App />
      <Toaster
        position="bottom-right"
        richColors
        closeButton
        toastOptions={{
          style: {
            borderRadius: '12px',
            fontSize: '13px',
            boxShadow: '0 12px 32px rgba(11, 45, 72, 0.18)',
          },
        }}
      />
    </ErpErrorBoundary>
  </StrictMode>,
)
