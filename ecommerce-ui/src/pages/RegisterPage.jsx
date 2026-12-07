import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext.js'
import { register } from '../api/authApi.js'
import { describeError } from '../utils/format.js'

export default function RegisterPage() {
  const { user, ready } = useAuth()
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [passwordConfirmation, setPasswordConfirmation] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)

  if (!ready) {
    return <main className="page login-page"><p role="status">Memeriksa sesi...</p></main>
  }

  if (user) {
    return <Navigate to={user.role === 'admin' ? '/admin' : '/dashboard'} replace />
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setError(null)
    if (password !== passwordConfirmation) {
      setError({ message: 'Konfirmasi password tidak cocok.' })
      return
    }

    setSubmitting(true)
    try {
      await register({ email: email.trim(), name: name.trim(), password, passwordConfirmation })
      navigate('/login/visitor', {
        replace: true,
        state: { registeredEmail: email.trim() },
      })
    } catch (registrationError) {
      setError(registrationError)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="page login-page">
      <section className="login-card" aria-labelledby="register-title">
        <header className="page-header">
          <p className="eyebrow">Akun AdulShop</p>
          <h1 id="register-title">Daftar pengunjung</h1>
          <p>Akun baru otomatis memiliki peran pengunjung.</p>
        </header>
        <form className="login-form" onSubmit={handleSubmit}>
          <label className="login-form__field">
            Nama
            <input
              name="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoComplete="name"
              required
              maxLength={120}
            />
          </label>
          <label className="login-form__field">
            Email
            <input
              type="email"
              name="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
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
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={128}
            />
          </label>
          <label className="login-form__field">
            Konfirmasi password
            <input
              type="password"
              name="password_confirmation"
              value={passwordConfirmation}
              onChange={(event) => setPasswordConfirmation(event.target.value)}
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={128}
            />
          </label>
          {error && (
            <p className="login-alert login-alert--error" role="alert">
              {describeError(error)}
            </p>
          )}
          <button className="button button--primary" type="submit" disabled={submitting}>
            {submitting ? 'Mendaftarkan...' : 'Daftar'}
          </button>
        </form>
        <p>Sudah punya akun? <Link to="/login/visitor">Masuk</Link></p>
      </section>
    </main>
  )
}
