require('dotenv').config()

const { loadConfig } = require('./config/env')
const { createPool } = require('./config/pool')
const { createAuthRepository } = require('./repositories/authRepository')
const { createApp } = require('./app')

async function main() {
  const config = loadConfig()
  const pool = createPool(config)
  await pool.query('SELECT 1')

  const app = createApp({
    config,
    repository: createAuthRepository(pool),
  })
  const server = app.listen(config.port, '0.0.0.0', () => {
    console.info(`[auth] listening on port ${config.port}`)
  })

  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      server.close(async () => {
        await pool.end()
        process.exit(0)
      })
    })
  }
}

main().catch((error) => {
  console.error(`[auth] startup failed: ${error.message}`)
  process.exitCode = 1
})
