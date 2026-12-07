const assert = require('node:assert/strict')
const test = require('node:test')
const {
  assertDemoSeedingAllowed,
  seedDemoAccounts,
} = require('../src/demoAccounts')

const config = {
  argon2MemoryCost: 8192,
  argon2Parallelism: 1,
  argon2TimeCost: 1,
}

function createRepository() {
  const users = new Map()
  let nextId = 1
  return {
    users,
    async getUserByEmail(email) {
      return [...users.values()].find((user) => user.email === email) || null
    },
    async createUser(user) {
      if (users.has(user.email)) {
        const error = new Error('duplicate email')
        error.code = '23505'
        throw error
      }
      const created = { ...user, id: `user-${nextId++}`, status: 'active' }
      users.set(user.email, created)
      return created
    },
  }
}

const passwordHasher = {
  argon2id: 'argon2id',
  async hash(password, options) {
    assert.equal(options.type, this.argon2id)
    return `argon2id-hash:${password}`
  },
}

const passwords = {
  'adull@adulshop.test': 'adull-test-password',
  'ade@adulshop.test': 'ade-test-password',
  'shidik@adulshop.test': 'shidik-test-password',
  'admin@adulshop.test': 'admin-test-password',
}

test('demo seed is restricted to opted-in local development', () => {
  assert.doesNotThrow(() =>
    assertDemoSeedingAllowed({
      nodeEnv: 'development',
      enabled: 'true',
      databaseUrl: 'postgresql://app:secret@auth-db:5432/auth_db',
    }),
  )
  assert.throws(
    () =>
      assertDemoSeedingAllowed({
        nodeEnv: 'production',
        enabled: 'true',
        databaseUrl: 'postgresql://app:secret@auth-db:5432/auth_db',
      }),
    /development mode/,
  )
  assert.throws(
    () =>
      assertDemoSeedingAllowed({
        nodeEnv: 'development',
        enabled: 'true',
        databaseUrl: 'postgresql://app:secret@db.example.com:5432/auth_db',
      }),
    /local auth_db/,
  )
})

test('demo seed creates hashed users once and preserves existing IDs and roles', async () => {
  const repository = createRepository()
  const getPassword = ({ email }) => passwords[email]
  const firstRun = await seedDemoAccounts({
    repository,
    passwordHasher,
    config,
    getPassword,
  })

  assert.deepEqual(
    firstRun.map(({ status, role }) => [status, role]),
    [
      ['created', 'visitor'],
      ['created', 'visitor'],
      ['created', 'visitor'],
      ['created', 'admin'],
    ],
  )
  for (const [email, password] of Object.entries(passwords)) {
    const user = repository.users.get(email)
    assert.notEqual(user.passwordHash, password)
    assert.match(user.passwordHash, /^argon2id-hash:/)
  }

  const idsBeforeSecondRun = [...repository.users.values()].map(({ id }) => id)
  const secondRun = await seedDemoAccounts({
    repository,
    passwordHasher,
    config,
    getPassword() {
      assert.fail('Existing accounts must not prompt for or replace passwords.')
    },
  })
  assert.ok(secondRun.every(({ status }) => status === 'skipped-existing'))
  assert.deepEqual(
    [...repository.users.values()].map(({ id }) => id),
    idsBeforeSecondRun,
  )
})

test('demo seed does not change the role of an existing account', async () => {
  const repository = createRepository()
  repository.users.set('adull@adulshop.test', {
    id: 'existing-id',
    email: 'adull@adulshop.test',
    role: 'admin',
  })

  const result = await seedDemoAccounts({
    repository,
    passwordHasher,
    config,
    getPassword: ({ email }) => passwords[email],
  })

  assert.equal(result[0].status, 'skipped-existing')
  assert.equal(repository.users.get('adull@adulshop.test').id, 'existing-id')
  assert.equal(repository.users.get('adull@adulshop.test').role, 'admin')
})
