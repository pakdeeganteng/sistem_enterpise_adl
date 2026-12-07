# AdulShop e-commerce

AdulShop is a local e-commerce application with a React storefront, an API
Gateway, and separate Product, Cart, Review, Order, and Auth services. Services
communicate over HTTP and keep their data in separate databases.

## Run locally with Docker Compose

Prerequisites: Docker Engine with Docker Compose, Node.js 22+ and npm.

From the repository root in PowerShell:

```powershell
Copy-Item .\review-service\.env.example .\review-service\.env
```

Replace the `CHANGE_ME` values in `review-service\.env` with unique local
passwords. Then generate the ignored Auth database password and start the
stack:

```powershell
npm --prefix auth-service run env:local
docker compose up -d --build
docker compose ps
```

The Auth service applies database migrations at startup. Open
<http://localhost:5173> for the storefront. The API Gateway is available at
<http://localhost:8080>, and its health endpoint is
<http://localhost:8080/health>.

To create an administrator, wait for the Auth service to become healthy and
run:

```powershell
docker compose exec -it auth-service npm run admin:provision
```

Enter the admin email, name, and password at the prompts. Public registration
creates visitor accounts only. Admins can manage products at
`/admin/products`.

To stop the stack without deleting persistent database volumes:

```powershell
docker compose down
```

Do not use `docker compose down -v` unless you intend to delete local data.
Never commit `.env` files, passwords, private signing keys, or production
secrets.

## Services and local URLs

| Component | Technology | Local URL |
|---|---|---|
| Storefront | React, Vite | <http://localhost:5173> |
| API Gateway | Node.js, Express | <http://localhost:8080> |
| Product Service | Node.js, Express | Internal to Compose |
| Cart Service | Laravel | Internal to Compose |
| Review Service | Flask | Internal to Compose |
| Order Service | Laravel | Internal to Compose |
| Auth Service | Node.js, Express, PostgreSQL | Internal to Compose |

The browser sends API calls through the Gateway. Authentication uses
short-lived RS256 access tokens held in memory and rotating refresh tokens in
HttpOnly cookies. If a refresh session is missing, expired, or invalid, the
frontend clears the local session and redirects to login.

## Development and tests

Run the frontend locally against the Compose Gateway:

```powershell
npm --prefix ecommerce-ui install
npm run dev
```

Run focused checks:

```powershell
npm run lint
npm run build
npm --prefix gateway test
npm --prefix auth-service test
```

For detailed Auth setup, account provisioning, and session behavior, see
[auth-service/README.md](./auth-service/README.md). Frontend API configuration
is documented in [ecommerce-ui/README.md](./ecommerce-ui/README.md).
