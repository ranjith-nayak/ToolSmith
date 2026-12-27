# ToolSmith

ToolSmith turns API documentation into tested MCP tools that AI agents can use. It reads the docs, writes the code, runs it against the real API, and repairs its own mistakes.

![ToolSmith repairing a broken tool](docs/screenshot.png)

## How it works

```mermaid
flowchart LR
  A[API docs] --> B[Find actions]
  B --> C[Write code]
  C --> D[Test in sandbox]
  D -- passed --> F[MCP server]
  D -- failed --> E[Repair, up to 3 times]
  E --> D
```

Only tools that pass go into the finished server.

## Try it

You need Node 22.13 or newer.

```bash
npm install
npm start
```

Open http://localhost:4321 and choose **Run the demo**. It uses a made-up weather API and scripted AI replies, so it is free and needs no key. The generated code is really run and tested.

In Windows PowerShell, type `npm.cmd` instead of `npm`.

## Use it on a real API

1. Copy `.env.example` to `.env` and add your AI model details. Any provider with an OpenAI-compatible endpoint works. Run `npm run check` to test them.
2. Run `npm start` and fill in the form, or use the command line:

```bash
npm run build-tools -- --docs https://api.example.com/docs --api https://api.example.com --name example --sandbox process
```

Run `npm run build-tools` alone to see every option, including API keys.

## Design choices

| Problem | Choice |
|---|---|
| Generated code can't be trusted | It runs in a separate process that cannot write files, start programs or see your keys, and is stopped after 20 seconds |
| Generated code could leak the API key | A local proxy adds the key, so the code never sees it |
| Testing could change real data | The proxy blocks everything except GET unless you allow it |
| A model can "pass" by faking an answer | The proxy records what the API really sent. A tool must make a successful call and keep the expected fields |
| The model can guess the wrong field to test for | Only fields the API really returned are checked. If none match, the pass is reported as a lighter check |
| Some failures can't be fixed with code | Bad keys, rate limits and outages stop the repair loop early |
| Docs can be too long for one prompt | They are split up, and BM25 search picks the parts each tool needs |

## Results

Measured on 27 December 2026 with `gemini-3.1-flash-lite`, making real calls to 14 public APIs.

| Test set | APIs | Tools | First time | After repair |
|---|---|---|---|---|
| New APIs, never used during development | 5 | 18 | 16 (89%) | **17 (94%)** |
| APIs used during development | 9 | 27 | 23 (85%) | 23 (85%) |

- **A real repair:** the first Crossref search tool sent its query in the wrong format and got a 400 error. ToolSmith read the error and fixed the format.
- **Not fixed, Open Brewery DB (1 tool):** the example ID in the docs no longer exists, and the model never listed the ID as a parameter. Better code could not fix either.
- **Not fixed, Art Institute of Chicago (4 tools):** the API shows programs a "prove you are human" page. ToolSmith does not try to get around it.
- **Lighter checks:** 7 of the 40 passes returned real, non-empty data but had no field name to confirm.

Full results: [new APIs](evals/RESULTS-new-apis.md) and [development APIs](evals/RESULTS.md). The code from every attempt is saved beside them. Scores vary between runs, because the model's answers do.

To run them yourself, use `npm run eval` and `npm run eval:new`. Both need a model key.

## Tests

```bash
npm test
npm run typecheck
```

## Limits

- The process sandbox reduces risk but does not remove it, so only use docs and APIs you trust. A stricter Docker mode is included (`--sandbox docker`, the command-line default) but has not been tested yet.
- A passing test means the tool returned the expected fields for one example, not for every input.
- Docs pages built entirely with JavaScript need to be saved to a file first.
- API keys are supported. OAuth logins are not.
- The web page is for your own computer. Don't put it online as it is.
