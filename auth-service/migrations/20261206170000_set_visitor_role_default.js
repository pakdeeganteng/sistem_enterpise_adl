exports.up = (pgm) => {
  pgm.alterColumn('users', 'role', { default: 'visitor' })
}

exports.down = (pgm) => {
  pgm.sql(`
    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM users) THEN
        RAISE EXCEPTION
          'Refusing to roll back the visitor role default while user records exist.';
      END IF;
    END
    $$;
  `)
  pgm.alterColumn('users', 'role', { default: 'user' })
}
