const { provisionAdmin } = require('./adminProvisioning')

const demoAccounts = [
  {
    name: 'Adull',
    email: 'adull@adulshop.test',
    passwordEnv: 'DEMO_ADULL_PASSWORD',
    role: 'visitor',
  },
  {
    name: 'Ade',
    email: 'ade@adulshop.test',
    passwordEnv: 'DEMO_ADE_PASSWORD',
    role: 'visitor',
  },
  {
    name: 'Shidik',
    email: 'shidik@adulshop.test',
    passwordEnv: 'DEMO_SHIDIK_PASSWORD',
    role: 'visitor',
  },
  {
    name: 'Admin AdulShop',
    email: 'admin@adulshop.test',
    passwordEnv: 'DEMO_ADMIN_PASSWORD',
    role: 'admin',
  },
]

function assertDemoSeedingAllowed({ nodeEnv, enabled, databaseUrl }) {
  if (nodeEnv !== 'development' || enabled !== 'true') {
    throw new Error('Demo seeding requires development mode and explicit opt-in.')
  }

  const database = new URL(databaseUrl)
  if (
    database.pathname !== '/auth_db' ||
    !['auth-db', 'localhost', '127.0.0.1'].includes(database.hostname)
  ) {
    throw new Error('Demo seeding is restricted to the local auth_db database.')
  }
}

async function seedDemoAccounts({
  repository,
  passwordHasher,
  config,
  getPassword,
}) {
  const results = []

  for (const account of demoAccounts) {
    const email = account.email.toLowerCase()
    const existing = await repository.getUserByEmail(email)
    if (existing) {
      results.push({
        email,
        role: existing.role,
        status: 'skipped-existing',
      })
      continue
    }

    const password = await getPassword(account)
    if (typeof password !== 'string' || password.length < 12 || password.length > 128) {
      throw new Error(`Password for ${email} must contain 12 to 128 characters.`)
    }

    try {
      let user
      if (account.role === 'admin') {
        user = await provisionAdmin({
          repository,
          passwordHasher,
          email,
          name: account.name,
          password,
          config,
        })
      } else {
        const passwordHash = await passwordHasher.hash(password, {
          type: passwordHasher.argon2id,
          memoryCost: config.argon2MemoryCost,
          timeCost: config.argon2TimeCost,
          parallelism: config.argon2Parallelism,
        })
        user = await repository.createUser({
          email,
          name: account.name,
          passwordHash,
          role: 'visitor',
        })
      }

      results.push({ email, role: user.role, status: 'created' })
    } catch (error) {
      if (error.code !== '23505') {
        throw error
      }
      const concurrentExisting = await repository.getUserByEmail(email)
      if (!concurrentExisting) {
        throw error
      }
      results.push({
        email,
        role: concurrentExisting.role,
        status: 'skipped-existing',
      })
    }
  }

  return results
}

module.exports = { assertDemoSeedingAllowed, seedDemoAccounts }
