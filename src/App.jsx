import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import ProtectedRoute from './components/ProtectedRoute'
import Home from './pages/Home'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import UpdatesAdmin from './pages/UpdatesAdmin'
import PayoutsAdmin from './pages/PayoutsAdmin'
import CodesAdmin from './pages/CodesAdmin'
import AnnounceAdmin from './pages/AnnounceAdmin'
import SaujanaAdmin from './pages/SaujanaAdmin'

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/owner" element={<Login />} />
          <Route path="/owner/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
          <Route path="/owner/dashboard/update" element={<ProtectedRoute><UpdatesAdmin /></ProtectedRoute>} />
          <Route path="/owner/dashboard/payouts" element={<ProtectedRoute><PayoutsAdmin /></ProtectedRoute>} />
          <Route path="/owner/dashboard/code" element={<ProtectedRoute><CodesAdmin /></ProtectedRoute>} />
          <Route path="/owner/dashboard/announce" element={<ProtectedRoute><AnnounceAdmin /></ProtectedRoute>} />
          <Route path="/owner/dashboard/saujana" element={<ProtectedRoute><SaujanaAdmin /></ProtectedRoute>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}
