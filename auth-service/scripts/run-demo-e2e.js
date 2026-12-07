const assert = require('node:assert/strict')

const origin = 'http://localhost:5173'
const apiUrl = process.env.DEMO_E2E_API_URL || 'http://localhost:8080'
const demoAccounts = [
  {
    name: 'Adull',
    email: 'adull@adulshop.test',
    passwordEnv: 'DEMO_ADULL_PASSWORD',
    role: 'visitor',
  },
  {
    name: 'Ade',
    email: 'ade@adulshop.test',
    passwordEnv: 'DEMO_ADE_PASSWORD',
    role: 'visitor',
  },
  {
    name: 'Shidik',
    email: 'shidik@adulshop.test',
    passwordEnv: 'DEMO_SHIDIK_PASSWORD',
    role: 'visitor',
  },
  {
    name: 'Admin AdulShop',
    email: 'admin@adulshop.test',
    passwordEnv: 'DEMO_ADMIN_PASSWORD',
    role: 'admin',
  },
]
const temporaryImage =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

function assertLocalDemoEnvironment() {
  const hostname = new URL(apiUrl).hostname
  if (
    process.env.DEMO_E2E_ENABLED !== 'true' ||
    !['localhost', '127.0.0.1'].includes(hostname)
  ) {
    throw new Error('Demo E2E requires explicit opt-in and a local Gateway URL.')
  }
}

async function request(path, options = {}) {
  const headers = new Headers(options.headers)
  headers.set('Origin', origin)
  const response = await fetch(`${apiUrl}${path}`, {
    ...options,
    headers,
    signal: AbortSignal.timeout(15000),
  })
  const text = await response.text()
  let body = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    throw new Error(`${options.method || 'GET'} ${path} returned non-JSON.`)
  }
  return { response, body }
}

async function main() {
  assertLocalDemoEnvironment()
  for (const account of demoAccounts) {
    if (!process.env[account.passwordEnv]) {
      throw new Error(`Missing ${account.passwordEnv}.`)
    }
  }

  const sessions = []
  let adminToken = null
  let temporaryProductId = null

  try {
    const unauthenticatedProfile = await request('/auth/me')
    assert.equal(unauthenticatedProfile.response.status, 401)
    console.info('PASS GET /auth/me without token -> 401')

    const productsBefore = await request('/products')
    assert.equal(productsBefore.response.status, 200)
    assert.ok(Array.isArray(productsBefore.body.data))
    const existingProductIds = new Set(
      productsBefore.body.data.map((product) => product.id),
    )

    const reviews = await request('/reviews/product/1')
    assert.equal(reviews.response.status, 200)
    console.info('PASS GET /reviews/product/1 -> 200')

    for (const account of demoAccounts) {
      const login = await request('/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: account.email,
          password: process.env[account.passwordEnv],
        }),
      })
      if (login.response.status === 429) {
        throw new Error(
          `BLOCKED: login rate limit reached for ${account.email}; wait for the 15-minute window.`,
        )
      }
      assert.equal(
        login.response.status,
        200,
        `${account.email} login failed: ${login.body?.message}`,
      )
      assert.equal(login.body.data.user.name, account.name)
      assert.equal(login.body.data.user.role, account.role)
      assert.equal('password_hash' in login.body.data.user, false)
      const token = login.body.data.token
      const cookie = (login.response.headers.get('set-cookie') || '').split(';')[0]
      assert.ok(token)
      assert.match(cookie, /^refresh_token=/)
      const session = { account, token, cookie }
      sessions.push(session)
      if (account.role === 'admin') {
        adminToken = token
      }

      const profile = await request('/auth/me', {
        headers: { Authorization: `Bearer ${token}` },
      })
      assert.equal(profile.response.status, 200)
      assert.equal(profile.body.data.role, account.role)
      console.info(`PASS POST /auth/login ${account.email} -> ${account.role}`)

      const adminUsers = await request('/auth/admin/users', {
        headers: { Authorization: `Bearer ${token}` },
      })
      assert.equal(adminUsers.response.status, account.role === 'admin' ? 200 : 403)

      if (account.role === 'visitor') {
        const forbiddenDelete = await request('/products/1', {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        })
        assert.equal(forbiddenDelete.response.status, 403)

        const cart = await request(
          `/carts/${profile.body.data.legacy_user_id}`,
          { headers: { Authorization: `Bearer ${token}` } },
        )
        assert.equal(cart.response.status, 200)
      }
    }

    const badLogin = await request('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: demoAccounts[0].email,
        password: 'Definitely-Wrong-Demo-Password',
      }),
    })
    assert.equal(badLogin.response.status, 401)
    console.info('PASS POST /auth/login wrong password -> 401')

    const refreshSource = sessions[0]
    const refreshed = await request('/auth/refresh', {
      method: 'POST',
      headers: { Cookie: refreshSource.cookie },
    })
    assert.equal(refreshed.response.status, 200)
    assert.ok(refreshed.body.data.token)
    refreshSource.cookie = (refreshed.response.headers.get('set-cookie') || '')
      .split(';')[0]
    assert.match(refreshSource.cookie, /^refresh_token=/)
    console.info('PASS POST /auth/refresh rotates cookie and access token')

    for (const session of sessions) {
      const tokenParts = session.token.split('.')
      tokenParts[2] =
        (tokenParts[2][0] === 'a' ? 'b' : 'a') + tokenParts[2].slice(1)
      const invalidProfile = await request('/auth/me', {
        headers: { Authorization: `Bearer ${tokenParts.join('.')}` },
      })
      assert.equal(invalidProfile.response.status, 401)
    }
    console.info('PASS modified visitor and admin access tokens -> 401')

    const refreshSourceValue = refreshSource.cookie.split('=')[1]
    const corruptedRefreshValue =
      (refreshSourceValue[0] === 'a' ? 'b' : 'a') +
      refreshSourceValue.slice(1)
    const invalidRefresh = await request('/auth/refresh', {
      method: 'POST',
      headers: { Cookie: `refresh_token=${corruptedRefreshValue}` },
    })
    assert.equal(invalidRefresh.response.status, 401)
    assert.equal(invalidRefresh.body.data, undefined)
    console.info('PASS modified refresh token -> 401 without issuing access token')

    const testProductName = `__demo_delete_test_${Date.now()}`
    const createdProduct = await request('/products', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: testProductName,
        description: 'Temporary product for isolated delete verification.',
        price: 1,
        stock: 0,
        image: temporaryImage,
      }),
    })
    assert.equal(createdProduct.response.status, 201)
    temporaryProductId = createdProduct.body.data.id

    const deletedProduct = await request(`/products/${temporaryProductId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    assert.equal(deletedProduct.response.status, 200)
    temporaryProductId = null

    const productsAfter = await request('/products')
    assert.equal(productsAfter.response.status, 200)
    const remainingProductIds = new Set(
      productsAfter.body.data.map((product) => product.id),
    )
    assert.ok(!remainingProductIds.has(createdProduct.body.data.id))
    assert.ok([...existingProductIds].every((id) => remainingProductIds.has(id)))
    console.info('PASS admin deletes only temporary product; existing products remain')

    const throttleResetLogin = await request('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: demoAccounts[0].email,
        password: process.env[demoAccounts[0].passwordEnv],
      }),
    })
    assert.equal(throttleResetLogin.response.status, 200)
    const throttleSession = {
      account: demoAccounts[0],
      token: throttleResetLogin.body.data.token,
      cookie: (throttleResetLogin.response.headers.get('set-cookie') || '')
        .split(';')[0],
    }
    sessions.push(throttleSession)

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const failedLogin = await request('/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: demoAccounts[0].email,
          password: 'Definitely-Wrong-Demo-Password',
        }),
      })
      assert.equal(failedLogin.response.status, 401)
      if (attempt === 4) {
        assert.equal(failedLogin.body.retry_after_seconds, 30)
      }
    }

    const checksBeforeBlock = await request('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: demoAccounts[0].email,
        password: process.env[demoAccounts[0].passwordEnv],
      }),
    })
    assert.equal(checksBeforeBlock.response.status, 429)
    const emailChangeBypass = await request('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: demoAccounts[1].email,
        password: process.env[demoAccounts[1].passwordEnv],
      }),
    })
    assert.equal(emailChangeBypass.response.status, 429)
    const retryAfterSeconds = Number(
      checksBeforeBlock.response.headers.get('retry-after'),
    )
    assert.ok(retryAfterSeconds > 0 && retryAfterSeconds <= 30)
    console.info('PASS fourth failure starts lock; later and changed-email attempts -> 429')

    await new Promise((resolve) =>
      setTimeout(resolve, retryAfterSeconds * 1000 + 100),
    )
    const recoveredLogin = await request('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: demoAccounts[0].email,
        password: process.env[demoAccounts[0].passwordEnv],
      }),
    })
    assert.equal(recoveredLogin.response.status, 200)
    sessions.push({
      account: demoAccounts[0],
      token: recoveredLogin.body.data.token,
      cookie: (recoveredLogin.response.headers.get('set-cookie') || '')
        .split(';')[0],
    })
    console.info('PASS login works after block expires')
  } finally {
    if (temporaryProductId !== null && adminToken) {
      await request(`/products/${temporaryProductId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      })
    }
    for (const session of sessions) {
      await request('/auth/logout', {
        method: 'POST',
        headers: { Cookie: session.cookie },
      })
    }
  }
}

main().catch((error) => {
  console.error(`[demo-e2e] ${error.message}`)
  process.exitCode = 1
})
