require('dotenv').config()

const readline = require('node:readline/promises')
const { stdin, stdout } = require('node:process')
const argon2 = require('argon2')
const { loadConfig } = require('../src/config/env')
const { createPool } = require('../src/config/pool')
const { createAuthRepository } = require('../src/repositories/authRepository')
const { provisionAdmin } = require('../src/adminProvisioning')
const { readHidden } = require('./read-hidden')

async function main() {
  if (process.argv.length > 2) {
    throw new Error('Admin provisioning does not accept command-line arguments.')
  }

  const terminal = readline.createInterface({ input: stdin, output: stdout })
  let email
  let name
  try {
    email = await terminal.question('Admin email: ')
    name = await terminal.question('Admin name: ')
  } finally {
    terminal.close()
  }

  const password = await readHidden('Admin password (hidden): ')
  const confirmation = await readHidden('Confirm password (hidden): ')
  if (password !== confirmation) {
    throw new Error('Konfirmasi password tidak cocok.')
  }

  const config = loadConfig()
  const pool = createPool(config)
  try {
    const repository = createAuthRepository(pool)
    await provisionAdmin({
      repository,
      passwordHasher: argon2,
      email,
      name,
      password,
      config,
    })
    console.info('[auth] Admin account provisioned.')
  } finally {
    await pool.end()
  }
}

main().catch((error) => {
  console.error(`[auth] Admin provisioning failed: ${error.message}`)
  process.exitCode = 1
})
