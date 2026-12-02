# @breaklit/http

HTTP interception and protected-origin guards for Breaklit.

`withHttpInterception()` scopes matching responses to a workflow, rejects
unmatched protected requests, and restores transports after awaited work settles.
Verified transports are Node's native `fetch` and `node:https`, including request
method references captured before interception begins.

See the [isolation guide](https://github.com/vtfg/breaklit/blob/main/docs/guides/limits-and-isolation.mdx)
for cancellation, session ordering, and transport boundaries.
