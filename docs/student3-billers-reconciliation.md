# Student 3 — Biller Catalog, Integrations and Reconciliation

## Included
- Biller catalog, services and configurable required fields.
- BillerAdapter registry integrated with Student 2's PaymentService.
- ElectroCo REST adapter with HMAC-SHA256 request signature and piasters conversion.
- AquaCo SOAP/XML adapter with XML escaping, timeout and SOAP-fault/HTTP error handling.
- TopUpNet REST adapter returns ACCEPTED for asynchronous payments and supports status polling.
- TopUpNet callback endpoint with optional HMAC verification and unique event id protection; successful/failed callbacks charge/release the Payment hold.
- CSV reconciliation import, exception listing and manual resolution endpoint.
- Local mock billers on ports 4001–4003.

## Endpoints
- `GET /billers`
- `GET /billers/:billerId/services`
- `GET /billers/services/:serviceId`
- `POST /billers` (Bearer token)
- `POST /billers/:billerId/services` (Bearer token)
- `POST /callbacks/topupnet` (provider callback; HMAC header optional unless secret is configured)
- `POST /reconciliation/import` (Bearer token, body `{ "csv": "payment_reference,provider_reference,amount\n..." }`)
- `GET /reconciliation/issues?batchId=...` (Bearer token)
- `POST /reconciliation/issues/:issueId/resolve` (Bearer token)

## Environment
Set `ELECTROCO_BASE_URL`, `ELECTROCO_HMAC_SECRET`, `AQUACO_BASE_URL`, `TOPUPNET_BASE_URL`, and `TOPUPNET_CALLBACK_SECRET`. For local mock tests use localhost ports 4001, 4002 and 4003. Configure the matching secrets on both sides.

## Verification
From `backend`: `npm ci`, `npm run build`, `npm run lint`, `npm run test:cov`. Apply migrations with `npm run migration:run` after setting `DATABASE_URL`. Run the mock server with `node mocks/server.js` from backend. These commands must be run locally; the generated archive has not been verified by executing the build/test suite in this environment.

## Integration note
The callback records the provider event uniquely and applies the wallet hold result. The payment status is persisted after the wallet action. For production, place callback event insertion, payment transition, wallet ledger operation and event publication behind one transaction/outbox workflow to cover process crashes between steps. Reconciliation CSV currently supports simple comma-separated rows without quoted commas.
