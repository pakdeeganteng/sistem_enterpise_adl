const fs = require('node:fs')
const path = require('node:path')
const { createPublicKey } = require('node:crypto')

function required(env, name) {
  const value = env[name]?.trim()
  if (!value) {
    throw new Error(`${name} is required.`)
  }
  return value
}

function positiveInteger(value, name) {
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new Error(`${name} must be a positive integer.`)
  }
  return parsed
}

function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development'
  const databaseUrl = required(env, 'AUTH_DATABASE_URL')
  let parsedDatabaseUrl

  try {
    parsedDatabaseUrl = new URL(databaseUrl)
  } catch {
    throw new Error('AUTH_DATABASE_URL must be a valid PostgreSQL URL.')
  }

  if (
    !['postgres:', 'postgresql:'].includes(parsedDatabaseUrl.protocol) ||
    !parsedDatabaseUrl.hostname ||
    decodeURIComponent(parsedDatabaseUrl.pathname.slice(1)) !== 'auth_db'
  ) {
    throw new Error(
      'AUTH_DATABASE_URL must identify the isolated auth_db database.',
    )
  }

  const privateKeyPath = path.resolve(required(env, 'JWT_PRIVATE_KEY_PATH'))
  const publicKeyPath = path.resolve(required(env, 'JWT_PUBLIC_KEY_PATH'))
  const privateKey = fs.readFileSync(privateKeyPath, 'utf8')
  const publicKey = fs.readFileSync(publicKeyPath, 'utf8')
  const derivedPublicKey = createPublicKey(privateKey).export({
    format: 'pem',
    type: 'spki',
  })
  const configuredPublicKey = createPublicKey(publicKey).export({
    format: 'pem',
    type: 'spki',
  })

  if (derivedPublicKey !== configuredPublicKey) {
    throw new Error('JWT public and private keys do not match.')
  }

  const accessTokenTtlSeconds = positiveInteger(
    env.JWT_ACCESS_TTL_SECONDS || '900',
    'JWT_ACCESS_TTL_SECONDS',
  )
  if (accessTokenTtlSeconds !== 900) {
    throw new Error('JWT_ACCESS_TTL_SECONDS must be 900 seconds.')
  }

  const refreshTokenTtlSeconds = positiveInteger(
    env.REFRESH_TOKEN_TTL_SECONDS || '2592000',
    'REFRESH_TOKEN_TTL_SECONDS',
  )
  const legacyUserIdStart = positiveInteger(
    env.AUTH_LEGACY_USER_ID_START || '6',
    'AUTH_LEGACY_USER_ID_START',
  )

  return {
    nodeEnv,
    port: positiveInteger(env.PORT || '4000', 'PORT'),
    databaseUrl,
    privateKey,
    publicKey,
    issuer: required(env, 'JWT_ISSUER'),
    audience: required(env, 'JWT_AUDIENCE'),
    accessTokenTtlSeconds,
    refreshTokenTtlSeconds,
    legacyUserIdStart,
    cookieSecure: nodeEnv === 'production',
    cookieSameSite: env.AUTH_COOKIE_SAMESITE || 'lax',
    allowedOrigins: (env.CORS_ALLOWED_ORIGINS || 'http://localhost:5173')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    loginFailureWindowSeconds: positiveInteger(
      env.AUTH_LOGIN_FAILURE_WINDOW_SECONDS || '900',
      'AUTH_LOGIN_FAILURE_WINDOW_SECONDS',
    ),
    loginBlockSeconds: positiveInteger(
      env.AUTH_LOGIN_BLOCK_SECONDS || '30',
      'AUTH_LOGIN_BLOCK_SECONDS',
    ),
    registerRateLimit: positiveInteger(
      env.AUTH_REGISTER_RATE_LIMIT || '5',
      'AUTH_REGISTER_RATE_LIMIT',
    ),
    argon2MemoryCost: positiveInteger(
      env.ARGON2_MEMORY_COST_KIB || '65536',
      'ARGON2_MEMORY_COST_KIB',
    ),
    argon2TimeCost: positiveInteger(
      env.ARGON2_TIME_COST || '3',
      'ARGON2_TIME_COST',
    ),
    argon2Parallelism: positiveInteger(
      env.ARGON2_PARALLELISM || '1',
      'ARGON2_PARALLELISM',
    ),
  }
}

module.exports = { loadConfig }
