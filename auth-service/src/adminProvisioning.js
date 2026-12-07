async function provisionAdmin({ repository, passwordHasher, email, name, password, config }) {
  const normalizedEmail = email.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new Error('Email admin tidak valid.')
  }
  if (name.trim().length < 1 || name.trim().length > 120) {
    throw new Error('Nama admin harus berisi 1 sampai 120 karakter.')
  }
  if (password.length < 12 || password.length > 128) {
    throw new Error('Password admin harus berisi 12 sampai 128 karakter.')
  }

  const passwordHash = await passwordHasher.hash(password, {
    type: passwordHasher.argon2id,
    memoryCost: config.argon2MemoryCost,
    timeCost: config.argon2TimeCost,
    parallelism: config.argon2Parallelism,
  })
  const user = await repository.createUser({
    email: normalizedEmail,
    name: name.trim(),
    passwordHash,
    role: 'admin',
  })
  return user
}

module.exports = { provisionAdmin }
