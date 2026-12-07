# Auth Service

The service owns identities and sessions in an isolated PostgreSQL 16
`auth_db`. Passwords use Argon2id, access tokens use RS256 with a fixed
15-minute lifetime, and refresh tokens are opaque, stored as SHA-256 hashes,
rotated, and revoked on logout. The browser keeps the access token in memory
and the refresh token in an HttpOnly/SameSite cookie (Secure in production).
Legacy integer IDs
1–5 in Cart and Review are retained; new identity mappings begin at 6.

## Local Compose

1. Generate the ignored local database password once:

   ```powershell
   npm --prefix auth-service run env:local
   ```

   The command writes `AUTH_DB_PASSWORD` to the ignored root `.env`; do not
   print or commit it.
2. Start or rebuild services:

   ```powershell
   docker compose up -d --build
   ```

   Auth migrations run at service startup. The local RSA key volume and
   development key generator are not production key management.
3. Bootstrap an admin only from an operator-authorized terminal after the
   Auth service is healthy:

   ```powershell
   docker compose exec -it auth-service npm run admin:provision
   ```

   Enter the email, name, and password at the prompts. Password input is
   masked and is never accepted as a command-line argument. The command creates
   only an `admin`, hashes its password with Argon2id, and records the
   provisioning event. It does not create a default account. Public
   `/auth/register` always creates a `visitor` and rejects a supplied `role`.

4. For local development only, seed the demo identities without changing any
   existing account:

   ```powershell
   docker compose exec -it -e DEMO_SEED_ENABLED=true auth-service npm run seed:demo
   ```

   The command requires `NODE_ENV=development`, an explicit opt-in, and the
   local `auth_db`. It prompts for each missing account password without
   echoing it, hashes passwords with Argon2id, and skips existing email
   addresses without changing their UUID, role, or password.

5. To run authenticated HTTP checks against the local Gateway, set
   `DEMO_E2E_ENABLED=true` and provide `DEMO_ADULL_PASSWORD`,
   `DEMO_ADE_PASSWORD`, `DEMO_SHIDIK_PASSWORD`, and `DEMO_ADMIN_PASSWORD`
   through the current shell, then run:

   ```powershell
   npm run test:demo-e2e --prefix auth-service
   ```

   This contacts only a localhost Gateway, logs out the test sessions, and
   creates then deletes one temporary product to verify admin deletion while
   checking that existing product IDs remain. The Auth Service login rate
   limit is unchanged; a `429` stops the run and is reported as blocked.

## Endpoints through Gateway

- `POST /auth/register`: `{ email, name, password, password_confirmation }`;
  creates a visitor account. Password must be 12–128 characters.
- `POST /auth/login`: `{ email, password }`; returns the user and a
  15-minute RS256 access token, and sets the refresh cookie.
- `GET /auth/me`: requires `Authorization: Bearer <access-token>`.
- `POST /auth/refresh`: rotates the HttpOnly refresh cookie and requires an
  allowed Origin.
- `POST /auth/logout`: revokes the refresh token, clears its cookie, and
  requires an allowed Origin.
- `GET /auth/admin/users` and `PATCH /auth/admin/users/:id/status`: admin-only
  user listing and account activation controls. Admin roles cannot be assigned
  through the public API.

Email verification and password reset token tables are prepared with hashed,
expiring, single-use token fields. These flows are not enabled until SMTP
configuration and end-to-end tests are available.

## Session security checks

The access token is intentionally held only in JavaScript memory; there is no
access-token key in Local Storage to edit. The refresh token is an HttpOnly
cookie. To check the frontend's invalid-access-token flow manually, log in,
open DevTools **Sources**, set a breakpoint in the API request helper after it
sets the `Authorization` header, and trigger an authenticated request. While
paused, run `headers.set('Authorization', 'Bearer deliberately-modified-token')`
in the paused execution context, then resume. The Gateway must return `401`;
the frontend should clear its in-memory session, revoke the refresh
session, redirect to `/login`, and show
`Sesi tidak valid atau telah berakhir. Silakan login kembali.` Repeat as both
visitor and admin. Do not copy the token into Local Storage.

Login failures are limited to four per normalized account and IP within the
configured window. The Auth database stores only HMAC bucket keys, failure
counts, and timestamps, so limits are shared between service replicas without
persisting raw email addresses or IPs. `AUTH_LOGIN_BLOCK_SECONDS` defaults to
30 and `AUTH_LOGIN_FAILURE_WINDOW_SECONDS` defaults to 900. A successful login
clears the related failure counters. A blocked request returns `429` and
`Retry-After`; the login page displays the remaining time.

All keys and database credentials are supplied through runtime environment
configuration. Never commit private keys, passwords, or real `.env` values.
