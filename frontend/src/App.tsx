import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import AuthPage from './pages/AuthPage'
import PortalLanding from './pages/PortalLanding'

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<PortalLanding />} />
        <Route path="/login/:role" element={<AuthPage />} />
        <Route path="/signup/:role" element={<AuthPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}

export default App
