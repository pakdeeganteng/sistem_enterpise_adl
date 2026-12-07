exports.up = (pgm) => {
  pgm.dropConstraint('users', 'users_role_check')
  pgm.sql("UPDATE users SET role = 'visitor' WHERE role = 'user'")
  pgm.addConstraint('users', 'users_role_check', {
    check: "role IN ('admin', 'visitor')",
  })

  for (const tableName of ['email_verification_tokens', 'password_reset_tokens']) {
    pgm.createTable(tableName, {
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
      token_hash: { type: 'bytea', notNull: true, unique: true },
      created_at: {
        type: 'timestamptz',
        notNull: true,
        default: pgm.func('current_timestamp'),
      },
      expires_at: { type: 'timestamptz', notNull: true },
      consumed_at: { type: 'timestamptz' },
    })
    pgm.addConstraint(tableName, `${tableName}_token_hash_length`, {
      check: 'octet_length(token_hash) = 32',
    })
    pgm.createIndex(tableName, ['user_id', 'expires_at'])
  }

  pgm.createTable('auth_audit_log', {
    id: {
      type: 'bigserial',
      primaryKey: true,
    },
    event_type: { type: 'text', notNull: true },
    actor_user_id: {
      type: 'uuid',
      references: 'users',
      onDelete: 'set null',
    },
    target_user_id: {
      type: 'uuid',
      references: 'users',
      onDelete: 'set null',
    },
    metadata: { type: 'jsonb', notNull: true, default: pgm.func("'{}'::jsonb") },
    created_at: {
      type: 'timestamptz',
      notNull: true,
      default: pgm.func('current_timestamp'),
    },
  })
  pgm.addConstraint('auth_audit_log', 'auth_audit_log_event_type_check', {
    check: "event_type IN ('admin.provisioned', 'account.status_changed')",
  })
  pgm.createIndex('auth_audit_log', ['created_at'])
}

exports.down = (pgm) => {
  pgm.sql(`
    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM users) THEN
        RAISE EXCEPTION
          'Refusing to roll back account data or identity roles while user records exist.';
      END IF;
    END
    $$;
  `)
  pgm.dropTable('auth_audit_log')
  pgm.dropTable('password_reset_tokens')
  pgm.dropTable('email_verification_tokens')
  pgm.dropConstraint('users', 'users_role_check')
  pgm.sql("UPDATE users SET role = 'user' WHERE role = 'visitor'")
  pgm.addConstraint('users', 'users_role_check', {
    check: "role IN ('admin', 'user')",
  })
}
