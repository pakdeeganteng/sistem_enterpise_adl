import { request } from './http.js'
import { API_URL } from './config.js'

export function getProductReviews(productId) {
  return request(
    `${API_URL}/reviews/product/${encodeURIComponent(productId)}`,
  )
}

export function createReview({ productId, userId, rating, comment }) {
  return request(`${API_URL}/reviews`, {
    method: 'POST',
    body: {
      product_id: productId,
      user_id: userId,
      rating,
      comment,
    },
  })
}

export const deleteReview = (id) =>
  request(`${API_URL}/reviews/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
