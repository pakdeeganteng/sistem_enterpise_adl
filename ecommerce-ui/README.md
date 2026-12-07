# Frontend API configuration

The frontend sends Auth, Product, Cart, Review, and Order requests through the
single `VITE_API_URL` setting.

- Development: `ecommerce-ui/.env` uses `http://localhost:8080` for the local
  API Gateway.
- Production: set `VITE_API_URL` to the operator-provided API Gateway address
  when building the frontend. Vite reads `.env.production` for production
  builds, and Docker Compose accepts the same variable as a build argument.

No production Gateway address is configured in this repository. Do not deploy
the development URL as a production address.
