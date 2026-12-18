# Student 3 — Adapter and Factory Pattern

`PaymentService` depends on the existing `BillerAdapter` port only. It does not know whether a provider speaks REST or SOAP.

`BillerAdapterRegistry` is the Factory/Registry: it maps normalized provider codes (`ELECTROCO`, `AQUACO`, `TOPUPNET`) to adapter implementations. To add a provider, implement `BillerAdapter` and register it in the registry without changing the payment orchestration.

## Deployment comparison

| Deployment | Advantages | Trade-offs |
|---|---|---|
| Single process / modular monolith (current) | Simple local development, one API deployment, direct TypeScript contracts | Provider failures share API process resources |
| Separate adapter services | Independent scaling and deployment, stronger isolation | Network calls, service discovery, retries and distributed tracing |
| Message broker for async provider workflows | Durable asynchronous processing and retries | More infrastructure and eventual consistency |

Current implementation keeps the adapters in the modular monolith and uses explicit HTTP timeouts. TopUpNet returns `ACCEPTED`; its final outcome is resolved by callback or status polling.
