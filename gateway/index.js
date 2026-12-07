const fs = require('node:fs')
const cors = require('cors')
const express = require('express')
const jwt = require('jsonwebtoken')
const { createProxyMiddleware } = require('http-proxy-middleware')

function required(env, name) {
  const value = env[name]?.trim()
  if (!value) {
    throw new Error(`${name} is required.`)
  }
  return value
}

function loadConfig(env = process.env) {
  const port = Number(env.PORT || 8080)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT value: ${env.PORT}`)
  }

  const publicKeyPath = required(env, 'JWT_PUBLIC_KEY_PATH')
  const publicKey = fs.readFileSync(publicKeyPath, 'utf8')
  const issuer = required(env, 'JWT_ISSUER')
  const audience = required(env, 'JWT_AUDIENCE')
  const accessTokenTtlSeconds = Number(env.JWT_ACCESS_TTL_SECONDS || 900)
  if (!Number.isSafeInteger(accessTokenTtlSeconds) || accessTokenTtlSeconds < 1) {
    throw new Error('JWT_ACCESS_TTL_SECONDS must be a positive integer.')
  }
  const allowedOrigins = (env.CORS_ALLOWED_ORIGINS || 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)

  return {
    host: env.HOST || '127.0.0.1',
    port,
    publicKey,
    issuer,
    audience,
    accessTokenTtlSeconds,
    allowedOrigins,
    productUrl:
      env.PRODUCT_URL ||
      env.PRODUCT_SERVICE_URL ||
      'http://localhost:3000',
    cartUrl: env.CART_URL || env.CART_SERVICE_URL || 'http://localhost:3001',
    reviewUrl:
      env.REVIEW_URL ||
      env.REVIEW_SERVICE_URL ||
      'http://localhost:3002',
    orderUrl: `${
      (env.ORDER_URL || env.ORDER_SERVICE_URL || 'http://localhost:8000')
        .replace(/\/+$/, '')
    }/api/v1`,
    authServiceUrl: required(env, 'AUTH_SERVICE_URL'),
  }
}

function apiError(res, status, code, message) {
  return res.status(status).json({ code, message, errors: null })
}

function createProxy(target, pathFilter, rewrite) {
  return createProxyMiddleware({
    target,
    changeOrigin: true,
    pathFilter,
    ...(rewrite ? { pathRewrite: rewrite } : {}),
    on: {
      proxyReq(proxyRequest, request) {
        if (request.body === undefined) {
          return
        }
        const body = JSON.stringify(request.body)
        proxyRequest.setHeader('Content-Type', 'application/json')
        proxyRequest.setHeader('Content-Length', Buffer.byteLength(body))
        proxyRequest.write(body)
      },
      error(error, _request, response) {
        console.error(`[gateway] upstream request failed: ${error.message}`)
        if (!response.headersSent) {
          apiError(response, 502, 'UPSTREAM_UNAVAILABLE', 'Layanan API tidak tersedia.')
        }
      },
    },
  })
}

function createApp(config) {
  const app = express()
  const routes = {
    '/auth': config.authServiceUrl,
    '/products': config.productUrl,
    '/carts': config.cartUrl,
    '/reviews': config.reviewUrl,
    '/orders': config.orderUrl,
  }

  app.disable('x-powered-by')
  app.use(
    cors({
      origin(origin, callback) {
        callback(null, !origin || config.allowedOrigins.includes(origin))
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Accept',
        'Authorization',
        'Content-Type',
        'X-Requested-With',
      ],
      optionsSuccessStatus: 204,
    }),
  )
  app.use(express.json({ limit: '3mb' }))
  app.use((req, res, next) => {
    const startedAt = process.hrtime.bigint()
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6
      console.info(
        `[gateway] ${req.method} ${req.originalUrl} ${res.statusCode} ${durationMs.toFixed(1)}ms`,
      )
    })
    next()
  })

  function authenticate(req, res, next) {
    const authorization = req.get('authorization') || ''
    const match = /^Bearer\s+(.+)$/i.exec(authorization)
    if (!match) {
      return apiError(res, 401, 'UNAUTHENTICATED', 'Token akses diperlukan.')
    }

    try {
      const claims = jwt.verify(match[1], config.publicKey, {
        algorithms: ['RS256'],
        issuer: config.issuer,
        audience: config.audience,
      })
      const nowSeconds = Math.floor(Date.now() / 1000)
      const maxTokenLifetimeSeconds = config.accessTokenTtlSeconds || 900
      if (
        typeof claims.sub !== 'string' ||
        !['visitor', 'admin'].includes(claims.role) ||
        !Number.isSafeInteger(claims.legacy_user_id) ||
        claims.legacy_user_id < 1 ||
        !Number.isSafeInteger(claims.iat) ||
        !Number.isSafeInteger(claims.exp) ||
        claims.iat > nowSeconds ||
        claims.exp <= nowSeconds ||
        claims.exp <= claims.iat ||
        claims.exp - claims.iat > maxTokenLifetimeSeconds
      ) {
        return apiError(res, 401, 'UNAUTHENTICATED', 'Token akses tidak valid.')
      }

      req.auth = {
        userId: claims.sub,
        role: claims.role,
        legacyUserId: claims.legacy_user_id,
      }
      delete req.headers['x-auth-user-id']
      delete req.headers['x-auth-legacy-user-id']
      delete req.headers['x-auth-role']
      req.headers['x-auth-user-id'] = req.auth.userId
      req.headers['x-auth-legacy-user-id'] = String(req.auth.legacyUserId)
      req.headers['x-auth-role'] = req.auth.role
      return next()
    } catch {
      return apiError(res, 401, 'UNAUTHENTICATED', 'Token akses tidak valid.')
    }
  }

  app.get('/', (_req, res) => {
    res.json({
      service: 'AdulShop API Gateway',
      status: 'ok',
      routes: Object.keys(routes),
    })
  })

  app.get('/health', (_req, res) => {
    res.json({ service: 'api-gateway', status: 'ok' })
  })

  app.use((req, res, next) => {
    if (req.method === 'OPTIONS') {
      return next()
    }

    if (req.path.startsWith('/carts')) {
      return authenticate(req, res, () => {
        const userRoute = /^\/carts\/(\d+)$/.exec(req.path)
        if (
          userRoute &&
          ['GET', 'DELETE'].includes(req.method) &&
          Number(userRoute[1]) !== req.auth.legacyUserId
        ) {
          return apiError(
            res,
            403,
            'FORBIDDEN',
            'Kamu tidak boleh mengakses data milik user lain.',
          )
        }
        if (
          req.method === 'POST' &&
          req.path === '/carts' &&
          Number(req.body?.user_id) !== req.auth.legacyUserId
        ) {
          return apiError(
            res,
            403,
            'FORBIDDEN',
            'Kamu tidak boleh mengakses data milik user lain.',
          )
        }
        next()
      })
    }

    if (
      req.path.startsWith('/reviews') &&
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)
    ) {
      return authenticate(req, res, () => {
        if (
          req.method === 'POST' &&
          Number(req.body?.user_id) !== req.auth.legacyUserId
        ) {
          return apiError(
            res,
            403,
            'FORBIDDEN',
            'Kamu tidak boleh mengakses data milik user lain.',
          )
        }
        next()
      })
    }

    if (req.path.startsWith('/orders')) {
      return authenticate(req, res, () => {
        if (
          req.method === 'POST' &&
          req.path === '/orders' &&
          req.body?.user_id !== undefined &&
          Number(req.body?.user_id) !== req.auth.legacyUserId
        ) {
          return apiError(
            res,
            403,
            'FORBIDDEN',
            'Kamu tidak boleh mengakses data milik user lain.',
          )
        }
        if (
          ['PUT', 'PATCH', 'DELETE'].includes(req.method) &&
          req.auth.role !== 'admin'
        ) {
          return apiError(
            res,
            403,
            'FORBIDDEN',
            'Hanya admin yang boleh mengelola pesanan.',
          )
        }
        next()
      })
    }

    if (
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
      (/^\/products(?:\/[^/]+)?$/.test(req.path) ||
        /^\/catalog(?:\/[^/]+)?$/.test(req.path))
    ) {
      return authenticate(req, res, () => {
        if (req.auth.role !== 'admin') {
          return apiError(
            res,
            403,
            'FORBIDDEN',
            'Hanya admin yang boleh melakukan ini.',
          )
        }
        next()
      })
    }

    return next()
  })

  app.use(createProxy(config.authServiceUrl, '/auth'))
  app.use(
    createProxy(config.productUrl, '/catalog', {
      '^/catalog': '/products',
    }),
  )
  for (const [path, target] of Object.entries(routes)) {
    if (path === '/auth') {
      continue
    }
    app.use(createProxy(target, path))
  }

  app.use((req, res) => {
    res.status(404).json({
      code: 'NOT_FOUND',
      error: 'Route not found',
      availableRoutes: Object.keys(routes),
    })
  })

  app.use((error, _req, res, next) => {
    console.error(`[gateway] request error: ${error.message}`)
    if (res.headersSent) {
      next(error)
      return
    }
    if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
      return apiError(res, 400, 'INVALID_JSON', 'Format JSON tidak valid.')
    }
    apiError(res, 500, 'INTERNAL_ERROR', 'Internal Server Error')
  })

  return app
}

if (require.main === module) {
  let config
  try {
    config = loadConfig()
  } catch (error) {
    console.error(`[gateway] configuration error: ${error.message}`)
    process.exitCode = 1
  }

  if (config) {
    const server = createApp(config).listen(config.port, config.host, () => {
      console.info(`[gateway] listening at http://localhost:${config.port}`)
      console.info(
        '[gateway] routes:',
        Object.entries({
          '/auth': config.authServiceUrl,
          '/products': config.productUrl,
          '/carts': config.cartUrl,
          '/reviews': config.reviewUrl,
          '/orders': config.orderUrl,
        })
          .map(([path, target]) => `${path} -> ${target}`)
          .join(', '),
      )
    })

    server.on('error', (error) => {
      if (error.code === 'EADDRINUSE') {
        console.error(`[gateway] port ${config.port} is already in use.`)
      } else {
        console.error(`[gateway] failed to start: ${error.message}`)
      }
      process.exitCode = 1
    })
  }
}

module.exports = { createApp, loadConfig }
