import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { authenticated, sameOrigin, selectedView } from '../lib/http.mjs';
import { readInput, validDocument } from '../lib/validation.mjs';

import { starter } from '../lib/starter.mjs';

const html = readFileSync(new URL('../lib/index.html', import.meta.url), 'utf8');
const policy = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

function readSeed() {
  if (!process.env.STUDIO_SEED) return starter;
  const bundle = JSON.parse(process.env.STUDIO_SEED);
  return bundle && validDocument(bundle.document, bundle.document) && Array.isArray(bundle.sources)
    ? bundle : undefined;
}

async function workspace(req, res) {
  if (req.method !== 'GET' && req.method !== 'PUT') return res.status(405).json({error: 'Unsupported method.'});
  if (req.method === 'PUT' && (!sameOrigin(req.headers) || req.headers['content-type']?.split(';')[0] !== 'application/json')) {
    return res.status(403).json({error: 'Use the workspace to edit records.'});
  }

  const seed = readSeed();
  if (!seed || !process.env.STUDIO_DATABASE_URL) return res.status(503).json({error: 'Workspace storage is unavailable.'});
  const { neon } = await import('@neondatabase/serverless');
  const sql = neon(process.env.STUDIO_DATABASE_URL);

  if (req.method === 'GET') {
    const [record] = await sql`SELECT revision, document FROM variant_workspace WHERE id = 1`;
    return res.status(200).json({...seed, ...record, revision: Number(record?.revision ?? 0)});
  }

  let input;
  try {
    input = await readInput({body: Readable.toWeb(req)});
  } catch {
    return res.status(400).json({error: 'Invalid JSON.'});
  }
  if (!input || !Number.isSafeInteger(input.revision) || input.revision < 0 || !validDocument(input.document, seed.document)) {
    return res.status(400).json({error: 'Invalid workspace record.'});
  }

  const document = JSON.stringify(input.document);
  const rows = input.revision === 0
    ? await sql`INSERT INTO variant_workspace (id, revision, document) VALUES (1, 1, ${document}::jsonb) ON CONFLICT (id) DO NOTHING RETURNING revision`
    : await sql`UPDATE variant_workspace SET revision = revision + 1, document = ${document}::jsonb, updated_at = NOW() WHERE id = 1 AND revision = ${input.revision} RETURNING revision`;
  if (rows.length === 0) return res.status(409).json({error: 'A newer revision exists.'});
  return res.status(200).json({revision: Number(rows[0].revision)});
}

export default async function studio(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Security-Policy', policy);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  if (!process.env.STUDIO_ACCESS_PASSWORD) return res.status(503).send('Studio access is being configured.');
  if (!authenticated(req.headers.authorization, process.env.STUDIO_ACCESS_PASSWORD)) {
    res.setHeader('WWW-Authenticate', 'Basic realm="MapAble Variant Studio", charset="UTF-8"');
    return res.status(401).send('Sign in to the private workspace.');
  }

  const view = selectedView(req.headers.host, req.query?.view);
  if (view === 'workspace') {
    try {
      return await workspace(req, res);
    } catch {
      return res.status(503).json({error: 'Workspace storage request failed.'});
    }
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).send('Unsupported method.');
  return res.status(200).type('html').send(html.replace('data-variant="overview"', 'data-variant="' + view + '"'));
}
