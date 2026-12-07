require('dotenv').config()

const fs = require('node:fs')
const path = require('node:path')
const { generateKeyPairSync } = require('node:crypto')

function main() {
  const nodeEnv = process.env.NODE_ENV || 'development'
  const allowGeneration = process.env.JWT_ALLOW_DEV_KEY_GENERATION === 'true'
  const privateKeyPath = process.env.JWT_PRIVATE_KEY_PATH
  const publicKeyPath = process.env.JWT_PUBLIC_KEY_PATH

  if (!privateKeyPath || !publicKeyPath) {
    throw new Error('JWT key file paths must be configured.')
  }

  const privateExists = fs.existsSync(privateKeyPath)
  const publicExists = fs.existsSync(publicKeyPath)
  if (privateExists && publicExists) {
    return
  }
  if (privateExists !== publicExists) {
    throw new Error('Only one JWT key file exists; refusing to replace key material.')
  }
  if (nodeEnv !== 'development' || !allowGeneration) {
    throw new Error('JWT key files are required outside local development.')
  }

  fs.mkdirSync(path.dirname(privateKeyPath), { recursive: true, mode: 0o700 })
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 3072,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  })
  fs.writeFileSync(privateKeyPath, privateKey, { mode: 0o600, flag: 'wx' })
  fs.writeFileSync(publicKeyPath, publicKey, { mode: 0o644, flag: 'wx' })
  console.info('[auth] generated development signing keys in the mounted key volume.')
}

try {
  main()
} catch (error) {
  console.error(`[auth] key setup failed: ${error.message}`)
  process.exitCode = 1
}
