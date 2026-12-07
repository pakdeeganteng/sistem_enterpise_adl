import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext.js'
import { describeError } from '../utils/format.js'

function getReturnLocation(from) {
  if (typeof from === 'string' && from.startsWith('/') && !from.startsWith('//')) {
    return from
  }

  if (
    from &&
    typeof from === 'object' &&
    typeof from.pathname === 'string' &&
    from.pathname.startsWith('/')
  ) {
    return from
  }

  return null
}

export default function LoginPage({ requiredRole = 'visitor' }) {
  const { user, ready, notice, login, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const from = getReturnLocation(location.state?.from)
  const [email, setEmail] = useState(location.state?.registeredEmail || '')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)
  const [retryAfterSeconds, setRetryAfterSeconds] = useState(0)
  const isAdminLogin = requiredRole === 'admin'
  const loginBlocked = retryAfterSeconds > 0

  useEffect(() => {
    if (!loginBlocked) {
      return undefined
    }

    const timer = setTimeout(() => {
      setRetryAfterSeconds((current) => Math.max(0, current - 1))
    }, 1000)
    return () => clearTimeout(timer)
  }, [loginBlocked, retryAfterSeconds])

  if (!ready) {
    return (
      <main className="page login-page">
        <p role="status">Memeriksa sesi...</p>
      </main>
    )
  }

  if (user) {
    if (isAdminLogin && user.role !== 'admin') {
      return (
        <main className="page login-page">
          <section className="login-card" aria-labelledby="login-title">
            <header className="page-header">
              <p className="eyebrow">Akses ditolak</p>
              <h1 id="login-title">Halaman admin khusus admin</h1>
              <p>Akun ini memiliki akses pengunjung, bukan akses admin.</p>
            </header>
            <Link className="button button--primary" to="/dashboard">
              Ke dashboard pengunjung
            </Link>
            <button className="button button--secondary" type="button" onClick={logout}>
              Keluar
            </button>
          </section>
        </main>
      )
    }

    const dashboard = user.role === 'admin' ? '/admin' : '/dashboard'
    const destination = !isAdminLogin && user.role === 'admin'
      ? '/admin'
      : from || dashboard
    return <Navigate to={destination} replace />
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (loginBlocked) {
      return
    }
    setSubmitting(true)
    setError(null)

    try {
      const authenticatedUser = await login(email.trim(), password)
      if (isAdminLogin && authenticatedUser.role !== 'admin') {
        setError({
          status: 403,
          message: 'Akun ini tidak memiliki peran admin.',
        })
        return
      }

      const dashboard = authenticatedUser.role === 'admin' ? '/admin' : '/dashboard'
      navigate(
        authenticatedUser.role === 'admin' && !isAdminLogin
          ? '/admin'
          : from || dashboard,
        { replace: true },
      )
    } catch (loginError) {
      const retrySeconds = Number(
        loginError?.retryAfterSeconds ??
          loginError?.data?.retry_after_seconds,
      )
      if (loginError?.status === 429 || retrySeconds > 0) {
        setRetryAfterSeconds(retrySeconds > 0 ? retrySeconds : 30)
      }
      setError(loginError)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="page login-page">
      <section className="login-card" aria-labelledby="login-title">
        <header className="page-header">
          <p className="eyebrow">{isAdminLogin ? 'Admin AdulShop' : 'Akun AdulShop'}</p>
          <h1 id="login-title">{isAdminLogin ? 'Masuk sebagai admin' : 'Masuk sebagai pengunjung'}</h1>
          <p>Gunakan email dan password akun yang sudah terdaftar.</p>
        </header>

        {notice && (
          <p className="login-alert login-alert--info" role="status">
            {notice}
          </p>
        )}

        <form className="login-form" onSubmit={handleSubmit}>
          <label className="login-form__field">
            Email
            <input
              type="email"
              name="email"
              value={email}
              autoComplete="email"
              onChange={(event) => setEmail(event.target.value)}
              required
              maxLength={254}
            />
          </label>

          <label className="login-form__field">
            Password
            <input
              type="password"
              name="password"
              value={password}
              autoComplete="current-password"
              onChange={(event) => setPassword(event.target.value)}
              required
              maxLength={128}
            />
          </label>

          {loginBlocked && (
            <p className="login-alert login-alert--error" role="alert" aria-live="polite">
              Anda terlalu banyak mencoba login. Silakan coba lagi dalam {retryAfterSeconds} detik.
            </p>
          )}
          {!loginBlocked && error && (
            <p className="login-alert login-alert--error" role="alert">
              {describeError(error)}
            </p>
          )}

          <button
            className="button button--primary"
            type="submit"
            disabled={submitting || loginBlocked}
          >
            {submitting
              ? 'Memeriksa...'
              : loginBlocked
                ? `Tunggu ${retryAfterSeconds} detik`
                : 'Masuk'}
          </button>
        </form>

        <p>
          {isAdminLogin ? (
            <Link to="/login/visitor">Masuk sebagai pengunjung</Link>
          ) : (
            <>
              Belum punya akun? <Link to="/register">Daftar sebagai pengunjung</Link>
              {' · '}
              <Link to="/login/admin">Login admin</Link>
            </>
          )}
        </p>
      </section>
    </main>
  )
}
