# Public Access Testing Demo

The demo dashboard is available at `/testing/public-access` in the frontend.
Its shared scenarios live in `ecommerce-ui/src/demo/public-access-scenarios.json`.
The UI maps each static mock status to a simulated result; it does not call
`fetch`, the Gateway, Auth Service, or any database. It also skips session
restoration and cart loading while the demo route is open.

The HTTP examples are display-only and are not executed. “Actual status” is
therefore `BLOCKED` for all scenarios until an operator runs a separate
integration test in an approved test environment.

Run the isolated demo tests with:

```powershell
npm --prefix gateway test
```

The simulation does not create accounts, mutate roles, or write database data.
