const jwt = require('jsonwebtoken')

function issueAccessToken(user, config) {
  return jwt.sign(
    {
      role: user.role,
      legacy_user_id: user.legacy_user_id,
    },
    config.privateKey,
    {
      algorithm: 'RS256',
      subject: user.id,
      issuer: config.issuer,
      audience: config.audience,
      expiresIn: config.accessTokenTtlSeconds,
      jwtid: require('node:crypto').randomUUID(),
    },
  )
}

function verifyAccessToken(token, config) {
  const claims = jwt.verify(token, config.publicKey, {
    algorithms: ['RS256'],
    issuer: config.issuer,
    audience: config.audience,
  })
  const nowSeconds = Math.floor(Date.now() / 1000)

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
    claims.exp - claims.iat > config.accessTokenTtlSeconds
  ) {
    throw new Error('Invalid access token claims.')
  }

  return {
    userId: claims.sub,
    role: claims.role,
    legacyUserId: claims.legacy_user_id,
  }
}

module.exports = { issueAccessToken, verifyAccessToken }
