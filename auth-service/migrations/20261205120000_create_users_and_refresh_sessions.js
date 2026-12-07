exports.up = (pgm) => {
  const legacyUserIdStart = Number(
    process.env.AUTH_LEGACY_USER_ID_START || '6',
  )
  if (!Number.isSafeInteger(legacyUserIdStart) || legacyUserIdStart < 1) {
    throw new Error('AUTH_LEGACY_USER_ID_START must be a positive safe integer.')
  }

  pgm.createTable('users', {
    id: {
      type: 'uuid',
      primaryKey: true,
      default: pgm.func('gen_random_uuid()'),
    },
    email: { type: 'text', notNull: true },
    name: { type: 'text', notNull: true },
    password_hash: { type: 'text', notNull: true },
    role: { type: 'text', notNull: true, default: 'user' },
    status: { type: 'text', notNull: true, default: 'active' },
    email_verified_at: { type: 'timestamptz' },
    created_at: {
      type: 'timestamptz',
      notNull: true,
      default: pgm.func('current_timestamp'),
    },
    updated_at: {
      type: 'timestamptz',
      notNull: true,
      default: pgm.func('current_timestamp'),
    },
  })
  pgm.addConstraint('users', 'users_email_lowercase_check', {
    check: 'email = lower(email)',
  })
  pgm.addConstraint('users', 'users_status_check', {
    check: "status IN ('active', 'pending_verification', 'disabled')",
  })
  pgm.addConstraint('users', 'users_role_check', {
    check: "role IN ('user', 'admin')",
  })
  pgm.createIndex('users', 'email', { unique: true })

  pgm.sql(
    `CREATE SEQUENCE user_identity_mappings_legacy_user_id_seq
     START WITH ${legacyUserIdStart}`,
  )
  pgm.createTable('user_identity_mappings', {
    auth_user_id: {
      type: 'uuid',
      primaryKey: true,
      references: 'users',
      onDelete: 'cascade',
    },
    legacy_user_id: {
      type: 'bigint',
      notNull: true,
      unique: true,
      default: pgm.func(
        "nextval('user_identity_mappings_legacy_user_id_seq')",
      ),
    },
    created_at: {
      type: 'timestamptz',
      notNull: true,
      default: pgm.func('current_timestamp'),
    },
  })
  pgm.sql(
    `ALTER SEQUENCE user_identity_mappings_legacy_user_id_seq
     OWNED BY user_identity_mappings.legacy_user_id`,
  )

  pgm.createTable('refresh_tokens', {
    id: {
      type: 'uuid',
      primaryKey: true,
      default: pgm.func('gen_random_uuid()'),
    },
    user_id: {
      type: 'uuid',
      notNull: true,
      references: 'users',
      onDelete: 'cascade',
    },
    family_id: { type: 'uuid', notNull: true },
    token_hash: { type: 'bytea', notNull: true, unique: true },
    issued_at: {
      type: 'timestamptz',
      notNull: true,
      default: pgm.func('current_timestamp'),
    },
    expires_at: { type: 'timestamptz', notNull: true },
    last_used_at: { type: 'timestamptz' },
    revoked_at: { type: 'timestamptz' },
    replaced_by: {
      type: 'uuid',
      references: 'refresh_tokens',
      onDelete: 'set null',
    },
  })
  pgm.addConstraint('refresh_tokens', 'refresh_tokens_token_hash_length', {
    check: 'octet_length(token_hash) = 32',
  })
  pgm.createIndex('refresh_tokens', 'user_id')
  pgm.createIndex('refresh_tokens', 'family_id')
  pgm.createIndex('refresh_tokens', 'expires_at')
}

exports.down = (pgm) => {
  pgm.sql(`
    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM users) THEN
        RAISE EXCEPTION
          'Refusing to roll back Auth schema while user data exists; preserve the identity records.';
      END IF;
    END
    $$;
  `)
  pgm.dropTable('refresh_tokens')
  pgm.dropTable('user_identity_mappings')
  pgm.dropTable('users')
}
