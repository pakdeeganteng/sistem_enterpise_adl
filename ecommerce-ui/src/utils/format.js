const rupiahFormatter = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0,
})

export function formatRupiah(value) {
  const amount = Number(value)
  return rupiahFormatter.format(Number.isFinite(amount) ? amount : 0)
}

export function formatReviewDate(value) {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) {
    return 'Tanggal tidak tersedia'
  }

  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'long',
    timeStyle: 'short',
  }).format(date)
}

export function describeError(error) {
  const statusMessages = {
    400: 'Permintaan tidak valid. Periksa kembali data yang dikirim.',
    401: 'Email atau password salah, atau sesi sudah berakhir.',
    403: 'Kamu tidak memiliki izin untuk melakukan tindakan ini.',
    404: 'Endpoint atau data yang diminta tidak ditemukan.',
    429: 'Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.',
    500: 'Terjadi kesalahan pada server. Coba lagi nanti.',
  }
  const rawMessage =
    typeof error === 'string' ? error : error?.message
  const message =
    rawMessage && !/^Request gagal \(\d+\)$/.test(rawMessage)
      ? rawMessage
      : statusMessages[error?.status] || rawMessage || 'Terjadi kesalahan.'
  const validationErrors = error?.errors ?? error?.data?.errors

  if (!validationErrors) {
    return message
  }

  const details = Array.isArray(validationErrors)
    ? validationErrors.flat(Infinity)
    : Object.entries(validationErrors).flatMap(([field, messages]) =>
        (Array.isArray(messages) ? messages : [messages]).map(
          (detail) => `${field}: ${detail}`,
        ),
      )

  return details.length ? `${message}\n${details.join('\n')}` : message
}
