# Verify coding exercise responses with the route tests

For the code path behind this check, see the [walkthrough](coding-runner.md).

1. Install dependencies and run `npm run test:code-execution` from the repository root.
2. Read the tests for a missing session, invalid request data and missing runner configuration. The suite exercises these cases without using production credentials.
3. Read the mocked runner case and identify where the route passes the selected language and resource limits. Use a simple original exercise when checking a configured local demo.

## Expected result

Unavailable execution should return an error. A valid authenticated submission should go through the configured runner, and the fixture shows the fields and limits sent to it.

## References

- [Test fixtures and mocked runner](../tests/code-execution.test.mjs)
