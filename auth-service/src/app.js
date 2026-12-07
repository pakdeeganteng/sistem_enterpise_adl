const argon2 = require('argon2')
const cookieParser = require('cookie-parser')
const { createHash, createHmac, randomBytes, randomUUID } = require('node:crypto')
const express = require('express')
const rateLimit = require('express-rate-limit')
const helmet = require('helmet')
const { z } = require('zod')
const { issueAccessToken, verifyAccessToken } = require('./security/accessToken')

const registerSchema = z.object({
  email: z.string().trim().email().max(254),
  name: z.string().trim().min(1).max(120),
  password: z.string().min(12).max(128),
  password_confirmation: z.string().min(12).max(128).optional(),
}).strict().refine(
  (value) =>
    value.password_confirmation === undefined ||
    value.password_confirmation === value.password,
  {
    message: 'Konfirmasi password tidak cocok.',
    path: ['password_confirmation'],
  },
)

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
})

const MAX_LOGIN_FAILURES = 4

function digest(value) {
  return createHash('sha256').update(value).digest()
}

function loginRateLimitBuckets(email, ip, key) {
  const hash = (scope, value) =>
    createHmac('sha256', key)
      .update(`adulshop-login:${scope}\0${value}`)
      .digest()

  return [
    hash('account-ip', `${email}\0${ip}`),
    hash('account', email),
    hash('ip', ip),
  ]
}

function fieldErrors(error) {
  return error.issues.reduce((errors, issue) => {
    const field = issue.path.join('.') || 'body'
    errors[field] = [...(errors[field] || []), issue.message]
    return errors
  }, {})
}

function handleRequestError(error, _req, res, next) {
  if (res.headersSent) {
    return next(error)
  }

  if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
    return res.status(400).json({
      code: 'INVALID_JSON',
      message: 'Format JSON tidak valid.',
      errors: null,
    })
  }
  console.error('[auth] request failed:', error.message)
  return res.status(500).json({
    code: 'INTERNAL_ERROR',
    message: 'Terjadi kesalahan internal.',
    errors: null,
  })
}

function createApp({ config, repository, passwordHasher = argon2 }) {
  const app = express()
  const cookieOptions = {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: config.cookieSameSite,
    path: '/auth',
  }
  const dummyHash = passwordHasher.hash(randomBytes(32).toString('hex'), {
    type: passwordHasher.argon2id,
    memoryCost: config.argon2MemoryCost,
    timeCost: config.argon2TimeCost,
    parallelism: config.argon2Parallelism,
  })

  app.disable('x-powered-by')
  app.set('trust proxy', 1)
  app.use(helmet())
  app.use(express.json({ limit: '16kb' }))
  app.use(cookieParser())
  app.get('/health', async (_req, res) => {
    try {
      await repository.healthcheck()
      res.json({ service: 'auth-service', status: 'ok' })
    } catch (error) {
      console.error('[auth] health check failed:', error.message)
      res.status(503).json({ message: 'Auth database is unavailable.' })
    }
  })

  const registerLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: config.registerRateLimit,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) =>
      res.status(429).json({
        code: 'RATE_LIMITED',
        message: 'Terlalu banyak permintaan pembuatan akun. Coba lagi nanti.',
        errors: null,
      }),
  })

  function clearRefreshCookie(res) {
    res.clearCookie('refresh_token', cookieOptions)
  }

  function setRefreshCookie(res, token) {
    res.cookie('refresh_token', token, {
      ...cookieOptions,
      maxAge: config.refreshTokenTtlSeconds * 1000,
    })
  }

  function requireAccessToken(req, res, next) {
    const authorization = req.get('authorization') || ''
    const match = /^Bearer\s+(.+)$/i.exec(authorization)
    if (!match) {
      return res.status(401).json({
        code: 'UNAUTHENTICATED',
        message: 'Token akses tidak tersedia atau tidak valid.',
        errors: null,
      })
    }

    try {
      req.auth = verifyAccessToken(match[1], config)
      return next()
    } catch {
      return res.status(401).json({
        code: 'UNAUTHENTICATED',
        message: 'Token akses tidak tersedia atau tidak valid.',
        errors: null,
      })
    }
  }

  function verifyRequestOrigin(req, res) {
    const origin = req.get('origin')
    if (origin && config.allowedOrigins.includes(origin)) {
      return true
    }

    clearRefreshCookie(res)
    res.status(403).json({
      code: 'FORBIDDEN',
      message: 'Origin permintaan tidak diizinkan.',
      errors: null,
    })
    return false
  }

  function issueRefreshToken() {
    return randomBytes(48).toString('base64url')
  }

  function refreshExpiry() {
    return new Date(Date.now() + config.refreshTokenTtlSeconds * 1000)
  }

  async function buildTokenResponse(user, familyId) {
    const refreshToken = issueRefreshToken()
    await repository.createRefreshToken({
      userId: user.id,
      familyId,
      tokenHash: digest(refreshToken),
      expiresAt: refreshExpiry(),
    })
    return {
      token: issueAccessToken(user, config),
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        legacy_user_id: user.legacy_user_id,
      },
    }
  }

  app.post('/auth/register', registerLimiter, async (req, res) => {
    const parsed = registerSchema.safeParse(req.body)
    if (!parsed.success) {
      return res.status(422).json({
        code: 'VALIDATION_ERROR',
        message: 'Data pembuatan akun tidak valid.',
        errors: fieldErrors(parsed.error),
      })
    }

    try {
      const { email, name, password } = parsed.data
      const passwordHash = await passwordHasher.hash(password, {
        type: passwordHasher.argon2id,
        memoryCost: config.argon2MemoryCost,
        timeCost: config.argon2TimeCost,
        parallelism: config.argon2Parallelism,
      })
      const user = await repository.createUser({
        email: email.toLowerCase(),
        name,
        role: 'visitor',
        passwordHash,
      })
      console.info('[auth] visitor account registered.')
      return res.status(201).json({
        data: {
          user: {
            id: user.id,
            email: user.email,
            name: user.name,
            role: user.role,
          },
        },
      })
    } catch (error) {
      if (error.code === '23505') {
        return res.status(409).json({
          code: 'ACCOUNT_CONFLICT',
          message: 'Email sudah terdaftar.',
          errors: null,
        })
      }
      console.error('[auth] visitor registration failed:', error.message)
      return res.status(500).json({
        code: 'INTERNAL_ERROR',
        message: 'Tidak dapat membuat akun saat ini.',
        errors: null,
      })
    }
  })

  app.post('/auth/login', async (req, res) => {
    const parsed = loginSchema.safeParse(req.body)
    if (!parsed.success) {
      return res.status(422).json({
        code: 'VALIDATION_ERROR',
        message: 'Email atau password tidak valid.',
        errors: fieldErrors(parsed.error),
      })
    }

    try {
      const email = parsed.data.email.toLowerCase()
      const ip = req.ip || req.socket.remoteAddress || 'unknown'
      const attempt = await repository.withLoginAttempt({
        bucketHashes: loginRateLimitBuckets(email, ip, config.privateKey),
        maxFailures: MAX_LOGIN_FAILURES,
        windowSeconds: config.loginFailureWindowSeconds,
        blockSeconds: config.loginBlockSeconds,
        authenticate: async (queryable) => {
          const user = await repository.getUserByEmail(email, queryable)
          const passwordHash = user?.password_hash || (await dummyHash)
          const passwordMatches = await passwordHasher
            .verify(passwordHash, parsed.data.password)
            .catch(() => false)
          const authenticated = Boolean(
            user && user.status === 'active' && passwordMatches,
          )
          return {
            authenticated,
            ...(authenticated ? { user } : {}),
          }
        },
      })

      if (attempt.blocked) {
        console.warn('[auth] login attempt rejected by temporary limiter.')
        res.set('Retry-After', String(attempt.retryAfterSeconds))
        return res.status(429).json({
          code: 'LOGIN_RATE_LIMITED',
          message: 'Terlalu banyak percobaan login.',
          retry_after_seconds: attempt.retryAfterSeconds,
          errors: null,
        })
      }

      if (!attempt.authenticated) {
        if (attempt.retryAfterSeconds) {
          console.warn('[auth] login failure threshold reached; temporary block activated.')
          res.set('Retry-After', String(attempt.retryAfterSeconds))
        }
        return res.status(401).json({
          code: 'INVALID_CREDENTIALS',
          message: 'Email atau password tidak valid.',
          ...(attempt.retryAfterSeconds
            ? { retry_after_seconds: attempt.retryAfterSeconds }
            : {}),
          errors: null,
        })
      }

      const issued = await buildTokenResponse(attempt.user, randomUUID())
      setRefreshCookie(res, issued.refreshToken)
      return res.json({
        data: {
          token: issued.token,
          token_type: 'Bearer',
          expires_in: config.accessTokenTtlSeconds,
          user: issued.user,
        },
      })
    } catch (error) {
      console.error('[auth] login failed:', error.message)
      return res.status(500).json({
        code: 'INTERNAL_ERROR',
        message: 'Tidak dapat masuk saat ini.',
        errors: null,
      })
    }
  })

  app.get('/auth/me', requireAccessToken, async (req, res) => {
    try {
      const user = await repository.getUserById(req.auth.userId)
      if (!user) {
        return res.status(401).json({
          code: 'UNAUTHENTICATED',
          message: 'Token akses tidak tersedia atau tidak valid.',
          errors: null,
        })
      }
      return res.json({ data: user })
    } catch (error) {
      console.error('[auth] profile lookup failed:', error.message)
      return res.status(500).json({
        code: 'INTERNAL_ERROR',
        message: 'Tidak dapat memverifikasi sesi saat ini.',
        errors: null,
      })
    }
  })

  function requireAdmin(req, res, next) {
    if (req.auth.role !== 'admin') {
      return res.status(403).json({
        code: 'FORBIDDEN',
        message: 'Akses hanya tersedia untuk admin.',
        errors: null,
      })
    }
    return next()
  }

  app.get('/auth/admin/users', requireAccessToken, requireAdmin, async (_req, res) => {
    try {
      return res.json({ data: await repository.listUsers() })
    } catch (error) {
      console.error('[auth] admin user listing failed:', error.message)
      return res.status(500).json({
        code: 'INTERNAL_ERROR',
        message: 'Tidak dapat memuat daftar pengguna.',
        errors: null,
      })
    }
  })

  app.patch(
    '/auth/admin/users/:id/status',
    requireAccessToken,
    requireAdmin,
    async (req, res) => {
      const id = z.string().uuid().safeParse(req.params.id)
      const parsed = z.object({
        status: z.enum(['active', 'disabled']),
      }).safeParse(req.body)
      if (!id.success || !parsed.success) {
        return res.status(422).json({
          code: 'VALIDATION_ERROR',
          message: 'Status pengguna tidak valid.',
          errors: parsed.success ? { id: ['ID pengguna tidak valid.'] } : fieldErrors(parsed.error),
        })
      }

      try {
        const user = await repository.setUserStatus(
          id.data,
          parsed.data.status,
          req.auth.userId,
        )
        if (!user) {
          return res.status(404).json({
            code: 'NOT_FOUND',
            message: 'Pengguna tidak ditemukan atau tindakan tidak diizinkan.',
            errors: null,
          })
        }
        console.info('[auth] admin changed account status.', {
          actorId: req.auth.userId,
          targetId: user.id,
          status: user.status,
        })
        return res.json({ data: user })
      } catch (error) {
        if (error.code === 'LAST_ACTIVE_ADMIN') {
          return res.status(409).json({
            code: 'LAST_ACTIVE_ADMIN',
            message: 'Admin aktif terakhir tidak dapat dinonaktifkan.',
            errors: null,
          })
        }
        console.error('[auth] admin account status change failed:', error.message)
        return res.status(500).json({
          code: 'INTERNAL_ERROR',
          message: 'Tidak dapat mengubah status pengguna.',
          errors: null,
        })
      }
    },
  )

  app.post('/auth/refresh', async (req, res) => {
    if (!verifyRequestOrigin(req, res)) {
      return
    }
    const oldToken = req.cookies.refresh_token
    if (!oldToken) {
      clearRefreshCookie(res)
      return res.status(401).json({
        code: 'NO_REFRESH_TOKEN',
        message: 'Sesi refresh tidak tersedia atau sudah berakhir.',
        errors: null,
      })
    }

    try {
      const replacementToken = issueRefreshToken()
      const user = await repository.rotateRefreshToken({
        tokenHash: digest(oldToken),
        replacementHash: digest(replacementToken),
        expiresAt: refreshExpiry(),
      })
      if (!user) {
        clearRefreshCookie(res)
        return res.status(401).json({
          code: 'INVALID_REFRESH_TOKEN',
          message: 'Sesi refresh tidak tersedia atau sudah berakhir.',
          errors: null,
        })
      }

      setRefreshCookie(res, replacementToken)
      return res.json({
        data: {
          token: issueAccessToken(user, config),
          token_type: 'Bearer',
          expires_in: config.accessTokenTtlSeconds,
          user,
        },
      })
    } catch (error) {
      console.error('[auth] refresh failed:', error.message)
      clearRefreshCookie(res)
      return res.status(500).json({
        code: 'INTERNAL_ERROR',
        message: 'Tidak dapat memperbarui sesi saat ini.',
        errors: null,
      })
    }
  })

  app.post('/auth/logout', async (req, res) => {
    if (!verifyRequestOrigin(req, res)) {
      return
    }

    try {
      const token = req.cookies.refresh_token
      if (token) {
        await repository.revokeRefreshToken(digest(token))
      }
      clearRefreshCookie(res)
      return res.json({ message: 'Sesi berhasil diakhiri.' })
    } catch (error) {
      console.error('[auth] logout failed:', error.message)
      clearRefreshCookie(res)
      return res.status(500).json({
        code: 'INTERNAL_ERROR',
        message: 'Tidak dapat mencabut sesi server saat ini.',
        errors: null,
      })
    }
  })

  app.use(handleRequestError)

  return app
}

module.exports = { createApp, digest, handleRequestError }
