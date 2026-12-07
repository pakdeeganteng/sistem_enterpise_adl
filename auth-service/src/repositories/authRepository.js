function tokenDigest(value) {
  return Buffer.isBuffer(value) ? value : Buffer.from(value, 'hex')
}

function publicUser(row) {
  if (!row) {
    return null
  }

  const legacyUserId = Number(row.legacy_user_id)
  if (!Number.isSafeInteger(legacyUserId) || legacyUserId < 1) {
    throw new Error('Stored legacy user mapping is invalid.')
  }

  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    legacy_user_id: legacyUserId,
  }
}

function advisoryLockId(hash) {
  let value = BigInt(`0x${hash.subarray(0, 8).toString('hex')}`)
  if (value >= 1n << 63n) {
    value -= 1n << 64n
  }
  return value.toString()
}

function createAuthRepository(pool) {
  async function findUser(query, values) {
    const result = await pool.query(
      `SELECT users.id, users.email, users.name, users.role,
              mappings.legacy_user_id
       FROM users
       JOIN user_identity_mappings AS mappings
         ON mappings.auth_user_id = users.id
       WHERE ${query}
       LIMIT 1`,
      values,
    )
    return publicUser(result.rows[0])
  }

  return {
    async healthcheck() {
      await pool.query('SELECT 1')
    },

    async getUserByEmail(email, queryable = pool) {
      const result = await queryable.query(
        `SELECT users.id, users.email, users.name, users.role,
                users.password_hash, users.status, mappings.legacy_user_id
         FROM users
         JOIN user_identity_mappings AS mappings
           ON mappings.auth_user_id = users.id
         WHERE users.email = $1
         LIMIT 1`,
        [email],
      )
      const row = result.rows[0]
      return row
        ? { ...publicUser(row), password_hash: row.password_hash, status: row.status }
        : null
    },

    async withLoginAttempt({
      bucketHashes,
      maxFailures,
      windowSeconds,
      blockSeconds,
      authenticate,
    }) {
      const hashes = [...new Map(
        bucketHashes.map((hash) => [hash.toString('hex'), hash]),
      ).values()]
      const lockIds = [...new Set(hashes.map(advisoryLockId))]
        .sort((left, right) => {
          const leftValue = BigInt(left)
          const rightValue = BigInt(right)
          return leftValue < rightValue ? -1 : leftValue > rightValue ? 1 : 0
        })
      const client = await pool.connect()
      let transactionOpen = false

      try {
        await client.query('BEGIN')
        transactionOpen = true

        for (const lockId of lockIds) {
          await client.query('SELECT pg_advisory_xact_lock($1::bigint)', [lockId])
        }

        await client.query(
          `DELETE FROM login_rate_limit_buckets
           WHERE updated_at < clock_timestamp() - INTERVAL '24 hours'`,
        )

        const buckets = []
        for (const hash of hashes) {
          await client.query(
            `INSERT INTO login_rate_limit_buckets (bucket_hash)
             VALUES ($1)
             ON CONFLICT (bucket_hash) DO NOTHING`,
            [hash],
          )
          const result = await client.query(
            `SELECT failed_attempts, window_started_at, blocked_until,
                    blocked_until > clock_timestamp() AS is_blocked,
                    GREATEST(
                      1,
                      CEIL(EXTRACT(EPOCH FROM blocked_until - clock_timestamp()))
                    )::integer AS retry_after_seconds
             FROM login_rate_limit_buckets
             WHERE bucket_hash = $1
             FOR UPDATE`,
            [hash],
          )
          buckets.push({ hash, ...result.rows[0] })
        }

        const activeBlocks = buckets.filter((bucket) => bucket.is_blocked)
        if (activeBlocks.length > 0) {
          const retryAfterSeconds = Math.max(
            ...activeBlocks.map((bucket) => bucket.retry_after_seconds),
          )
          await client.query('COMMIT')
          transactionOpen = false
          return { blocked: true, retryAfterSeconds }
        }

        for (const bucket of buckets) {
          const windowExpired =
            Date.now() - new Date(bucket.window_started_at).getTime() >=
            windowSeconds * 1000
          const blockExpired =
            bucket.blocked_until &&
            new Date(bucket.blocked_until).getTime() <= Date.now()
          if (windowExpired || blockExpired) {
            await client.query(
              `UPDATE login_rate_limit_buckets
               SET failed_attempts = 0,
                   window_started_at = clock_timestamp(),
                   blocked_until = NULL,
                   updated_at = clock_timestamp()
               WHERE bucket_hash = $1`,
              [bucket.hash],
            )
          }
        }

        const authentication = await authenticate(client)
        if (authentication.authenticated) {
          for (const hash of hashes) {
            await client.query(
              `UPDATE login_rate_limit_buckets
               SET failed_attempts = 0,
                   window_started_at = clock_timestamp(),
                   blocked_until = NULL,
                   updated_at = clock_timestamp()
               WHERE bucket_hash = $1`,
              [hash],
            )
          }
          await client.query('COMMIT')
          transactionOpen = false
          return { ...authentication, blocked: false }
        }

        let retryAfterSeconds = 0
        for (const hash of hashes) {
          const result = await client.query(
            `UPDATE login_rate_limit_buckets
             SET failed_attempts = failed_attempts + 1,
                 blocked_until = CASE
                   WHEN failed_attempts + 1 >= $2
                     THEN clock_timestamp() + ($3 * INTERVAL '1 second')
                   ELSE NULL
                 END,
                 updated_at = clock_timestamp()
             WHERE bucket_hash = $1
             RETURNING failed_attempts, blocked_until`,
            [hash, maxFailures, blockSeconds],
          )
          const bucket = result.rows[0]
          if (bucket.failed_attempts >= maxFailures) {
            retryAfterSeconds = Math.max(
              retryAfterSeconds,
              blockSeconds,
            )
          }
        }

        await client.query('COMMIT')
        transactionOpen = false
        return {
          ...authentication,
          blocked: false,
          ...(retryAfterSeconds > 0 ? { retryAfterSeconds } : {}),
        }
      } catch (error) {
        if (transactionOpen) {
          await client.query('ROLLBACK')
        }
        throw error
      } finally {
        client.release()
      }
    },

    async getUserById(id) {
      return findUser('users.id = $1 AND users.status = $2', [id, 'active'])
    },

    async listUsers() {
      const result = await pool.query(
        `SELECT users.id, users.email, users.name, users.role, users.status,
                users.created_at, mappings.legacy_user_id
         FROM users
         JOIN user_identity_mappings AS mappings
           ON mappings.auth_user_id = users.id
         ORDER BY users.created_at DESC, users.id`,
      )
      return result.rows.map((row) => ({
        ...publicUser(row),
        status: row.status,
        created_at: row.created_at,
      }))
    },

    async setUserStatus(id, status, actorId) {
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        await client.query(
          "SELECT pg_advisory_xact_lock(hashtext('auth-admin-status-change'))",
        )
        const targetResult = await client.query(
          `SELECT users.id, users.email, users.name, users.role, users.status,
                  mappings.legacy_user_id
           FROM users
           JOIN user_identity_mappings AS mappings
             ON mappings.auth_user_id = users.id
           WHERE users.id = $1
           FOR UPDATE OF users`,
          [id],
        )
        const target = targetResult.rows[0]
        if (!target || target.id === actorId) {
          await client.query('COMMIT')
          return null
        }

        if (target.role === 'admin' && target.status === 'active' && status === 'disabled') {
          const admins = await client.query(
            "SELECT count(*)::int AS count FROM users WHERE role = 'admin' AND status = 'active'",
          )
          if (admins.rows[0].count <= 1) {
            const error = new Error('Cannot disable the last active administrator.')
            error.code = 'LAST_ACTIVE_ADMIN'
            throw error
          }
        }

        const updated = await client.query(
          `UPDATE users SET status = $2, updated_at = NOW()
           WHERE id = $1
           RETURNING id, email, name, role, status, created_at`,
          [id, status],
        )
        await client.query(
          `INSERT INTO auth_audit_log (event_type, actor_user_id, target_user_id, metadata)
           VALUES ('account.status_changed', $1, $2, jsonb_build_object('status', $3))`,
          [actorId, id, status],
        )
        await client.query('COMMIT')
        return {
          ...publicUser({
            ...updated.rows[0],
            legacy_user_id: target.legacy_user_id,
          }),
          status: updated.rows[0].status,
          created_at: updated.rows[0].created_at,
        }
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      } finally {
        client.release()
      }
    },

    async createUser({ email, name, passwordHash, role, legacyUserId }) {
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        await client.query(
          "SELECT pg_advisory_xact_lock(hashtext('auth-user-identity-mapping'))",
        )
        const inserted = await client.query(
          `INSERT INTO users (email, name, password_hash, role, status)
           VALUES ($1, $2, $3, $4, 'active')
           RETURNING id, email, name, role`,
          [email, name, passwordHash, role],
        )
        const user = inserted.rows[0]
        const mapping = await client.query(
          `INSERT INTO user_identity_mappings (auth_user_id, legacy_user_id)
           VALUES (
             $1,
             COALESCE($2::bigint, nextval('user_identity_mappings_legacy_user_id_seq'))
           )
           RETURNING legacy_user_id`,
          [user.id, legacyUserId ?? null],
        )
        if (role === 'admin') {
          await client.query(
            `INSERT INTO auth_audit_log (event_type, target_user_id, metadata)
             VALUES ('admin.provisioned', $1, '{}'::jsonb)`,
            [user.id],
          )
        }

        if (
          legacyUserId !== undefined &&
          legacyUserId >= Number(process.env.AUTH_LEGACY_USER_ID_START || 6)
        ) {
          await client.query(
            `SELECT setval(
               'user_identity_mappings_legacy_user_id_seq',
               GREATEST(
                 (SELECT last_value FROM user_identity_mappings_legacy_user_id_seq),
                 $1::bigint
               ),
               true
             )`,
            [legacyUserId],
          )
        }

        await client.query('COMMIT')
        return publicUser({ ...user, legacy_user_id: mapping.rows[0].legacy_user_id })
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      } finally {
        client.release()
      }
    },

    async createRefreshToken({ userId, familyId, tokenHash, expiresAt }) {
      const result = await pool.query(
        `INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [userId, familyId, tokenDigest(tokenHash), expiresAt],
      )
      return result.rows[0].id
    },

    async rotateRefreshToken({ tokenHash, replacementHash, expiresAt }) {
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        const currentResult = await client.query(
          `SELECT tokens.id, tokens.user_id, tokens.family_id, tokens.expires_at,
                  tokens.revoked_at, users.email, users.name, users.role,
                  mappings.legacy_user_id, users.status
           FROM refresh_tokens AS tokens
           JOIN users ON users.id = tokens.user_id
           JOIN user_identity_mappings AS mappings
             ON mappings.auth_user_id = users.id
           WHERE tokens.token_hash = $1
           FOR UPDATE OF tokens`,
          [tokenDigest(tokenHash)],
        )
        const current = currentResult.rows[0]
        if (!current) {
          await client.query('COMMIT')
          return null
        }

        if (current.revoked_at) {
          await client.query(
            `UPDATE refresh_tokens
             SET revoked_at = COALESCE(revoked_at, NOW())
             WHERE family_id = $1`,
            [current.family_id],
          )
          await client.query('COMMIT')
          return null
        }

        if (
          new Date(current.expires_at).getTime() <= Date.now() ||
          current.status !== 'active'
        ) {
          await client.query(
            'UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1',
            [current.id],
          )
          await client.query('COMMIT')
          return null
        }

        const replacement = await client.query(
          `INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at)
           VALUES ($1, $2, $3, $4)
           RETURNING id`,
          [
            current.user_id,
            current.family_id,
            tokenDigest(replacementHash),
            expiresAt,
          ],
        )
        await client.query(
          `UPDATE refresh_tokens
           SET revoked_at = NOW(), last_used_at = NOW(), replaced_by = $2
           WHERE id = $1`,
          [current.id, replacement.rows[0].id],
        )
        await client.query('COMMIT')
        return publicUser(current)
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      } finally {
        client.release()
      }
    },

    async revokeRefreshToken(tokenHash) {
      const result = await pool.query(
        `UPDATE refresh_tokens
         SET revoked_at = COALESCE(revoked_at, NOW())
         WHERE token_hash = $1`,
        [tokenDigest(tokenHash)],
      )
      return result.rowCount > 0
    },
  }
}

module.exports = { createAuthRepository }
