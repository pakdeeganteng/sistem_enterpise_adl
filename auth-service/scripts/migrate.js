require('dotenv').config()

const path = require('node:path')
const { runner } = require('node-pg-migrate')
const { getDatabaseConfig } = require('../src/config/database')

async function main() {
  const direction = process.argv[2] || 'up'
  if (!['up', 'down'].includes(direction)) {
    throw new Error('Migration direction must be "up" or "down".')
  }

  const { connectionString } = getDatabaseConfig()
  await runner({
    databaseUrl: connectionString,
    dir: path.resolve(__dirname, '../migrations'),
    direction,
    migrationsTable: 'auth_service_migrations',
    count: direction === 'down' ? 1 : undefined,
  })

  console.info(`Auth database migrations (${direction}) completed.`)
}

main().catch((error) => {
  console.error(`Auth database migration failed: ${error.message}`)
  process.exitCode = 1
})
