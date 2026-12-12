const crypto = require('node:crypto')
const pool = require('../config/database')

async function createSession(sessionId, userId, refreshHash) {
    await pool.query(
        `INSERT INTO auth_sessions (session_id, user_id, refresh_token_hash, expires_at)
         VALUES (?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 7 DAY))`,
        [sessionId, userId, refreshHash]
    )
}

async function isSessionActive(sessionId, userId) {
    const rows = await pool.query(
        `SELECT session_id
         FROM auth_sessions
         WHERE session_id = ?
           AND user_id = ?
           AND revoked_at IS NULL
           AND expires_at > UTC_TIMESTAMP()
         LIMIT 1`,
        [sessionId, userId]
    )
    return rows.length === 1
}

async function rotateRefreshToken(sessionId, currentHash, nextHash) {
    const connection = await pool.getConnection()
    let transactionStarted = false
    try {
        await connection.beginTransaction()
        transactionStarted = true

        const rows = await connection.query(
            `SELECT user_id, refresh_token_hash, revoked_at,
                    TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), expires_at) AS remaining_seconds
             FROM auth_sessions
             WHERE session_id = ?
             FOR UPDATE`,
            [sessionId]
        )
        const session = rows[0]
        if (!session || session.revoked_at || Number(session.remaining_seconds) <= 0) {
            await connection.commit()
            transactionStarted = false
            return { status: 'invalid' }
        }

        const storedHash = Buffer.from(session.refresh_token_hash, 'hex')
        const presentedHash = Buffer.from(currentHash, 'hex')
        const matches = storedHash.length === presentedHash.length
            && crypto.timingSafeEqual(storedHash, presentedHash)
        if (!matches) {
            await connection.query(
                'UPDATE auth_sessions SET revoked_at = UTC_TIMESTAMP() WHERE session_id = ? AND revoked_at IS NULL',
                [sessionId]
            )
            await connection.commit()
            transactionStarted = false
            return { status: 'reused' }
        }

        await connection.query(
            `UPDATE auth_sessions
             SET refresh_token_hash = ?, rotated_at = UTC_TIMESTAMP()
             WHERE session_id = ?`,
            [nextHash, sessionId]
        )
        await connection.commit()
        transactionStarted = false
        return {
            status: 'rotated',
            remainingSeconds: Number(session.remaining_seconds),
        }
    } catch (err) {
        if (transactionStarted) await connection.rollback()
        throw err
    } finally {
        connection.release()
    }
}

async function findActiveSessionUser(sessionId) {
    const rows = await pool.query(
        `SELECT u.user_id, u.username, u.email
         FROM auth_sessions s
         JOIN users u ON u.user_id = s.user_id
         WHERE s.session_id = ?
           AND s.revoked_at IS NULL
           AND s.expires_at > UTC_TIMESTAMP()
         LIMIT 1`,
        [sessionId]
    )
    return rows[0] || null
}

async function revokeSession(sessionId) {
    await pool.query(
        'UPDATE auth_sessions SET revoked_at = UTC_TIMESTAMP() WHERE session_id = ? AND revoked_at IS NULL',
        [sessionId]
    )
}

async function revokeSessionWithRefreshToken(sessionId, refreshHash) {
    const result = await pool.query(
        `UPDATE auth_sessions
         SET revoked_at = UTC_TIMESTAMP()
         WHERE session_id = ?
           AND refresh_token_hash = ?
           AND revoked_at IS NULL`,
        [sessionId, refreshHash]
    )
    return Number(result.affectedRows) === 1
}

module.exports = {
    createSession,
    findActiveSessionUser,
    isSessionActive,
    revokeSession,
    revokeSessionWithRefreshToken,
    rotateRefreshToken,
}
