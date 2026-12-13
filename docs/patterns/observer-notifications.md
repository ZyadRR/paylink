# Observer pattern in Notifications

## The problem

When a payment completes, fails or becomes unknown, the customer must be told by SMS, email and push. Channels fail independently (hard case #5: the SMS provider is down) and new channels will be added (a live change is expected in the discussion). Payment Processing must not know which channels exist.

## The simple version (what we avoided)

Illustrative, not committed. One method that knows every channel and sends in sequence:

```ts
async onPaymentCompleted(p: Payment) {
  await this.sms.send(user.phone, `Paid ${p.amount}`);     // throws if SMS is down...
  await this.email.send(user.email, `Paid ${p.amount}`);   // ...so email and push never run
  await this.push.send(user.id, `Paid ${p.amount}`);
}
```

Problems: one failing channel stops the rest; no retry; adding a channel edits this method; a redelivered event sends twice.

## AI prompt and response

> **TODO (Student 4): paste the exact prompt you used and the AI's answer here.** In this project the assistant was asked to implement the Notifications module for PayLink Phase 2 (retry 3 times then undelivered, payment must complete even if SMS is down, Observer pattern).

## Our critique of the AI output

> **TODO (Student 4): rewrite this section in your own words after you have read the code.** These are the review points that were actually found while building and testing, to start from:

- A redelivered broker event would send the same SMS twice. Fixed with a unique key on (payment reference, event, channel) and a `createIfAbsent` that returns null for duplicates; there is a test for it.
- Sending channels one after another would let a slow SMS delay email and push, so channels run in parallel.
- If publishing threw when the broker is down, a payment could fail because of a notification problem. The publisher logs and swallows the error (the trade-off is recorded in the architecture ADR).
- Unit tests with mocks were green, but the real app could not start (see prompt-log draft entry 4). Only the integration test against Postgres caught it.

## Final code

- Subject: `backend/src/notifications/notifications.service.ts` (`handle` notifies each observer, `dispatch` does persist, send, retry, undelivered).
- Observer contract: `PaymentEventObserver` in `domain/notification.types.ts`.
- Observers: `SmsChannel`, `EmailChannel`, `PushChannel` in `channels/channels.ts` (templates in `notification-templates.ts`).
- Registered in one place: the `NOTIFICATION_OBSERVERS` provider in `notifications.module.ts`.
- Tests: `notifications.service.spec.ts` (hard case #5, retry-then-success, redelivery, no recipient), `channels.spec.ts`, and `test/integration/platform.integration-spec.ts` against Postgres.

| Pattern | Folder |
|---|---|
| Observer | `backend/src/notifications/` |
