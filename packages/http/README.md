# @faultkit/http

HTTP interception and protected-origin guards for FaultKit.

`withHttpInterception()` scopes matching responses to a workflow, rejects
unmatched protected requests, and restores transports after awaited work settles.
Verified transports are Node's native `fetch` and `node:https`.

See the [isolation guide](https://github.com/vtfg/faultkit#execution-limits-and-isolation)
for cancellation, session ordering, and transport boundaries.
