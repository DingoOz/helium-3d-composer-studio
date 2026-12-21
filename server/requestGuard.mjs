// Keeps other websites away from the studio. A page open in the same browser can
// reach 127.0.0.1 too, so every request has to prove that it came from here.
import net from 'node:net';

// Host names that are ours. DNS rebinding needs a domain name that the attacker
// controls, so plain IP addresses are safe to accept.
function isOwnHost(hostname, env) {
  const name = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIP(name) || name === 'localhost') return true;
  return [env.HOST, ...(env.HELIUM_ALLOWED_HOSTS || '').split(',')]
    .some((allowed) => allowed?.trim().toLowerCase() === name);
}

export function isTrustedRequest(req, env = process.env) {
  const { host, origin } = req.headers;
  try {
    const self = new URL(`http://${host}`);
    if (!host || !isOwnHost(self.hostname, env)) return false;
    // Command-line tools and plain page loads send no Origin. Browsers add it to everything
    // another site could use to change or read the session.
    return !origin || new URL(origin).host === self.host;
  } catch {
    return false;
  }
}
