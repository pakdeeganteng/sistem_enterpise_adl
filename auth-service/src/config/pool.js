const { Pool } = require('pg')

function createPool(config) {
  return new Pool({
    connectionString: config.databaseUrl,
    application_name: 'auth-service',
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
  })
}

module.exports = { createPool }
