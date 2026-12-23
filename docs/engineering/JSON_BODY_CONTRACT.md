# Malformed JSON API contract

Every API route that reads a JSON body uses `readRouteJsonBody` (`lib/server/route-json-body.ts`). To find the current callers, search for that name.

## Contract

| Body | Response |
| --- | --- |
| Malformed or unreadable JSON, or invalid UTF-8 | `400` with `REQUEST_BODY_INVALID_JSON_MESSAGE` from `lib/ssot/request-limits.ts` |
| Larger than the limit of the route | `413` with `REQUEST_BODY_TOO_LARGE_MESSAGE` or the route's own message |
| Valid JSON, including `null` | The route's normal validation |

- The helper sets the status. A caller can add envelope fields, such as `success: false`, but cannot change the status or the error text.
- Permission administration is the one exception: it keeps `{"error":"Bad request","code":"INVALID_INPUT"}`, because its clients depend on that body.
- The Leave request parser turns the result into `LeaveRequestInputError`, and its server adapter returns that error unchanged.
- The LINE webhook does not use this helper. It must read the raw body to check the signature.
- A multipart form failure is not a JSON failure. Each multipart reader keeps its own `400` message, also for malformed JSON inside a form field.

## Rejection must come before side effects

A malformed body must return before any business write, idempotency reservation, audit entry, attachment storage or outbox row. Two forms depend on this rule:

- **Create employee** (`useAddEmployee.ts`): after a `4xx`, the form stays editable. After a `5xx`, the result is unknown, so the form is locked until the person checks the employee list.
- **New-employee request** (`EmailRequestProvider.tsx`): after a `4xx` other than `409`, the form discards the pending attempt, so the next one gets a new idempotency key. After a `5xx` or `409`, it keeps the same attempt and key for a safe retry.

This holds for malformed JSON on these endpoints. It does not mean that every `4xx` in the application proves that nothing was saved.

Rate-limit counters are the exception. Some routes count a request before they read the body, so a malformed request can use up part of a limit. The authentication routes count the address first, but they do not reserve an account attempt, look up a reset token, or write an audit entry for a malformed body.
