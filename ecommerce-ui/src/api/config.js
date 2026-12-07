const configuredApiUrl = import.meta.env.VITE_API_URL?.trim()

if (!configuredApiUrl) {
  throw new Error('VITE_API_URL harus dikonfigurasi untuk frontend.')
}

export const API_URL = configuredApiUrl.replace(/\/+$/, '')
