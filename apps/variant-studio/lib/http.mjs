import { createHash, timingSafeEqual } from 'node:crypto';

const digest = value => createHash('sha256').update(value).digest();

export function authenticated(header, password) {
  if (typeof header !== 'string' || !header.startsWith('Basic ') || !password || header.length > 4096) return false;
  const credentials = Buffer.from(header.slice(6), 'base64').toString('utf8');
  return timingSafeEqual(digest(credentials), digest('studio:' + password));
}

export function selectedView(host, requested, env = process.env) {
  if (['local', 'neighbourhood', 'workspace'].includes(requested)) return requested;
  const hostname = host?.toLowerCase().split(':')[0];
  if (hostname && hostname === env.STUDIO_LOCAL_HOST) return 'local';
  if (hostname && hostname === env.STUDIO_NEIGHBOURHOOD_HOST) return 'neighbourhood';
  return 'overview';
}

export function sameOrigin(headers) {
  return headers['sec-fetch-site']
    ? headers['sec-fetch-site'] === 'same-origin'
    : headers.origin === 'https://' + headers.host;
}
