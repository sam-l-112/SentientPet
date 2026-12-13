const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const test = require('node:test')
const jwt = require('jsonwebtoken')
const authTokens = require('../services/authTokens')

const originalAccessSecret = process.env.JWT_ACCESS_SECRET
const originalLegacySecret = process.env.JWT_SECRET
process.env.JWT_ACCESS_SECRET = 'test-secret-that-is-at-least-thirty-two-bytes'

test.after(() => {
    if (originalAccessSecret === undefined) delete process.env.JWT_ACCESS_SECRET
    else process.env.JWT_ACCESS_SECRET = originalAccessSecret
    if (originalLegacySecret === undefined) delete process.env.JWT_SECRET
    else process.env.JWT_SECRET = originalLegacySecret
})

test('access tokens are short-lived and bound to the expected session and subject', () => {
    const sessionId = crypto.randomUUID()
    const token = authTokens.signAccessToken({ user_id: 42, username: 'test-user' }, sessionId)
    const decoded = authTokens.verifyAccessToken(token)

    assert.equal(decoded.user_id, 42)
    assert.equal(decoded.sub, '42')
    assert.equal(decoded.sid, sessionId)
    assert.equal(decoded.token_use, 'access')
    assert.equal(decoded.exp - decoded.iat, authTokens.ACCESS_TTL_SECONDS)
    assert.ok(decoded.jti)
})

test('access-token verification rejects a different signing algorithm', () => {
    const sessionId = crypto.randomUUID()
    const token = jwt.sign(
        {
            user_id: 42,
            username: 'test-user',
            sid: sessionId,
            jti: crypto.randomUUID(),
            token_use: 'access',
        },
        process.env.JWT_ACCESS_SECRET,
        {
            algorithm: 'HS384',
            audience: 'sentient-pet-web',
            expiresIn: '15m',
            issuer: 'sentient-pet-api',
            subject: '42',
        }
    )

    assert.throws(() => authTokens.verifyAccessToken(token), /invalid algorithm/i)
})

test('refresh tokens have a session id and an unguessable secret', () => {
    const sessionId = crypto.randomUUID()
    const secret = authTokens.createRefreshSecret()
    const parsed = authTokens.parseRefreshToken(`${sessionId}.${secret}`)

    assert.deepEqual(parsed, { sessionId, secret })
    assert.equal(authTokens.parseRefreshToken(`${sessionId}.${secret}.extra`), null)
    assert.notEqual(authTokens.hashRefreshSecret(secret), secret)
})

test('refresh tokens expire after one day', () => {
    assert.equal(authTokens.REFRESH_TTL_SECONDS, 24 * 60 * 60)
})

test('cookie reading rejects duplicate auth cookie names', () => {
    const request = { headers: { cookie: '__Host-access=first; __Host-access=second' } }
    assert.equal(authTokens.readCookie(request, '__Host-access'), null)
})

test('auth cookies are HttpOnly, Secure, strict same-site host cookies', () => {
    assert.deepEqual(authTokens.cookieOptions(), {
        httpOnly: true,
        secure: true,
        sameSite: 'strict',
        path: '/',
    })
})
