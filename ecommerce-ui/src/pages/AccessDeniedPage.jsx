import { Link } from 'react-router-dom'

export default function AccessDeniedPage() {
  return (
    <main className="page">
      <section className="login-card">
        <p className="eyebrow">Akses ditolak</p>
        <h1>Halaman ini tidak tersedia untuk akunmu</h1>
        <p>Peran akun ditentukan oleh server dan tidak dapat diubah dari browser.</p>
        <Link className="button button--primary" to="/">
          Kembali ke toko
        </Link>
      </section>
    </main>
  )
}
