exports.up = (pgm) => {
  pgm.createTable('login_rate_limit_buckets', {
    bucket_hash: { type: 'bytea', primaryKey: true },
    failed_attempts: { type: 'integer', notNull: true, default: 0 },
    window_started_at: {
      type: 'timestamptz',
      notNull: true,
      default: pgm.func('clock_timestamp()'),
    },
    blocked_until: { type: 'timestamptz' },
    updated_at: {
      type: 'timestamptz',
      notNull: true,
      default: pgm.func('clock_timestamp()'),
    },
  })
  pgm.addConstraint(
    'login_rate_limit_buckets',
    'login_rate_limit_buckets_hash_length',
    { check: 'octet_length(bucket_hash) = 32' },
  )
  pgm.addConstraint(
    'login_rate_limit_buckets',
    'login_rate_limit_buckets_failed_attempts_nonnegative',
    { check: 'failed_attempts >= 0' },
  )
  pgm.createIndex('login_rate_limit_buckets', 'updated_at')
}

exports.down = (pgm) => {
  pgm.dropTable('login_rate_limit_buckets')
}
