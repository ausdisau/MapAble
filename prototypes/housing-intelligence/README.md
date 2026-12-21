# MapAble Housing Intelligence — synthetic proof of concept

Standalone package. No change to existing MapAble runtime; no deployment, no real participant records, no actual property listings, no real billing. This public branch is approved for synthetic source only.

## Run locally (Node 22+)
From this directory:
```sh
npm install
npm test
npm run demo
npm start
```
The MCP server runs over stdio, not a publicly accessible HTTP service. Use a local MCP-compatible host or inspector. For ChatGPT, copy skill/SKILL.md into the Skill editor; remote MCP connection requires separately approved HTTPS/OAuth implementation.

Default mode uses synthetic fixtures. Set HOUSING_DATA_MODE=neon and DATABASE_URL in your environment to read an isolated Neon database initialized using migration.sql (schema only; populate synthetic fixtures separately). The isolated development project has already been seeded privately. Use a dedicated least-privilege DB reader for real deployment; never commit secrets. EXA_API_KEY and FIRECRAWL_API_KEY are optional and used only if ALLOW_PUBLIC_EVIDENCE=1. Calls are bounded to official documentation; no FCA, identity, rent budget or housing profile is sent. API calls may consume quota. There is no real estate connector licensed for ingestion in this POC.

## Validation
Public fixtures use wholly fictional suburb names and dates; the private database has its own separate demo fixtures. Five fictitious records; one candidate, one requires verification, three excluded. Accessibility gates never infer unknown measurements. Synthetic worker coverage refers to estimated coverage, not actual rostering or NDIS allocation. No claim of SDA certification. The usage ledger is simulated only (no Stripe or NDIS invoicing). This is not a tenant eligibility or screening service. No live profiles are accepted by this POC.

During development Exa and Firecrawl connectors returned official SDA and TfNSW dataset documentation; the dataset download itself requires login. The SQL migration and seed were executed in an isolated Sydney Neon project and the assessment counts read back. Matching logic passed eight checks in a JavaScript evaluator. npm installation, Node integration test and live HTTP MCP deployment are not yet verified.

Future gates: verified property supply licence, OAuth, permissions, private consent-controlled data store, actual transport routing and worker shift confirmation, OT inspection, security/privacy review, accessibility testing, commercial approval. 