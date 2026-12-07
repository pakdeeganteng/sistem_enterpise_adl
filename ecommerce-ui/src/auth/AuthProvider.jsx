// Menyimpan siapa yang sedang login, dan menyediakan fungsi login dan logout.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  getProfile,
  login as loginRequest,
  logout as logoutRequest,
  refreshSession,
} from '../api/authApi.js'
import { setUnauthorizedHandler } from '../api/http.js'
import { AuthContext } from './AuthContext.js'
import { tokenStore } from './tokenStore.js'
import { useLocation, useNavigate } from 'react-router-dom'

const INVALID_SESSION_NOTICE =
  'Sesi tidak valid atau telah berakhir. Silakan login kembali.'

export default function AuthProvider({ children }) {
  const location = useLocation()
  const navigate = useNavigate()
  const logoutInProgress = useRef(false)
  const [user, setUser] = useState(null)
  const [ready, setReady] = useState(false)
  const [notice, setNotice] = useState(null)

  const logoutSession = useCallback(
    async (noticeText = null, { redirectToLogin = false } = {}) => {
      if (logoutInProgress.current) {
        return
      }
      logoutInProgress.current = true
      tokenStore.clear()
      setUser(null)
      if (noticeText) {
        setNotice(noticeText)
      }
      if (redirectToLogin) {
        navigate('/login', { replace: true })
      }
      try {
        await logoutRequest()
      } catch (error) {
        if (error?.status !== 401) {
          console.error('[auth] server logout failed:', error.message)
          if (!noticeText) {
            setNotice(
              'Sesi lokal sudah ditutup, tetapi sesi server belum dapat dicabut.',
            )
          }
        }
      } finally {
        logoutInProgress.current = false
      }
    },
    [navigate],
  )

  const logout = useCallback(() => logoutSession(), [logoutSession])

  useEffect(() => {
    if (location.pathname === '/testing/public-access') {
      setReady(true)
      return
    }

    if (logoutInProgress.current) {
      setReady(true)
      return
    }

    const restoreSession = async () => {
      if (tokenStore.get()) {
        const profile = await getProfile()
        setUser(profile.data)
        return
      }

      try {
        const refreshed = await refreshSession()
        tokenStore.set(refreshed.data.token)
        const profile = await getProfile()
        setUser(profile.data)
      } catch (error) {
        await logoutSession(INVALID_SESSION_NOTICE, {
          redirectToLogin: true,
        })
        if (error?.status !== 401) {
          console.error('[auth] session refresh failed:', error.message)
        }
      }
    }

    restoreSession().finally(() => setReady(true))
  }, [location.pathname, navigate])

  useEffect(() => {
    setUnauthorizedHandler(() =>
      logoutSession(INVALID_SESSION_NOTICE, { redirectToLogin: true }),
    )

    return () => setUnauthorizedHandler(null)
  }, [logoutSession])

  const login = useCallback(async (email, password) => {
    const res = await loginRequest(email, password)
    tokenStore.set(res.data.token)
    setNotice(null)
    setUser(res.data.user)
    return res.data.user
  }, [])

  const value = useMemo(
    () => ({ user, ready, notice, login, logout }),
    [user, ready, notice, login, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
