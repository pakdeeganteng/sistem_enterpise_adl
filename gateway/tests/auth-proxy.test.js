const assert = require('node:assert/strict')
const { generateKeyPairSync, randomUUID } = require('node:crypto')
const http = require('node:http')
const test = require('node:test')
const jwt = require('jsonwebtoken')
const { createApp } = require('../index')

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
})
const issuer = 'gateway-test'
const audience = 'gateway-api-test'

function makeToken(role = 'visitor', legacyUserId = 6) {
  return jwt.sign(
    { role, legacy_user_id: legacyUserId },
    privateKey,
    {
      algorithm: 'RS256',
      subject: randomUUID(),
      issuer,
      audience,
      expiresIn: 60,
    },
  )
}

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port))
  })
}

function close(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()))
  })
}

async function startApp(app) {
  const server = http.createServer(app)
  const port = await listen(server)
  return { server, baseUrl: `http://127.0.0.1:${port}` }
}

test('gateway proxies auth body, bearer headers, status, and response headers', async () => {
  const upstream = http.createServer((req, res) => {
    let body = ''
    req.setEncoding('utf8')
    req.on('data', (chunk) => {
      body += chunk
    })
    req.on('end', () => {
      res.writeHead(201, {
        'Content-Type': 'application/json',
        'Set-Cookie': 'refresh_token=opaque; HttpOnly; Path=/auth',
      })
      res.end(
        JSON.stringify({
          path: req.url,
          body: JSON.parse(body || '{}'),
          authorization: req.headers.authorization,
        }),
      )
    })
  })
  const upstreamPort = await listen(upstream)
  const app = createApp({
    allowedOrigins: ['http://localhost:5173'],
    authServiceUrl: `http://127.0.0.1:${upstreamPort}`,
    audience,
    issuer,
    publicKey,
    productUrl: `http://127.0.0.1:${upstreamPort}`,
    cartUrl: `http://127.0.0.1:${upstreamPort}`,
    reviewUrl: `http://127.0.0.1:${upstreamPort}`,
    orderUrl: `http://127.0.0.1:${upstreamPort}/api/v1`,
  })
  const gateway = await startApp(app)

  try {
    const token = makeToken()
    const response = await fetch(`${gateway.baseUrl}/auth/login`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: 'person@example.test',
        password: 'example-password',
      }),
    })
    const body = await response.json()
    assert.equal(response.status, 201)
    assert.equal(body.path, '/auth/login')
    assert.equal(body.body.email, 'person@example.test')
    assert.equal(body.authorization, `Bearer ${token}`)
    assert.match(response.headers.get('set-cookie'), /HttpOnly/)
  } finally {
    await close(gateway.server)
    await close(upstream)
  }
})

test('gateway answers auth login preflight before proxying or authentication', async () => {
  const app = createApp({
    allowedOrigins: [
      'http://localhost:5173',
      'http://127.0.0.1:5173',
    ],
    authServiceUrl: 'http://127.0.0.1:1',
    audience,
    issuer,
    publicKey,
    productUrl: 'http://127.0.0.1:1',
    cartUrl: 'http://127.0.0.1:1',
    reviewUrl: 'http://127.0.0.1:1',
    orderUrl: 'http://127.0.0.1:1/api/v1',
  })
  const gateway = await startApp(app)

  try {
    for (const origin of [
      'http://localhost:5173',
      'http://127.0.0.1:5173',
    ]) {
      const response = await fetch(`${gateway.baseUrl}/auth/login`, {
        method: 'OPTIONS',
        headers: {
          Origin: origin,
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'authorization,content-type',
        },
      })

      assert.equal(response.status, 204)
      assert.equal(response.headers.get('access-control-allow-origin'), origin)
      assert.match(response.headers.get('access-control-allow-methods'), /POST/)
      assert.match(
        response.headers.get('access-control-allow-headers'),
        /Authorization/i,
      )
      assert.match(
        response.headers.get('access-control-allow-headers'),
        /Content-Type/i,
      )
    }
  } finally {
    await close(gateway.server)
  }
})

test('gateway rejects modified JWTs and signed tokens with invalid claims', async () => {
  const app = createApp({
    allowedOrigins: ['http://localhost:5173'],
    authServiceUrl: 'http://127.0.0.1:1',
    audience,
    issuer,
    publicKey,
    productUrl: 'http://127.0.0.1:1',
    cartUrl: 'http://127.0.0.1:1',
    reviewUrl: 'http://127.0.0.1:1',
    orderUrl: 'http://127.0.0.1:1/api/v1',
  })
  const gateway = await startApp(app)

  try {
    const validToken = makeToken()
    const tokenParts = validToken.split('.')
    tokenParts[2] =
      (tokenParts[2][0] === 'a' ? 'b' : 'a') + tokenParts[2].slice(1)

    const invalidTokens = [
      tokenParts.join('.'),
      jwt.sign(
        { role: 'visitor', legacy_user_id: 6 },
        privateKey,
        { algorithm: 'RS256', subject: randomUUID(), issuer, audience },
      ),
      jwt.sign(
        { role: 'unknown', legacy_user_id: 6 },
        privateKey,
        {
          algorithm: 'RS256',
          subject: randomUUID(),
          issuer,
          audience,
          expiresIn: 60,
        },
      ),
      jwt.sign(
        { role: 'visitor', legacy_user_id: 6 },
        privateKey,
        {
          algorithm: 'RS256',
          subject: randomUUID(),
          issuer: 'different-issuer',
          audience,
          expiresIn: 60,
        },
      ),
    ]

    for (const token of invalidTokens) {
      const response = await fetch(`${gateway.baseUrl}/carts/6`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      assert.equal(response.status, 401)
    }
  } finally {
    await close(gateway.server)
  }
})

test('gateway enforces visitor ownership and role-restricted product and order mutations', async () => {
  const forwardedRoles = []
  const forwardedRequests = []
  const upstream = http.createServer((req, res) => {
    let body = ''
    req.setEncoding('utf8')
    req.on('data', (chunk) => {
      body += chunk
    })
    req.on('end', () => {
      forwardedRoles.push(req.headers['x-auth-role'])
      forwardedRequests.push({
        method: req.method,
        path: req.url,
        role: req.headers['x-auth-role'],
        body: body ? JSON.parse(body) : null,
      })
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: true }))
    })
  })
  const upstreamPort = await listen(upstream)
  const app = createApp({
    allowedOrigins: ['http://localhost:5173'],
    authServiceUrl: `http://127.0.0.1:${upstreamPort}`,
    audience,
    issuer,
    publicKey,
    productUrl: `http://127.0.0.1:${upstreamPort}`,
    cartUrl: `http://127.0.0.1:${upstreamPort}`,
    reviewUrl: `http://127.0.0.1:${upstreamPort}`,
    orderUrl: `http://127.0.0.1:${upstreamPort}/api/v1`,
  })
  const gateway = await startApp(app)

  try {
    const missing = await fetch(`${gateway.baseUrl}/carts/6`)
    assert.equal(missing.status, 401)

    const userToken = makeToken()
    const otherCart = await fetch(`${gateway.baseUrl}/carts/5`, {
      headers: { Authorization: `Bearer ${userToken}` },
    })
    assert.equal(otherCart.status, 403)

    const userDelete = await fetch(`${gateway.baseUrl}/products/1`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${userToken}` },
    })
    assert.equal(userDelete.status, 403)

    const adminDelete = await fetch(`${gateway.baseUrl}/products/1`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${makeToken('admin')}` },
    })
    assert.equal(adminDelete.status, 200)

    const visitorProductUpdate = await fetch(`${gateway.baseUrl}/products/1`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${userToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'changed' }),
    })
    assert.equal(visitorProductUpdate.status, 403)

    const unauthenticatedOrderUpdate = await fetch(`${gateway.baseUrl}/orders/1`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'shipped' }),
    })
    assert.equal(unauthenticatedOrderUpdate.status, 401)

    const malformedOrderUpdate = await fetch(`${gateway.baseUrl}/orders/1`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: '{"status":',
    })
    assert.equal(malformedOrderUpdate.status, 400)

    const visitorOrderUpdate = await fetch(`${gateway.baseUrl}/orders/1`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${userToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ status: 'shipped' }),
    })
    assert.equal(visitorOrderUpdate.status, 403)

    const adminOrderUpdate = await fetch(`${gateway.baseUrl}/orders/1`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${makeToken('admin')}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ status: 'shipped' }),
    })
    assert.equal(adminOrderUpdate.status, 200)
    assert.equal(forwardedRoles[forwardedRoles.length - 1], 'admin')
    assert.deepEqual(
      forwardedRequests.filter(
        ({ method, path }) =>
          method === 'PATCH' && path === '/api/v1/orders/1',
      ),
      [
        {
          method: 'PATCH',
          path: '/api/v1/orders/1',
          role: 'admin',
          body: { status: 'shipped' },
        },
      ],
    )
  } finally {
    await close(gateway.server)
    await close(upstream)
  }
})
