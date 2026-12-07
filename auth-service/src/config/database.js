require('dotenv').config()

function getDatabaseConfig(env = process.env) {
  const connectionString = env.AUTH_DATABASE_URL?.trim()
  if (!connectionString) {
    throw new Error(
      'AUTH_DATABASE_URL is required; configure the approved auth_db connection.',
    )
  }

  let databaseUrl
  try {
    databaseUrl = new URL(connectionString)
  } catch {
    throw new Error('AUTH_DATABASE_URL must be a valid PostgreSQL URL.')
  }

  if (!['postgres:', 'postgresql:'].includes(databaseUrl.protocol)) {
    throw new Error('AUTH_DATABASE_URL must be a valid PostgreSQL URL.')
  }

  const databaseName = decodeURIComponent(databaseUrl.pathname.slice(1))
  if (!databaseUrl.hostname || databaseName !== 'auth_db') {
    throw new Error(
      'AUTH_DATABASE_URL must identify a host and the isolated auth_db database.',
    )
  }

  return {
    connectionString,
    application_name: 'auth-service',
  }
}

function createPool(env = process.env) {
  const { Pool } = require('pg')
  return new Pool(getDatabaseConfig(env))
}

module.exports = { createPool, getDatabaseConfig }
