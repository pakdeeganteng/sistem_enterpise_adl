require('dotenv').config()

const argon2 = require('argon2')
const { loadConfig } = require('../src/config/env')
const { createPool } = require('../src/config/pool')
const { createAuthRepository } = require('../src/repositories/authRepository')
const {
  assertDemoSeedingAllowed,
  seedDemoAccounts,
} = require('../src/demoAccounts')
const { readHidden } = require('./read-hidden')

async function main() {
  if (process.argv.length > 2) {
    throw new Error('Demo seeding does not accept command-line arguments.')
  }

  const config = loadConfig()
  assertDemoSeedingAllowed({
    nodeEnv: process.env.NODE_ENV,
    enabled: process.env.DEMO_SEED_ENABLED,
    databaseUrl: config.databaseUrl,
  })

  const pool = createPool(config)
  try {
    const repository = createAuthRepository(pool)
    const results = await seedDemoAccounts({
      repository,
      passwordHasher: argon2,
      config,
      getPassword: async ({ email, passwordEnv }) => {
        const environmentPassword = process.env[passwordEnv]
        if (environmentPassword !== undefined) {
          return environmentPassword
        }

        const password = await readHidden(`Password for ${email}: `)
        const confirmation = await readHidden(`Confirm password for ${email}: `)
        if (password !== confirmation) {
          throw new Error(`Password confirmation does not match for ${email}.`)
        }
        return password
      },
    })

    for (const result of results) {
      console.info(
        `[auth] ${result.status}: ${result.email} (role: ${result.role})`,
      )
    }
  } finally {
    await pool.end()
  }
}

main().catch((error) => {
  console.error(`[auth] Demo seeding failed: ${error.message}`)
  process.exitCode = 1
})
