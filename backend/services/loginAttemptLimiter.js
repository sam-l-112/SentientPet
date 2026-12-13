const crypto = require('crypto')
const pool = require('../config/database')

const MAX_FAILURES = 3
const LOCKOUT_MS = 15 * 60 * 1000

let failuresSinceCleanup = 0

function getClientIp(req) {
    return req.ip || req.socket?.remoteAddress || 'unknown'
}

function makeKey(type, value) {
    const normalizedValue = type === 'user' ? String(value).trim().toLowerCase() : String(value)
    return crypto.createHash('sha256').update(`${type}:${normalizedValue}`).digest('hex')
}

function getAttemptKeys(username, ip) {
    return [
        ...(username ? [makeKey('user', username)] : []),
        makeKey('ip', ip),
    ]
}

async function getRetryAfterSeconds(username, ip) {
    const now = Date.now()
    const keys = getAttemptKeys(username, ip)
    const states = await Promise.all(keys.map((key) => pool.query(
        'SELECT locked_until FROM login_attempts WHERE attempt_key = ? AND locked_until > ?',
        [key, now]
    )))

    return states.reduce((retryAfter, rows) => {
        if (!rows[0]) return retryAfter
        return Math.max(retryAfter, Math.ceil((Number(rows[0].locked_until) - now) / 1000))
    }, 0)
}

async function recordFailure(username, ip) {
    const now = Date.now()
    const lockExpiresAt = now + LOCKOUT_MS
    const keys = getAttemptKeys(username, ip)

    await Promise.all(keys.map((key) => pool.query(`
        INSERT INTO login_attempts
            (attempt_key, failure_count, window_expires_at, locked_until)
        VALUES (?, 1, ?, 0)
        ON DUPLICATE KEY UPDATE
            locked_until = IF(
                window_expires_at <= ?,
                0,
                IF(failure_count >= ?, ?, locked_until)
            ),
            failure_count = IF(window_expires_at <= ?, 1, failure_count + 1),
            window_expires_at = IF(
                window_expires_at <= ? OR failure_count >= ?,
                ?,
                window_expires_at
            )
    `, [
        key,
        lockExpiresAt,
        now,
        MAX_FAILURES - 1,
        lockExpiresAt,
        now,
        now,
        MAX_FAILURES,
        lockExpiresAt,
    ])))

    failuresSinceCleanup += 1
    if (failuresSinceCleanup >= 100) {
        await pool.query('DELETE FROM login_attempts WHERE window_expires_at <= ?', [now])
        failuresSinceCleanup = 0
    }
}

async function clearUserFailure(username) {
    if (!username) return
    await pool.query('DELETE FROM login_attempts WHERE attempt_key = ?', [makeKey('user', username)])
}

module.exports = {
    getClientIp,
    getRetryAfterSeconds,
    recordFailure,
    clearUserFailure,
}
