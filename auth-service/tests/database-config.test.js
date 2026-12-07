const assert = require('node:assert/strict')
const test = require('node:test')
const { getDatabaseConfig } = require('../src/config/database')

test('requires an explicitly configured Auth database URL', () => {
  assert.throws(
    () => getDatabaseConfig({ AUTH_DATABASE_URL: '' }),
    /AUTH_DATABASE_URL is required/,
  )
})

test('rejects non-PostgreSQL database URLs', () => {
  assert.throws(
    () => getDatabaseConfig({ AUTH_DATABASE_URL: 'https://invalid.example/db' }),
    /valid PostgreSQL URL/,
  )
})

test('rejects PostgreSQL URLs that do not target the isolated auth_db', () => {
  assert.throws(
    () =>
      getDatabaseConfig({
        AUTH_DATABASE_URL: 'postgresql://localhost/cartdb',
      }),
    /isolated auth_db/,
  )
})
