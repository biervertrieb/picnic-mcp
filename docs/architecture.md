# Architecture

## Runtime

`src/index.ts` is the CLI composition root. It creates one `AppContext`, one MCP server, and a stdio transport. `src/server.ts` is side-effect free and can be imported by another Node.js application.

Each `AppContext` owns its Picnic gateway, authentication cache, confirmation store, and mutation coordinator. Multiple server instances in one process therefore do not share credentials, tokens, or queues.

The Picnic gateway in `src/tools/client.ts` is the only module that imports internal `picnic-api` types. It replaces the dependency's transport with an equivalent fetch implementation that applies an `AbortController` deadline to every request and normalizes failures into project-owned errors.

## Safety Model

Cart and delivery mutations use independent FIFO queues. A mutation normally holds its queue until the underlying operation settles, with a 90-second fail-safe lease to prevent permanent blockage. Destructive tools require a single-use confirmation token bound to the target, arguments, and a canonical state snapshot.

Preview reads wait for preceding local mutations. Execution always reads state again and rejects stale confirmations. Checkout, cancellation, cart mutations, and slot selection reconcile ambiguous failures against current Picnic state.

## Errors

Business-rule failures use `ActionError` and are safe to return to MCP clients. Authentication, timeout, and upstream failures have stable public messages. Raw dependency details are written only to stderr.

## Tool Layout

Small tools live in one registration module. Cart and delivery tools are split by use case under `src/tools/cart/` and `src/tools/deliveries/`. Compatibility aggregators preserve the imports used by `src/server.ts`.

Registration modules own MCP schemas and presentation. Shared state extraction and formatting live in focused helpers. Both text and structured output should be derived from the same normalized values.

## Testing

Unit tests inject an `AppContext` with a mocked Picnic client. MCP integration tests use linked in-memory transports and verify real schema parsing, defaults, annotations, and structured output. Package verification builds and installs the tarball in a temporary directory.

Live destructive requests are intentionally excluded from automated tests.

## Adding A Tool

1. Define bounded Zod input and output schemas.
2. Select accurate read-only, idempotent, and destructive annotations.
3. Use the Picnic gateway so the request inherits transport cancellation and error normalization.
4. Serialize mutations through the appropriate context coordinator.
5. Require a state-bound confirmation for destructive behavior.
6. Reconcile mutation responses when the outcome can be ambiguous.
7. Return text and structured content from the same normalized data.
8. Use `ActionError` for safe business failures and `toolError` at the MCP boundary.
9. Add unit tests for business behavior and an integration assertion for the MCP contract.
10. Run type checks, lint, tests, coverage, build, and package verification.
