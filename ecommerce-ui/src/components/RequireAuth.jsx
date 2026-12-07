import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext.js'

export default function RequireAuth({ children }) {
  const { user, ready } = useAuth()
  const location = useLocation()

  if (!ready) {
    return (
      <p className="muted" role="status">
        Memuat...
      </p>
    )
  }

  if (!user) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: location.pathname }}
      />
    )
  }

  return children
}
