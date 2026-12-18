import test from 'node:test'
import assert from 'node:assert/strict'
import {
  validatePublicOrigin,
  validateBaseUrl,
  validateOriginList,
  normalizeOriginHeader,
  getPublicApiBase,
} from '../lib/url-config.js'

const prod = { production: true }
const dev = { production: false }

test('production accepts https public origins and normalizes them', () => {
  assert.equal(
    validatePublicOrigin('https://api.example.test', 'NEXT_PUBLIC_API_URL', prod),
    'https://api.example.test',
  )
  assert.equal(
    validatePublicOrigin('https://API.example.test:443/', 'NEXT_PUBLIC_API_URL', prod),
    'https://api.example.test',
  )
  assert.equal(
    validatePublicOrigin('https://api.example.test:8443', 'NEXT_PUBLIC_API_URL', prod),
    'https://api.example.test:8443',
  )
})

test('production rejects http, localhost, loopback, private, link-local, CGNAT and metadata hosts', () => {
  const bad = [
    'http://api.example.test',
    'https://localhost:3000',
    'https://app.localhost',
    'https://127.0.0.1',
    'https://[::1]',
    'https://10.0.0.5',
    'https://172.16.0.5',
    'https://192.168.1.5',
    'https://169.254.169.254',
    'https://100.64.0.5',
    'https://[fe80::1]',
    'https://[fd00::1]',
    'https://backend.internal',
  ]
  for (const value of bad) {
    assert.throws(
      () => validatePublicOrigin(value, 'NEXT_PUBLIC_API_URL', prod),
      /NEXT_PUBLIC_API_URL:/,
      value,
    )
  }
})

test('origin-only contract rejects path, query, hash and userinfo', () => {
  for (const value of [
    'https://api.example.test/api',
    'https://api.example.test/?x=1',
    'https://api.example.test/#frag',
    'https://user:pass@api.example.test',
    'not-a-url',
    'ftp://api.example.test',
  ]) {
    assert.throws(
      () => validatePublicOrigin(value, 'NEXT_PUBLIC_API_URL', prod),
      /NEXT_PUBLIC_API_URL:/,
      value,
    )
  }
  assert.throws(
    () => validatePublicOrigin(undefined, 'NEXT_PUBLIC_API_URL', prod),
    /NEXT_PUBLIC_API_URL: is required/,
  )
  assert.throws(
    () => validatePublicOrigin('', 'NEXT_PUBLIC_APP_URL', prod),
    /NEXT_PUBLIC_APP_URL: is required/,
  )
})

test('development/test allow explicit http localhost origins', () => {
  assert.equal(
    validatePublicOrigin('http://localhost:3000', 'NEXT_PUBLIC_API_URL', dev),
    'http://localhost:3000',
  )
  assert.equal(
    validatePublicOrigin('http://127.0.0.1:3000', 'NEXT_PUBLIC_API_URL', dev),
    'http://127.0.0.1:3000',
  )
  assert.equal(
    validatePublicOrigin('http://[::1]:3000', 'NEXT_PUBLIC_API_URL', dev),
    'http://[::1]:3000',
  )
  assert.equal(validatePublicOrigin(undefined, 'NEXT_PUBLIC_API_URL', dev), undefined)
})

test('base URL allows a path such as /shop and normalizes trailing slash', () => {
  assert.equal(
    validateBaseUrl('https://example.test/shop/', 'FRONTEND_BASE_URL', prod),
    'https://example.test/shop',
  )
  assert.equal(
    validateBaseUrl('https://example.test/', 'FRONTEND_BASE_URL', prod),
    'https://example.test',
  )
  for (const value of [
    'https://example.test/shop?x=1',
    'https://example.test/shop#frag',
    'https://user:pass@example.test/shop',
    'http://example.test/shop',
    'https://localhost/shop',
  ]) {
    assert.throws(
      () => validateBaseUrl(value, 'FRONTEND_BASE_URL', prod),
      /FRONTEND_BASE_URL:/,
      value,
    )
  }
})

test('origin list parses, normalizes and de-duplicates; production requires entries', () => {
  assert.deepEqual(
    validateOriginList(
      'https://example.test/, https://www.example.test:443, https://example.test',
      'FRONTEND_URL',
      prod,
    ),
    ['https://example.test', 'https://www.example.test'],
  )
  assert.throws(() => validateOriginList('', 'FRONTEND_URL', prod), /FRONTEND_URL:/)
  assert.throws(
    () => validateOriginList('https://example.test,http://localhost:3001', 'FRONTEND_URL', prod),
    /FRONTEND_URL:/,
  )
  assert.deepEqual(validateOriginList('', 'FRONTEND_URL', dev), [])
})

test('origin header normalization handles trailing slash and default port', () => {
  assert.equal(normalizeOriginHeader('https://example.test/'), 'https://example.test')
  assert.equal(normalizeOriginHeader('https://example.test:443'), 'https://example.test')
  assert.equal(normalizeOriginHeader('http://localhost:3001'), 'http://localhost:3001')
  assert.equal(normalizeOriginHeader('*'), null)
  assert.equal(normalizeOriginHeader('null'), null)
  assert.equal(normalizeOriginHeader(undefined), null)
})

test('public API base appends /api exactly once', () => {
  const saved = process.env.NEXT_PUBLIC_API_URL
  const savedNodeEnv = process.env.NODE_ENV
  try {
    (process.env as Record<string, string | undefined>).NODE_ENV = 'development'
    delete process.env.NEXT_PUBLIC_API_URL
    assert.equal(getPublicApiBase(), 'http://localhost:3000/api')
    process.env.NEXT_PUBLIC_API_URL = 'https://api.example.test/'
    assert.equal(getPublicApiBase(), 'https://api.example.test/api')
    assert.ok(!getPublicApiBase().includes('/api/api'))
  } finally {
    if (saved === undefined) delete process.env.NEXT_PUBLIC_API_URL
    else process.env.NEXT_PUBLIC_API_URL = saved
    if (savedNodeEnv === undefined) delete (process.env as Record<string, string | undefined>).NODE_ENV
    else (process.env as Record<string, string | undefined>).NODE_ENV = savedNodeEnv
  }
})

test('error messages name the variable and reason without printing the value', () => {
  try {
    validatePublicOrigin('https://secret-host.example.test/api', 'NEXT_PUBLIC_API_URL', prod)
    assert.fail('should throw')
  } catch (error) {
    assert.match(String(error), /NEXT_PUBLIC_API_URL:/)
    assert.ok(!String(error).includes('secret-host'))
  }
})
