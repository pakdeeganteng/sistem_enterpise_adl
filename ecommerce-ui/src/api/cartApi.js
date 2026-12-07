import { request } from './http.js'
import { API_URL } from './config.js'

export function getCart(userId) {
  return request(`${API_URL}/carts/${encodeURIComponent(userId)}`)
}

export function addToCart(userId, productId, quantity) {
  return request(`${API_URL}/carts`, {
    method: 'POST',
    body: {
      user_id: userId,
      product_id: productId,
      quantity,
    },
  })
}

export function updateCartItem(itemId, quantity) {
  return request(`${API_URL}/carts/items/${encodeURIComponent(itemId)}`, {
    method: 'PUT',
    body: { quantity },
  })
}

export function removeCartItem(itemId) {
  return request(`${API_URL}/carts/items/${encodeURIComponent(itemId)}`, {
    method: 'DELETE',
  })
}

export function clearCart(userId) {
  return request(`${API_URL}/carts/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  })
}
