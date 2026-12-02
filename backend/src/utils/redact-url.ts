/** A signed file link is a bearer URL: logs keep the path but never the signature. */
export function redactUrl(url: string): string {
  const i = url.indexOf('?');
  if (i === -1) return url;
  const kept = url
    .slice(i + 1)
    .split('&')
    .map((p) => (/^(sig|exp)=/i.test(p) ? p.split('=')[0] + '=[redacted]' : p));
  return `${url.slice(0, i)}?${kept.join('&')}`;
}
