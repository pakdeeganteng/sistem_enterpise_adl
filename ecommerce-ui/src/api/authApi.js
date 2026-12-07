// Client untuk login. Alamatnya sama dengan service lain: gateway.
import { request } from './http.js'
import { API_URL } from './config.js'

// auth: false berarti permintaan ini tidak membawa token, dan 401-nya
// berarti kredensial salah, bukan sesi berakhir.
export const login = (email, password) =>
  request(API_URL, '/auth/login', {
    method: 'POST',
    body: { email, password },
    auth: false,
    credentials: 'include',
  })

export const register = ({ email, name, password, passwordConfirmation }) =>
  request(API_URL, '/auth/register', {
    method: 'POST',
    body: {
      email,
      name,
      password,
      password_confirmation: passwordConfirmation,
    },
    auth: false,
  })

export const getProfile = () => request(API_URL, '/auth/me')

export const getAdminUsers = () => request(API_URL, '/auth/admin/users')

export const setAdminUserStatus = (id, status) =>
  request(API_URL, `/auth/admin/users/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    body: { status },
  })

let refreshRequest = null
export function refreshSession() {
  if (!refreshRequest) {
    refreshRequest = request(API_URL, '/auth/refresh', {
      method: 'POST',
      auth: false,
      credentials: 'include',
    }).finally(() => {
      refreshRequest = null
    })
  }
  return refreshRequest
}

export const logout = () =>
  request(API_URL, '/auth/logout', {
    method: 'POST',
    auth: false,
    credentials: 'include',
  })
