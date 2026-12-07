const assert = require('node:assert/strict')
const { generateKeyPairSync, randomUUID } = require('node:crypto')
const test = require('node:test')
const request = require('supertest')
const jwt = require('jsonwebtoken')
const { createApp, digest, handleRequestError } = require('../src/app')
const { verifyAccessToken } = require('../src/security/accessToken')
const { provisionAdmin } = require('../src/adminProvisioning')

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
})

test('inactive users cannot log in', async () => {
  const { app, account } = await createTestApp()
  account.status = 'disabled'
  const response = await request(app)
    .post('/auth/login')
    .send({ email: account.email, password: 'correct-horse-battery' })
  assert.equal(response.status, 401)
  assert.equal(response.body.code, 'INVALID_CREDENTIALS')
})
const config = {
  allowedOrigins: ['http://localhost:5173'],
  argon2MemoryCost: 8192,
  argon2Parallelism: 1,
  argon2TimeCost: 1,
  audience: 'auth-api-test',
  cookieSameSite: 'lax',
  cookieSecure: false,
  issuer: 'auth-service-test',
  loginFailureWindowSeconds: 900,
  loginBlockSeconds: 30,
  privateKey,
  publicKey,
  refreshTokenTtlSeconds: 3600,
  accessTokenTtlSeconds: 900,
  registerRateLimit: 100,
}

test('error handler does not send a second response after headers are sent', () => {
  const error = new Error('response already started')
  let forwardedError
  const response = {
    headersSent: true,
    status() {
      assert.fail('must not set another response status')
    },
    json() {
      assert.fail('must not send another response body')
    },
  }

  handleRequestError(error, {}, response, (forwarded) => {
    forwardedError = forwarded
  })

  assert.equal(forwardedError, error)
})

function createRepository() {
  const users = new Map()
  const refreshTokens = new Map()
  const loginAttempts = new Map()
  let loginLimitNow = Date.now()
  return {
    users,
    refreshTokens,
    loginAttemptChecks: 0,
    advanceLoginRateLimitClock(seconds) {
      loginLimitNow += seconds * 1000
    },
    async healthcheck() {},
    async getUserByEmail(email) {
      return [...users.values()].find((user) => user.email === email) || null
    },
    async getUserById(id) {
      const user = users.get(id)
      if (!user) return null
      return {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        legacy_user_id: user.legacy_user_id,
      }
    },
    async listUsers() {
      return [...users.values()].map(({ password_hash, ...user }) => user)
    },
    async withLoginAttempt({
      bucketHashes,
      maxFailures,
      windowSeconds,
      blockSeconds,
      authenticate,
    }) {
      const keys = bucketHashes.map((hash) => hash.toString('hex'))
      const states = keys.map((key) => {
        let state = loginAttempts.get(key)
        if (!state) {
          state = { failures: 0, windowStartedAt: loginLimitNow, blockedUntil: 0 }
          loginAttempts.set(key, state)
        }
        if (
          loginLimitNow - state.windowStartedAt >= windowSeconds * 1000 ||
          (state.blockedUntil && state.blockedUntil <= loginLimitNow)
        ) {
          state.failures = 0
          state.windowStartedAt = loginLimitNow
          state.blockedUntil = 0
        }
        return state
      })
      const activeBlocks = states.filter(
        (state) => state.blockedUntil > loginLimitNow,
      )
      if (activeBlocks.length > 0) {
        return {
          blocked: true,
          retryAfterSeconds: Math.max(
            ...activeBlocks.map((state) =>
              Math.ceil((state.blockedUntil - loginLimitNow) / 1000),
            ),
          ),
        }
      }

      this.loginAttemptChecks += 1
      const result = await authenticate(null)
      if (result.authenticated) {
        for (const state of states) {
          state.failures = 0
          state.windowStartedAt = loginLimitNow
          state.blockedUntil = 0
        }
        return { ...result, blocked: false }
      }

      let retryAfterSeconds = 0
      for (const state of states) {
        state.failures += 1
        if (state.failures >= maxFailures) {
          state.blockedUntil = loginLimitNow + blockSeconds * 1000
          retryAfterSeconds = blockSeconds
        }
      }
      return {
        ...result,
        blocked: false,
        ...(retryAfterSeconds > 0 ? { retryAfterSeconds } : {}),
      }
    },
    async setUserStatus(id, status, actorId) {
      const user = users.get(id)
      if (!user || id === actorId) return null
      user.status = status
      return { id: user.id, email: user.email, role: user.role, status }
    },
    async createUser({ email, name, passwordHash, role, legacyUserId }) {
      if ([...users.values()].some((user) => user.email === email)) {
        const error = new Error('duplicate')
        error.code = '23505'
        throw error
      }
      const user = {
        id: randomUUID(),
        email,
        name,
        role,
        legacy_user_id: legacyUserId || users.size + 6,
        password_hash: passwordHash,
        status: 'active',
      }
      users.set(user.id, user)
      return {
        id: user.id,
        email,
        name,
        role,
        legacy_user_id: user.legacy_user_id,
      }
    },
    async createRefreshToken({ userId, familyId, tokenHash, expiresAt }) {
      refreshTokens.set(tokenHash.toString('hex'), {
        userId,
        familyId,
        expiresAt,
        revoked: false,
      })
    },
    async rotateRefreshToken({ tokenHash, replacementHash, expiresAt }) {
      const previous = refreshTokens.get(tokenHash.toString('hex'))
      if (!previous) {
        return null
      }
      if (previous.revoked) {
        for (const token of refreshTokens.values()) {
          if (token.familyId === previous.familyId) token.revoked = true
        }
        return null
      }
      if (previous.expiresAt <= new Date()) return null
      previous.revoked = true
      const user = users.get(previous.userId)
      if (!user || user.status !== 'active') {
        return null
      }
      refreshTokens.set(replacementHash.toString('hex'), {
        userId: user.id,
        familyId: previous.familyId,
        expiresAt,
        revoked: false,
      })
      return {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        legacy_user_id: user.legacy_user_id,
      }
    },
    async revokeRefreshToken(tokenHash) {
      const stored = refreshTokens.get(tokenHash.toString('hex'))
      if (!stored) return false
      stored.revoked = true
      return true
    },
  }
}

async function createTestApp(role = 'visitor') {
  const repository = createRepository()
  const argon2 = require('argon2')
  const passwordHash = await argon2.hash('correct-horse-battery', {
    type: argon2.argon2id,
    memoryCost: config.argon2MemoryCost,
    timeCost: config.argon2TimeCost,
    parallelism: config.argon2Parallelism,
  })
  const account = {
    id: randomUUID(),
    email: 'person@example.test',
    name: 'Test Person',
    role,
    legacy_user_id: 6,
    password_hash: passwordHash,
    status: 'active',
  }
  repository.users.set(account.id, account)
  return {
    app: createApp({ config, repository }),
    repository,
    account,
  }
}

test('login rejects invalid credentials and returns a short-lived access token on success', async () => {
  const { app, account } = await createTestApp()
  const rejected = await request(app)
    .post('/auth/login')
    .send({ email: account.email, password: 'wrong-password' })
  assert.equal(rejected.status, 401)
  assert.equal(rejected.body.code, 'INVALID_CREDENTIALS')

  const response = await request(app)
    .post('/auth/login')
    .send({ email: account.email, password: 'correct-horse-battery' })
  assert.equal(response.status, 200)
  assert.equal(response.body.data.expires_in, 900)
  assert.equal(response.body.data.user.id, account.id)
  assert.equal(response.body.data.user.role, account.role)
  assert.equal('password_hash' in response.body.data.user, false)
  assert.equal('status' in response.body.data.user, false)
  assert.match(response.headers['set-cookie'][0], /HttpOnly/)
  const claims = verifyAccessToken(response.body.data.token, config)
  assert.equal(claims.userId, account.id)
  assert.equal(claims.legacyUserId, 6)
})

test('login blocks after four failed attempts, does not verify blocked attempts, and resets after success', async () => {
  const { app, account, repository } = await createTestApp()

  for (let attempt = 1; attempt <= 4; attempt += 1) {
    const response = await request(app)
      .post('/auth/login')
      .send({ email: account.email, password: 'wrong-password' })
    assert.equal(response.status, 401)
    if (attempt === 4) {
      assert.equal(response.body.retry_after_seconds, 30)
      assert.equal(response.headers['retry-after'], '30')
    }
  }

  const checksBeforeBlock = repository.loginAttemptChecks
  for (const email of [account.email.toUpperCase(), 'another@example.test']) {
    const blocked = await request(app)
      .post('/auth/login')
      .send({ email, password: 'wrong-password' })
    assert.equal(blocked.status, 429)
    assert.equal(blocked.body.retry_after_seconds, 30)
    assert.equal(blocked.headers['retry-after'], '30')
  }
  assert.equal(repository.loginAttemptChecks, checksBeforeBlock)

  repository.advanceLoginRateLimitClock(30)
  const recoveredLogin = await request(app)
    .post('/auth/login')
    .send({ email: account.email, password: 'correct-horse-battery' })
  assert.equal(recoveredLogin.status, 200)

  for (let attempt = 1; attempt <= 4; attempt += 1) {
    const response = await request(app)
      .post('/auth/login')
      .send({ email: account.email, password: 'wrong-password' })
    assert.equal(response.status, 401)
  }
})

test('public registration creates visitor accounts with normalized unique emails and Argon2id hashes', async () => {
  const { app, repository } = await createTestApp()
  const response = await request(app)
    .post('/auth/register')
    .send({
      email: ' NEW@example.test ',
      name: 'New Visitor',
      password: 'a-long-enough-password',
      password_confirmation: 'a-long-enough-password',
    })
  assert.equal(response.status, 201)
  assert.equal(response.body.data.user.role, 'visitor')
  assert.equal(response.body.data.user.email, 'new@example.test')
  assert.equal('password_hash' in response.body.data.user, false)
  const user = await repository.getUserByEmail('new@example.test')
  assert.notEqual(user.password_hash, 'a-long-enough-password')
  assert.equal(
    await require('argon2').verify(user.password_hash, 'a-long-enough-password'),
    true,
  )

  const duplicate = await request(app)
    .post('/auth/register')
    .send({
      email: 'NEW@example.test',
      name: 'Another Visitor',
      password: 'another-long-password',
    })
  assert.equal(duplicate.status, 409)
})

test('public registration rejects role injection and invalid input', async () => {
  const { app, repository } = await createTestApp()
  const injected = await request(app)
    .post('/auth/register')
    .send({
      email: 'admin@example.test',
      name: 'Injected Role',
      password: 'a-long-enough-password',
      role: 'admin',
    })
  assert.equal(injected.status, 422)
  assert.equal(repository.users.size, 1)

  const invalid = await request(app)
    .post('/auth/register')
    .send({ email: 'invalid', name: '', password: 'short' })
  assert.equal(invalid.status, 422)
  assert.equal(invalid.body.code, 'VALIDATION_ERROR')

  const mismatchedConfirmation = await request(app)
    .post('/auth/register')
    .send({
      email: 'new@example.test',
      name: 'New Visitor',
      password: 'a-long-enough-password',
      password_confirmation: 'a-different-password',
    })
  assert.equal(mismatchedConfirmation.status, 422)
})

test('admin provisioning fixes the role server-side and stores only an Argon2id hash', async () => {
  let created
  const repository = {
    async createUser(account) {
      created = account
      return { id: randomUUID(), email: account.email, role: account.role }
    },
  }
  await provisionAdmin({
    repository,
    passwordHasher: require('argon2'),
    email: '  ADMIN@example.test ',
    name: 'Store Admin',
    password: 'administrator-long-password',
    config,
  })
  assert.equal(created.email, 'admin@example.test')
  assert.equal(created.role, 'admin')
  assert.equal(
    await require('argon2').verify(created.passwordHash, 'administrator-long-password'),
    true,
  )
})

test('admin user management routes reject visitors and permit administrators', async () => {
  const visitor = await createTestApp()
  const visitorLogin = await request(visitor.app)
    .post('/auth/login')
    .send({ email: visitor.account.email, password: 'correct-horse-battery' })
  const denied = await request(visitor.app)
    .get('/auth/admin/users')
    .set('Authorization', `Bearer ${visitorLogin.body.data.token}`)
  assert.equal(denied.status, 403)

  const admin = await createTestApp('admin')
  const adminLogin = await request(admin.app)
    .post('/auth/login')
    .send({ email: admin.account.email, password: 'correct-horse-battery' })
  const allowed = await request(admin.app)
    .get('/auth/admin/users')
    .set('Authorization', `Bearer ${adminLogin.body.data.token}`)
  assert.equal(allowed.status, 200)
  assert.equal(allowed.body.data[0].role, 'admin')
})

test('profile rejects missing, invalid, and expired bearer tokens', async () => {
  const { app } = await createTestApp()
  const missing = await request(app).get('/auth/me')
  assert.equal(missing.status, 401)

  const invalid = await request(app)
    .get('/auth/me')
    .set('Authorization', 'Bearer not-a-jwt')
  assert.equal(invalid.status, 401)

  const expired = jwt.sign(
    { role: 'visitor', legacy_user_id: 6 },
    privateKey,
    {
      algorithm: 'RS256',
      subject: randomUUID(),
      issuer: config.issuer,
      audience: config.audience,
      expiresIn: -1,
    },
  )
  const expiredResponse = await request(app)
    .get('/auth/me')
    .set('Authorization', `Bearer ${expired}`)
  assert.equal(expiredResponse.status, 401)

  const signedWithWrongIssuer = jwt.sign(
    { role: 'visitor', legacy_user_id: 6 },
    privateKey,
    {
      algorithm: 'RS256',
      subject: randomUUID(),
      issuer: 'different-issuer',
      audience: config.audience,
      expiresIn: 900,
    },
  )
  const wrongIssuerResponse = await request(app)
    .get('/auth/me')
    .set('Authorization', `Bearer ${signedWithWrongIssuer}`)
  assert.equal(wrongIssuerResponse.status, 401)

  const signedWithWrongAudience = jwt.sign(
    { role: 'visitor', legacy_user_id: 6 },
    privateKey,
    {
      algorithm: 'RS256',
      subject: randomUUID(),
      issuer: config.issuer,
      audience: 'different-audience',
      expiresIn: 900,
    },
  )
  const wrongAudienceResponse = await request(app)
    .get('/auth/me')
    .set('Authorization', `Bearer ${signedWithWrongAudience}`)
  assert.equal(wrongAudienceResponse.status, 401)

  const missingRequiredClaim = jwt.sign(
    { role: 'visitor' },
    privateKey,
    {
      algorithm: 'RS256',
      subject: randomUUID(),
      issuer: config.issuer,
      audience: config.audience,
      expiresIn: 900,
    },
  )
  const missingClaimResponse = await request(app)
    .get('/auth/me')
    .set('Authorization', `Bearer ${missingRequiredClaim}`)
  assert.equal(missingClaimResponse.status, 401)

  const missingExpiration = jwt.sign(
    { role: 'visitor', legacy_user_id: 6 },
    privateKey,
    {
      algorithm: 'RS256',
      subject: randomUUID(),
      issuer: config.issuer,
      audience: config.audience,
    },
  )
  const missingExpirationResponse = await request(app)
    .get('/auth/me')
    .set('Authorization', `Bearer ${missingExpiration}`)
  assert.equal(missingExpirationResponse.status, 401)

  const invalidRole = jwt.sign(
    { role: 'superuser', legacy_user_id: 6 },
    privateKey,
    {
      algorithm: 'RS256',
      subject: randomUUID(),
      issuer: config.issuer,
      audience: config.audience,
      expiresIn: 900,
    },
  )
  const invalidRoleResponse = await request(app)
    .get('/auth/me')
    .set('Authorization', `Bearer ${invalidRole}`)
  assert.equal(invalidRoleResponse.status, 401)
})

test('tampered access tokens are rejected for visitor and admin roles', async () => {
  for (const role of ['visitor', 'admin']) {
    const { app, account } = await createTestApp(role)
    const login = await request(app)
      .post('/auth/login')
      .send({ email: account.email, password: 'correct-horse-battery' })
    const tokenParts = login.body.data.token.split('.')
    const firstSignatureCharacter = tokenParts[2][0]
    tokenParts[2] =
      (firstSignatureCharacter === 'a' ? 'b' : 'a') + tokenParts[2].slice(1)
    const tamperedResponse = await request(app)
      .get('/auth/me')
      .set('Authorization', `Bearer ${tokenParts.join('.')}`)

    assert.equal(tamperedResponse.status, 401)
    assert.equal(tamperedResponse.body.code, 'UNAUTHENTICATED')
  }
})

test('profile returns only authenticated public user fields', async () => {
  const { app, account } = await createTestApp()
  const login = await request(app)
    .post('/auth/login')
    .send({ email: account.email, password: 'correct-horse-battery' })
  const response = await request(app)
    .get('/auth/me')
    .set('Authorization', `Bearer ${login.body.data.token}`)
  assert.equal(response.status, 200)
  assert.equal(response.body.data.id, account.id)
  assert.equal(response.body.data.legacy_user_id, 6)
  assert.equal('password_hash' in response.body.data, false)
})

test('refresh rotates the HttpOnly token and logout revokes it', async () => {
  const { app, account, repository } = await createTestApp()
  const login = await request(app)
    .post('/auth/login')
    .send({ email: account.email, password: 'correct-horse-battery' })
  const oldCookie = login.headers['set-cookie'][0].split(';')[0]
  const oldHash = digest(decodeURIComponent(oldCookie.split('=')[1])).toString('hex')

  const refreshed = await request(app)
    .post('/auth/refresh')
    .set('Origin', 'http://localhost:5173')
    .set('Cookie', oldCookie)
  assert.equal(refreshed.status, 200)
  assert.notEqual(refreshed.headers['set-cookie'][0], login.headers['set-cookie'][0])
  assert.equal(repository.refreshTokens.get(oldHash).revoked, true)

  const newCookie = refreshed.headers['set-cookie'][0].split(';')[0]
  const loggedOut = await request(app)
    .post('/auth/logout')
    .set('Origin', 'http://localhost:5173')
    .set('Cookie', newCookie)
  assert.equal(loggedOut.status, 200)
  assert.match(loggedOut.headers['set-cookie'][0], /refresh_token=;/)
  const newHash = digest(decodeURIComponent(newCookie.split('=')[1])).toString('hex')
  assert.equal(repository.refreshTokens.get(newHash).revoked, true)
})

test('invalid refresh tokens are rejected, cleared, and never issue access tokens', async () => {
  const { app, repository } = await createTestApp()
  const response = await request(app)
    .post('/auth/refresh')
    .set('Origin', 'http://localhost:5173')
    .set('Cookie', 'refresh_token=modified-refresh-token')

  assert.equal(response.status, 401)
  assert.equal(response.body.code, 'INVALID_REFRESH_TOKEN')
  assert.equal(response.body.data, undefined)
  assert.match(response.headers['set-cookie'][0], /refresh_token=;/)
  assert.equal(repository.refreshTokens.size, 0)
})

test('refresh and logout reject unapproved origins without appending a second response', async () => {
  const { app } = await createTestApp()

  for (const path of ['/auth/refresh', '/auth/logout']) {
    const response = await request(app)
      .post(path)
      .set('Origin', 'http://untrusted.example')

    assert.equal(response.status, 403)
    assert.equal(response.body.code, 'FORBIDDEN')
    assert.equal(response.headers['set-cookie'].length, 1)
    assert.match(response.headers['set-cookie'][0], /refresh_token=;/)
  }
})

test('reusing a rotated refresh token revokes its token family', async () => {
  const { app, account, repository } = await createTestApp()
  const login = await request(app)
    .post('/auth/login')
    .send({ email: account.email, password: 'correct-horse-battery' })
  const oldCookie = login.headers['set-cookie'][0].split(';')[0]
  const rotated = await request(app)
    .post('/auth/refresh')
    .set('Origin', 'http://localhost:5173')
    .set('Cookie', oldCookie)
  assert.equal(rotated.status, 200)

  const replay = await request(app)
    .post('/auth/refresh')
    .set('Origin', 'http://localhost:5173')
    .set('Cookie', oldCookie)
  assert.equal(replay.status, 401)

  const replacementCookie = rotated.headers['set-cookie'][0].split(';')[0]
  const replacementHash = digest(
    decodeURIComponent(replacementCookie.split('=')[1]),
  ).toString('hex')
  assert.equal(repository.refreshTokens.get(replacementHash).revoked, true)
})
