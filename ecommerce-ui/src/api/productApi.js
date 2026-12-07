import { request } from './http.js'
import { API_URL } from './config.js'

export function getProducts() {
  return request(`${API_URL}/catalog`)
}

export function getProduct(id) {
  return request(`${API_URL}/products/${encodeURIComponent(id)}`)
}

export const createProduct = (product) =>
  request(`${API_URL}/products`, {
    method: 'POST',
    body: product,
  })

export const updateProduct = (id, product) =>
  request(`${API_URL}/products/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: product,
  })

// Hanya admin yang boleh. Pemeriksaannya dilakukan oleh gateway.
export const deleteProduct = (id) =>
  request(API_URL, `/products/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
