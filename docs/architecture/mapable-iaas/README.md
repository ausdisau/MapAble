# MapAble IaaS v0.2 • developer preview

This directory contains executable examples for review. All data is fictional. The session is a hardcoded test double. Never expose this example as a server or trust client claims. No DNS, live data, accounts or billing configuration is changed. The examples share the existing catalogue and repository Skill.

## Run offline
From the repository root on the review/intelligence-as-a-service branch with Node 22+ and MAPABLE_DEMO_API unset:

```sh
node docs/architecture/mapable-iaas/verify.mjs
node docs/architecture/mapable-iaas/agent-demo.mjs
```

Expect 23 checks and a synthetic venue with unknown bathroom access. The offline path makes no model call. It exercises a deterministic policy and two fixtures. The test harness covers expired and revoked sessions, missing consent, scope and tenant differences, unexpected fields and disabled catalogue states. It cannot validate OAuth.

## Agents SDK for an application workflow
Use a disposable development checkout with apps/web dependencies installed from the reviewed workspace lockfile. The example resolves @openai/agents and zod from apps/web. It reads the reviewed Skill body into Agent instructions explicitly. This is simple instruction reuse without automatic Skill discovery. The tool accepts only two operation IDs. Execution stays in application code. Runner limits the conversation to three turns and disables SDK tracing. Model output is untrusted. Avoid logging private data. Disabling tracing alone does not control API retention.

For an optional paid test, supply OPENAI_API_KEY and OPENAI_MODEL through a development secret manager in this process only. Select a model supporting function calls. In a POSIX shell run:

```sh
MAPABLE_DEMO_API=1 node docs/architecture/mapable-iaas/agent-demo.mjs
```

Inspect whether the access tool ran, whether the model preserved uncertainty and whether the answer matches the printed fixture. Stop on drift.

## ChatGPT Skill
Open Plugins → Skills → Add → Create with editor and use skills/mapable-intelligence/SKILL.md. Keep it private. Try “Use MapAble Intelligence with a fictional step-free venue whose bathroom access is unknown. What should I verify?” Expect a synthetic label and a clearance question. A Skill does not establish an MCP connection.

## Hosted Skills API
This independent example uses the OpenAI Python SDK with the Responses API and hosted shell. Use an isolated project and a model that supports hosted shell. Review the Skill before uploading. The following POSIX commands create a persistent API Skill and can incur usage charges. Use a fresh temporary directory for the archive and response metadata, outside git. Keep credentials out of files and prompts.

```sh
set -eu
root="$(pwd)"
work="$(mktemp -d)"
cd "$root/skills"
zip "$work/mapable.zip" mapable-intelligence/SKILL.md
cd "$work"
python3 -m venv .venv
.venv/bin/python -m pip install --upgrade openai
curl --fail-with-body https://api.openai.com/v1/skills \
  -H "Authorization: Bearer $OPENAI_API_KEY" \
  -F 'files=@mapable.zip;type=application/zip' -o skill.json
MAPABLE_DEMO_API=1 .venv/bin/python "$root/docs/architecture/mapable-iaas/hosted-skill.py"
```

Reuse skill.json for repeated runs. Record the approved version and model in release configuration. Keep hosted shell networking disabled. The example mounts one numbered version. Inspect tool usage separately before claiming the model followed it. No MapAble credentials or live records belong in the container.

## Preview release boundary
Before a remote preview, replace the demo session with validated OAuth identity and server-side authorization. Reuse apps/web/intelligence/config.ts and enforce global and module flags, tenant, revocation, purpose and object rights at execution. Project reviewed output fields only. Verify the same restrictions for tool discovery and direct invocation. Test an authenticated Streamable HTTP connection, failure handling, audit redaction, usage deduplication and accessibility on a protected deployment. No release or billing is enabled here.

References: [Agents tools](https://openai.github.io/openai-agents-js/guides/tools/), [tracing](https://openai.github.io/openai-agents-js/guides/tracing/), [Skills in the API](https://developers.openai.com/cookbook/examples/skills_in_api), [ChatGPT Skills](https://help.openai.com/en/articles/20001066-skills-in-chatgpt).
