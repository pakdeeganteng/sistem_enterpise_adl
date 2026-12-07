import { useEffect, useState } from 'react'
import { Link, Route, Routes, useLocation } from 'react-router-dom'
import { useAuth } from './auth/AuthContext.js'
import Navbar from './components/Navbar.jsx'
import RequireAuth from './components/RequireAuth.jsx'
import CartPage from './pages/CartPage.jsx'
import AccessDeniedPage from './pages/AccessDeniedPage.jsx'
import AdminDashboardPage from './pages/AdminDashboardPage.jsx'
import AdminProductsPage from './pages/AdminProductsPage.jsx'
import CheckoutPreviewPage from './pages/CheckoutPreviewPage.jsx'
import LoginPage from './pages/LoginPage.jsx'
import NotFoundPage from './pages/NotFoundPage.jsx'
import PaymentPreviewPage from './pages/PaymentPreviewPage.jsx'
import ProductDetailPage from './pages/ProductDetailPage.jsx'
import ProductListPage from './pages/ProductListPage.jsx'
import RegisterPage from './pages/RegisterPage.jsx'
import RequireRole from './components/RequireRole.jsx'
import VisitorDashboardPage from './pages/VisitorDashboardPage.jsx'
import PublicAccessDemoPage from './pages/PublicAccessDemoPage.jsx'

function ScrollToHash() {
  const { hash, pathname } = useLocation()

  useEffect(() => {
    if (!hash) {
      return
    }

    document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView({
      block: 'start',
    })
  }, [hash, pathname])

  return null
}

function App() {
  const { user } = useAuth()
  const userId = user?.legacy_user_id
  const [searchQuery, setSearchQuery] = useState('')

  return (
    <div className="app-shell">
      <Navbar searchQuery={searchQuery} onSearchChange={setSearchQuery} />
      <ScrollToHash />
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/login/visitor" element={<LoginPage requiredRole="visitor" />} />
        <Route path="/login/admin" element={<LoginPage requiredRole="admin" />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/testing/public-access" element={<PublicAccessDemoPage />} />
        <Route path="/access-denied" element={<AccessDeniedPage />} />
        <Route
          path="/dashboard"
          element={
            <RequireRole role="visitor">
              <VisitorDashboardPage />
            </RequireRole>
          }
        />
        <Route
          path="/admin"
          element={
            <RequireRole role="admin">
              <AdminDashboardPage />
            </RequireRole>
          }
        />
        <Route
          path="/admin/products"
          element={
            <RequireRole role="admin">
              <AdminProductsPage />
            </RequireRole>
          }
        />
        <Route
          path="/"
          element={
            <ProductListPage
              searchQuery={searchQuery}
              userId={userId}
              isCatalogPage={false}
            />
          }
        />
        <Route
          path="/shop"
          element={
            <ProductListPage
              searchQuery={searchQuery}
              userId={userId}
              isCatalogPage
            />
          }
        />
        <Route
          path="/products/:id"
          element={<ProductDetailPage />}
        />
        <Route
          path="/cart"
          element={
            <RequireAuth>
              <CartPage />
            </RequireAuth>
          }
        />
        <Route
          path="/checkout"
          element={
            <RequireAuth>
              <CheckoutPreviewPage userId={userId} />
            </RequireAuth>
          }
        />
        <Route
          path="/payment"
          element={
            <RequireAuth>
              <PaymentPreviewPage userId={userId} />
            </RequireAuth>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      <footer className="site-footer">
        <div className="site-footer__inner">
          <Link className="site-footer__brand" to="/">
            Adul<span>Shop</span>
          </Link>
          <p>Jelajahi katalog elektronik dan aksesori yang tersedia.</p>
          <nav aria-label="Navigasi footer">
            <Link to="/">Beranda</Link>
            <Link to="/shop">Shop</Link>
            <Link to="/cart">Keranjang</Link>
          </nav>
          <small>
            Foto produk dapat berupa referensi kategori. Harga dan stok mengikuti
            data katalog. © {new Date().getFullYear()} ADUL SHOP
          </small>
        </div>
      </footer>
    </div>
  )
}

export default App
