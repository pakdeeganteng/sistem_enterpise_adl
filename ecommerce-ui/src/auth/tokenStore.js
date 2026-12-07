let token = null

export const tokenStore = {
  get: () => token,
  set: (value) => {
    token = value
  },
  clear: () => {
    token = null
  },
}
