import { request } from './http.js'
import { API_URL } from './config.js'

export function getOrders() {
  return request(`${API_URL}/orders`)
}

export function getOrder(id) {
  return request(`${API_URL}/orders/${encodeURIComponent(id)}`)
}

export function updateOrder(id, changes) {
  return request(`${API_URL}/orders/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: changes,
  })
}
