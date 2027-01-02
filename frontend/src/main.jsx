import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { Gate } from './components/Account.jsx'
import { AskHost, ErrorBoundary } from './components/ui.jsx'

// Nạp phông bằng JS để không chặn hiển thị: máy không ra được Internet vẫn vào ngay với phông dự phòng
const fonts = document.createElement('link')
fonts.rel = 'stylesheet'
fonts.href = 'https://fonts.googleapis.com/css2?family=Inter:ital,wght@0,400;0,500;0,600;0,700;1,400&family=Literata:opsz,wght@7..72,600&display=swap'
document.head.append(fonts)

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Gate>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </Gate>
    <AskHost />
  </StrictMode>,
)
