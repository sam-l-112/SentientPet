const crypto = require('node:crypto')
const jwt = require('jsonwebtoken')

const ACCESS_COOKIE = '__Host-access'
const REFRESH_COOKIE = '__Host-refresh'
const ACCESS_TTL_SECONDS = 15 * 60
const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60
const JWT_ISSUER = 'sentient-pet-api'
const JWT_AUDIENCE = 'sentient-pet-web'
const SESSION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

function getAccessSecret() {
    const secret = process.env.JWT_ACCESS_SECRET || process.env.JWT_SECRET
    if (!secret || Buffer.byteLength(secret) < 32) {
        throw new Error('JWT_ACCESS_SECRET must be configured with at least 32 bytes')
    }
    return secret
}

function assertAuthConfig() {
    getAccessSecret()
}

function signAccessToken(user, sessionId) {
    const userId = Number(user.user_id)
    if (!Number.isSafeInteger(userId) || userId < 1 || !SESSION_ID_PATTERN.test(sessionId)) {
        throw new Error('Cannot issue access token for invalid user or session')
    }

    return jwt.sign(
        {
            user_id: userId,
            username: user.username,
            sid: sessionId,
            jti: crypto.randomUUID(),
            token_use: 'access',
        },
        getAccessSecret(),
        {
            algorithm: 'HS256',
            audience: JWT_AUDIENCE,
            expiresIn: ACCESS_TTL_SECONDS,
            issuer: JWT_ISSUER,
            subject: String(userId),
        }
    )
}

function verifyAccessToken(token) {
    const decoded = jwt.verify(token, getAccessSecret(), {
        algorithms: ['HS256'],
        audience: JWT_AUDIENCE,
        issuer: JWT_ISSUER,
    })
    if (
        typeof decoded !== 'object'
        || decoded === null
        || decoded.token_use !== 'access'
        || !Number.isSafeInteger(decoded.user_id)
        || decoded.user_id < 1
        || !SESSION_ID_PATTERN.test(decoded.sid)
        || typeof decoded.jti !== 'string'
        || decoded.sub !== String(decoded.user_id)
    ) {
        throw new jwt.JsonWebTokenError('Invalid access token claims')
    }
    return decoded
}

function createRefreshSecret() {
    return crypto.randomBytes(32).toString('base64url')
}

function hashRefreshSecret(secret) {
    return crypto.createHash('sha256').update(secret).digest('hex')
}

function parseRefreshToken(token) {
    if (typeof token !== 'string') return null
    const parts = token.split('.')
    if (
        parts.length !== 2
        || !SESSION_ID_PATTERN.test(parts[0])
        || !/^[A-Za-z0-9_-]{43}$/.test(parts[1])
    ) {
        return null
    }
    return { sessionId: parts[0], secret: parts[1] }
}

function readCookie(req, name) {
    const header = req.headers.cookie
    if (typeof header !== 'string') return null
    const matches = header
        .split(';')
        .map((part) => part.trim())
        .filter((part) => part.startsWith(`${name}=`))
    if (matches.length !== 1) return null
    return matches[0].slice(name.length + 1) || null
}

function cookieOptions(maxAge) {
    return {
        httpOnly: true,
        secure: true,
        sameSite: 'strict',
        path: '/',
        ...(maxAge === undefined ? {} : { maxAge }),
    }
}

function setAuthCookies(res, accessToken, refreshToken, refreshMaxAge) {
    res.cookie(ACCESS_COOKIE, accessToken, cookieOptions(ACCESS_TTL_SECONDS * 1000))
    res.cookie(REFRESH_COOKIE, refreshToken, cookieOptions(refreshMaxAge))
}

function clearAuthCookies(res) {
    res.clearCookie(ACCESS_COOKIE, cookieOptions())
    res.clearCookie(REFRESH_COOKIE, cookieOptions())
}

module.exports = {
    ACCESS_COOKIE,
    ACCESS_TTL_SECONDS,
    REFRESH_COOKIE,
    REFRESH_TTL_SECONDS,
    assertAuthConfig,
    clearAuthCookies,
    cookieOptions,
    createRefreshSecret,
    hashRefreshSecret,
    parseRefreshToken,
    readCookie,
    setAuthCookies,
    signAccessToken,
    verifyAccessToken,
}
