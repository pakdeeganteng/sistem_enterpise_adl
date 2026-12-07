const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const envPath = path.resolve(__dirname, '../../.env')
const requiredValues = {
  AUTH_DB_PASSWORD: crypto.randomBytes(36).toString('base64url'),
}

let contents = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : ''
const hasProvisioningToken = /^AUTH_PROVISIONING_TOKEN=/m.test(contents)
contents = contents.replace(/^AUTH_PROVISIONING_TOKEN=.*(?:\r?\n|$)/m, '')
const missing = Object.entries(requiredValues).filter(([name]) => {
  const expression = new RegExp(`^${name}=([^\\r\\n]*)$`, 'm')
  return !expression.test(contents) || !expression.exec(contents)[1]
})

if (missing.length || hasProvisioningToken) {
  const additions = missing.map(([name, value]) => `${name}=${value}`).join('\n')
  contents = `${contents.trimEnd()}${contents.trim() ? '\n' : ''}${additions}\n`
  fs.mkdirSync(path.dirname(envPath), { recursive: true })
  fs.writeFileSync(envPath, contents, { mode: 0o600 })
  try {
    fs.chmodSync(envPath, 0o600)
  } catch (error) {
    if (process.platform !== 'win32') {
      throw error
    }
  }
}

const message = missing.length
  ? 'database password generated'
  : hasProvisioningToken
    ? 'obsolete provisioning secret removed; database password preserved'
    : 'existing database password preserved'
console.info(`Local auth environment ready (${message}).`)
