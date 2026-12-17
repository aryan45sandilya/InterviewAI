# The coding exercise request boundary

The code execution route accepts a submission only after authentication. It validates the request shape, supported language, and source bounds, then forwards it to the configured isolated runner. The runner configuration is required for the supported languages.

Question generation and code execution are separate features. The interview UI can invoke coding exercises, while the execution route defines the contract for running the submission and returning its output. Use the route tests to see how missing configuration and invalid input are reported.

## Source files

- [Execution route](../app/api/code/execute/route.ts)
- [Execution tests](../tests/code-execution.test.mjs)
