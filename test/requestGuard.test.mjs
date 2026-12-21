import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isTrustedRequest } from '../server/requestGuard.mjs';

const trusted = (host, origin, env = {}) => isTrustedRequest({ headers: { host, origin } }, env);

describe('Requests from other websites', () => {
  it('accepts the studio page and local tools', () => {
    for (const host of ['127.0.0.1:4321', 'localhost:4321', '[::1]:4321', '192.0.2.10:4321']) {
      assert.equal(trusted(host), true, host); // command-line tools send no Origin
      assert.equal(trusted(host, `http://${host}`), true, host);
    }
  });

  it('refuses another origin', () => {
    for (const other of ['https://evil.example', 'http://127.0.0.1:9999', 'http://localhost:4321', 'null']) {
      assert.equal(trusted('127.0.0.1:4321', other), false, other);
    }
  });

  it('refuses unknown host names, which DNS rebinding relies on', () => {
    assert.equal(trusted('evil.example:4321', 'http://evil.example:4321'), false);
    assert.equal(trusted('evil.example:4321'), false);
    assert.equal(trusted('localhost.evil.example:4321'), false);
    assert.equal(trusted(undefined), false);
  });

  it('accepts host names that the owner allows', () => {
    const env = { HOST: 'studio.example', HELIUM_ALLOWED_HOSTS: 'jam.example, Loop.example' };
    for (const host of ['studio.example:4321', 'jam.example:4321', 'loop.example:4321']) {
      assert.equal(trusted(host, `http://${host}`, env), true, host);
    }
    assert.equal(trusted('evil.example:4321', 'http://evil.example:4321', env), false);
  });
});
