import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext.js'

export default function RequireRole({ role, children }) {
  const { user, ready } = useAuth()
  const location = useLocation()

  if (!ready) {
    return <p className="muted" role="status">Memuat...</p>
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }

  if (user.role !== role) {
    return <Navigate to={user.role === 'admin' ? '/admin' : '/access-denied'} replace />
  }

  return children
}
