import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  createProduct,
  deleteProduct,
  getProducts,
  updateProduct,
} from '../api/productApi.js'
import { describeError, formatRupiah } from '../utils/format.js'

const emptyForm = {
  name: '',
  description: '',
  price: '',
  stock: '',
  image: '',
}

function readImage(file) {
  return new Promise((resolve, reject) => {
    if (file.size > 2 * 1024 * 1024) {
      reject(new Error('Ukuran gambar maksimal 2 MB.'))
      return
    }

    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('File gambar tidak dapat dibaca.'))
        return
      }
      resolve(reader.result)
    }
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'))
    reader.readAsDataURL(file)
  })
}

export default function AdminProductsPage() {
  const [products, setProducts] = useState([])
  const [form, setForm] = useState(emptyForm)
  const [imageFile, setImageFile] = useState(null)
  const [editingId, setEditingId] = useState(null)
  const [deletingProductId, setDeletingProductId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)
  const [message, setMessage] = useState('')

  const loadProducts = useCallback(async () => {
    setLoading(true)
    try {
      const response = await getProducts()
      setProducts(response.data || [])
      setError(null)
    } catch (requestError) {
      setError(requestError)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadProducts()
  }, [loadProducts])

  function startEditing(product) {
    setEditingId(product.id)
    setForm({
      name: product.name || '',
      description: product.description || '',
      price: String(product.price ?? ''),
      stock: String(product.stock ?? ''),
      image: product.image || '',
    })
    setImageFile(null)
    setMessage('')
    setError(null)
  }

  function resetForm() {
    setEditingId(null)
    setForm(emptyForm)
    setImageFile(null)
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setSubmitting(true)
    setError(null)
    setMessage('')
    try {
      const image = imageFile ? await readImage(imageFile) : form.image
      if (!image) {
        throw new Error('Pilih file gambar produk.')
      }
      const product = {
        name: form.name.trim(),
        description: form.description.trim(),
        price: Number(form.price),
        stock: Number(form.stock),
        image,
      }
      if (!product.name || !Number.isFinite(product.price) || product.price < 0) {
        throw new Error('Nama dan harga produk tidak valid.')
      }
      if (!Number.isInteger(product.stock) || product.stock < 0) {
        throw new Error('Stok harus berupa bilangan bulat nol atau lebih.')
      }

      if (editingId === null) {
        await createProduct(product)
        setMessage('Produk berhasil ditambahkan.')
      } else {
        await updateProduct(editingId, product)
        setMessage('Produk berhasil diperbarui.')
      }
      resetForm()
      await loadProducts()
    } catch (requestError) {
      setError(requestError)
    } finally {
      setSubmitting(false)
    }
  }

  async function handleDelete(product) {
    const confirmed = window.confirm(
      `Hapus produk "${product.name}" (ID ${product.id})?`,
    )
    if (!confirmed) {
      return
    }

    setDeletingProductId(product.id)
    setError(null)
    setMessage('')
    try {
      await deleteProduct(product.id)
      setProducts((current) =>
        current.filter((item) => item.id !== product.id),
      )
      setMessage(`Produk "${product.name}" berhasil dihapus.`)
    } catch (requestError) {
      setError(requestError)
    } finally {
      setDeletingProductId(null)
    }
  }

  return (
    <main className="page">
      <nav className="breadcrumbs" aria-label="Breadcrumb">
        <Link to="/admin">Dashboard admin</Link>
        <span aria-hidden="true">/</span>
        <span>Kelola produk</span>
      </nav>
      <header className="page-header">
        <p className="eyebrow">Area admin</p>
        <h1>Kelola produk</h1>
        <p>Perubahan produk hanya diterima Gateway dari akun admin.</p>
      </header>

      <section className="login-card admin-product-form" aria-labelledby="product-form-title">
        <h2 id="product-form-title">
          {editingId === null ? 'Tambah produk' : `Ubah produk #${editingId}`}
        </h2>
        <form className="login-form" onSubmit={handleSubmit}>
          <label className="login-form__field">
            Nama produk
            <input
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
              maxLength={150}
              required
            />
          </label>
          <label className="login-form__field">
            Deskripsi
            <textarea
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
              rows={3}
            />
          </label>
          <label className="login-form__field">
            Harga (IDR)
            <input
              type="number"
              min="0"
              step="0.01"
              value={form.price}
              onChange={(event) => setForm({ ...form, price: event.target.value })}
              required
            />
          </label>
          <label className="login-form__field">
            Stok
            <input
              type="number"
              min="0"
              step="1"
              value={form.stock}
              onChange={(event) => setForm({ ...form, stock: event.target.value })}
              required
            />
          </label>
          <label className="login-form__field">
            Gambar {editingId !== null && '(kosongkan untuk mempertahankan gambar saat ini)'}
            <input
              type="file"
              accept="image/*"
              onChange={(event) => setImageFile(event.target.files?.[0] || null)}
            />
          </label>
          {error && <p className="login-alert login-alert--error" role="alert">{describeError(error)}</p>}
          {message && <p className="login-alert login-alert--info" role="status">{message}</p>}
          <div className="dashboard-actions">
            <button className="button button--primary" type="submit" disabled={submitting}>
              {submitting ? 'Menyimpan...' : editingId === null ? 'Tambah produk' : 'Simpan perubahan'}
            </button>
            {editingId !== null && (
              <button className="button button--secondary" type="button" onClick={resetForm}>
                Batal
              </button>
            )}
          </div>
        </form>
      </section>

      <section aria-labelledby="admin-product-list-title">
        <h2 id="admin-product-list-title">Katalog</h2>
        {loading && <p role="status">Memuat produk...</p>}
        {!loading && products.length === 0 && <p>Tidak ada produk.</p>}
        {products.length > 0 && (
          <ul className="dashboard-list">
            {products.map((product) => (
              <li key={product.id}>
                <span>
                  <strong>{product.name}</strong> · {formatRupiah(product.price)} · stok {product.stock}
                </span>
                <button
                  className="button button--secondary"
                  type="button"
                  onClick={() => startEditing(product)}
                >
                  Ubah
                </button>
                <button
                  className="button button--secondary"
                  type="button"
                  onClick={() => handleDelete(product)}
                  disabled={deletingProductId !== null}
                >
                  {deletingProductId === product.id ? 'Menghapus...' : 'Hapus'}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  )
}
