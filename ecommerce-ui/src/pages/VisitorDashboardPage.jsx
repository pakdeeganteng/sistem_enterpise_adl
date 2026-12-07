import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getOrders } from '../api/orderApi.js'
import { useAuth } from '../auth/AuthContext.js'
import { describeError } from '../utils/format.js'

export default function VisitorDashboardPage() {
  const { user } = useAuth()
  const [orders, setOrders] = useState([])
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    getOrders()
      .then((response) => {
        if (active) setOrders(response.data || [])
      })
      .catch((requestError) => {
        if (active) setError(requestError)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  return (
    <main className="page">
      <header className="page-header">
        <p className="eyebrow">Dashboard pengunjung</p>
        <h1>Halo, {user.name}</h1>
        <p>Kelola keranjang dan lihat pesanan milik akunmu.</p>
      </header>
      <p className="dashboard-actions">
        <Link className="button button--primary" to="/shop">Jelajahi produk</Link>
        {' '}
        <Link className="button button--secondary" to="/cart">Buka keranjang</Link>
      </p>
      <section aria-labelledby="visitor-orders-title">
        <h2 id="visitor-orders-title">Pesanan saya</h2>
        {loading && <p role="status">Memuat pesanan...</p>}
        {error && <p className="login-alert login-alert--error" role="alert">{describeError(error)}</p>}
        {!loading && !error && orders.length === 0 && <p>Belum ada pesanan.</p>}
        {orders.length > 0 && (
          <ul className="dashboard-list">
            {orders.map((order) => (
              <li key={order.id}>
                <strong>Pesanan #{order.id}</strong>
                <span>Status: {order.status || 'tidak tersedia'}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  )
}
