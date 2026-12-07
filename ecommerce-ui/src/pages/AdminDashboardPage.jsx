import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getAdminUsers, setAdminUserStatus } from '../api/authApi.js'
import { getOrders, updateOrder } from '../api/orderApi.js'
import { useAuth } from '../auth/AuthContext.js'
import { describeError } from '../utils/format.js'

export default function AdminDashboardPage() {
  const { user } = useAuth()
  const [users, setUsers] = useState([])
  const [orders, setOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const [busyUserId, setBusyUserId] = useState(null)
  const [busyOrderId, setBusyOrderId] = useState(null)
  const [error, setError] = useState(null)

  const loadDashboard = useCallback(async () => {
    setLoading(true)
    setError(null)
    const [userResult, orderResult] = await Promise.allSettled([
      getAdminUsers(),
      getOrders(),
    ])
    if (userResult.status === 'fulfilled') {
      setUsers(userResult.value.data || [])
    } else {
      setError(userResult.reason)
    }
    if (orderResult.status === 'fulfilled') {
      setOrders(orderResult.value.data || [])
    } else if (userResult.status === 'fulfilled') {
      setError(orderResult.reason)
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    loadDashboard()
  }, [loadDashboard])

  async function handleStatusChange(target) {
    const status = target.status === 'active' ? 'disabled' : 'active'
    setBusyUserId(target.id)
    setError(null)
    try {
      await setAdminUserStatus(target.id, status)
      await loadDashboard()
    } catch (requestError) {
      setError(requestError)
    } finally {
      setBusyUserId(null)
    }
  }

  async function handleOrderStatusChange(order, status) {
    setBusyOrderId(order.id)
    setError(null)
    try {
      await updateOrder(order.id, { status })
      await loadDashboard()
    } catch (requestError) {
      setError(requestError)
    } finally {
      setBusyOrderId(null)
    }
  }

  const activeAdmins = users.filter(
    (account) => account.role === 'admin' && account.status === 'active',
  ).length

  return (
    <main className="page">
      <header className="page-header">
        <p className="eyebrow">Dashboard admin</p>
        <h1>Selamat datang, {user.name}</h1>
        <p>Akses administratif diverifikasi oleh Auth Service dan API Gateway.</p>
      </header>
      <p>
        <Link className="button button--primary" to="/admin/products">Kelola katalog produk</Link>
      </p>
      {error && <p className="login-alert login-alert--error" role="alert">{describeError(error)}</p>}
      {loading && <p role="status">Memuat data admin...</p>}

      <section aria-labelledby="admin-users-title">
        <h2 id="admin-users-title">Pengguna</h2>
        {!loading && (
          <ul className="dashboard-list">
            {users.map((account) => {
              const isSelf = account.id === user.id
              const lastActiveAdmin =
                account.role === 'admin' &&
                account.status === 'active' &&
                activeAdmins <= 1
              return (
                <li key={account.id}>
                  <span>
                    <strong>{account.name}</strong> · {account.email} · {account.role} · {account.status}
                  </span>
                  <button
                    className="button button--secondary"
                    type="button"
                    disabled={isSelf || lastActiveAdmin || busyUserId === account.id}
                    onClick={() => handleStatusChange(account)}
                  >
                    {busyUserId === account.id
                      ? 'Menyimpan...'
                      : account.status === 'active'
                        ? 'Nonaktifkan'
                        : 'Aktifkan'}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="admin-orders-title">
        <h2 id="admin-orders-title">Pesanan terbaru</h2>
        {!loading && orders.length === 0 && <p>Tidak ada pesanan.</p>}
        {orders.length > 0 && (
          <ul className="dashboard-list">
            {orders.map((order) => (
              <li key={order.id}>
                <span>
                  <strong>Pesanan #{order.id}</strong> · pengguna {order.user_id} · {order.status}
                </span>
                <select
                  aria-label={`Status pesanan ${order.id}`}
                  value={order.status}
                  disabled={busyOrderId === order.id}
                  onChange={(event) => handleOrderStatusChange(order, event.target.value)}
                >
                  {['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'].map((status) => (
                    <option value={status} key={status}>{status}</option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  )
}
