const fs = require("fs")
const path = require("path")
const crypto = require('node:crypto')
const bcrypt = require('bcrypt')
const userModel = require('../models/userModel')
const loginAttemptLimiter = require('../services/loginAttemptLimiter')
const authSessionService = require('../services/authSessionService')
const authTokens = require('../services/authTokens')
const authPassword = require('../services/authPassword')
const logFilePath = path.join(__dirname, "../logs/access.log")

// ── Log 寫入函式 ───────────────────────────────
function writeLog(message) {
    fs.appendFile(logFilePath, message, (err) => {
        if (err) console.error('無法寫入 Log 檔案', err)
    })
}

// ── 註冊 ──────────────────────────────────────
exports.register = async (req, res) => {
    const { username, password, email } = req.body

    if (typeof password !== 'string' || password.length < 8) {
        return res.status(400).json({
            success: false,
            message: '密碼至少需要 8 個字元'
        })
    }
    if (typeof username !== 'string' || !username.trim() || typeof email !== 'string' || !email.trim()) {
        return res.status(400).json({
            success: false,
            message: '請填寫帳號與信箱'
        })
    }

    try {
        // 2. 確認帳號是否已存在
        const existingUsername = await userModel.findByUsername(username)
        if (existingUsername) {
            return res.status(409).json({
                success: false,
                message: '此帳號已被使用'
            })
        }

        // 3. 確認信箱是否已存在
        const existingEmail = await userModel.findByEmail(email)
        if (existingEmail) {
            return res.status(409).json({
                success: false,
                message: '此信箱已被使用'
            })
        }

        // 4. 雜湊加密密碼
        const hashedPassword = await bcrypt.hash(password, 10)

        // 5. 存入資料庫
        const user_id = await userModel.createUser(username, hashedPassword, email)

        // 6. 寫入 Log
        const log = `[REGISTER SUCCESS] 使用者: ${username} | IP: ${req.ip} | 時間: ${new Date().toLocaleString()}\n`
        console.log(log)
        writeLog(log)

        res.status(201).json({
            success: true,
            message: '註冊成功',
            user_id
        })

    } catch (err) {
        console.error('register 錯誤:', err.message)
        res.status(500).json({
            success: false,
            message: '伺服器錯誤'
        })
    }
}

async function issueSession(user, res) {
    const sessionId = crypto.randomUUID()
    const refreshSecret = authTokens.createRefreshSecret()
    const refreshToken = `${sessionId}.${refreshSecret}`
    const accessToken = authTokens.signAccessToken(user, sessionId)

    await authSessionService.createSession(
        sessionId,
        user.user_id,
        authTokens.hashRefreshSecret(refreshSecret)
    )
    authTokens.setAuthCookies(
        res,
        accessToken,
        refreshToken,
        authTokens.REFRESH_TTL_SECONDS * 1000
    )
}

exports.login = async (req, res) => {
    const { username, password } = req.body
    if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
        return res.status(400).json({
            success: false,
            message: '請填寫帳號與密碼'
        })
    }

    try {
        const user = await userModel.findByUsername(username)
        const isValid = await authPassword.verifyPassword(password, user)
        if (!isValid) {
            await loginAttemptLimiter.recordFailure(username, loginAttemptLimiter.getClientIp(req))
            const log = `[AUTH FAILED] 登入失敗: ${username} | IP: ${req.ip} | 時間: ${new Date().toLocaleString()}\n`
            console.warn(log)
            writeLog(log)
            return res.status(401).json({
                success: false,
                message: '帳號或密碼錯誤'
            })
        }

        await loginAttemptLimiter.clearUserFailure(username)
        await issueSession(user, res)

        const log = `[AUTH SUCCESS] 使用者: ${username} | IP: ${req.ip} | 時間: ${new Date().toLocaleString()}\n`
        console.log(log)
        writeLog(log)

        return res.json({
            success: true,
            message: '登入成功',
            user: {
                user_id: user.user_id,
                username: user.username,
                email: user.email
            }
        })
    } catch (err) {
        console.error('login 錯誤:', err.message)
        return res.status(500).json({
            success: false,
            message: '伺服器錯誤'
        })
    }
}

exports.me = async (req, res) => {
    try {
        const user = await userModel.findById(req.user.user_id)
        if (!user) {
            return res.status(401).json({ success: false, message: '登入狀態已失效' })
        }
        return res.json({
            success: true,
            user: {
                user_id: user.user_id,
                username: user.username,
                email: user.email
            }
        })
    } catch (err) {
        console.error('auth/me 錯誤:', err.message)
        return res.status(500).json({ success: false, message: '伺服器錯誤' })
    }
}

exports.refresh = async (req, res) => {
    const presentedToken = authTokens.readCookie(req, authTokens.REFRESH_COOKIE)
    const parsedToken = authTokens.parseRefreshToken(presentedToken)
    if (!parsedToken) {
        authTokens.clearAuthCookies(res)
        return res.status(401).json({ success: false, message: 'Refresh Token 無效或已過期' })
    }

    const nextSecret = authTokens.createRefreshSecret()
    const nextToken = `${parsedToken.sessionId}.${nextSecret}`
    try {
        const user = await authSessionService.findActiveSessionUser(parsedToken.sessionId)
        if (!user) {
            authTokens.clearAuthCookies(res)
            return res.status(401).json({ success: false, message: 'Refresh Token 無效或已過期' })
        }
        const accessToken = authTokens.signAccessToken(user, parsedToken.sessionId)

        const result = await authSessionService.rotateRefreshToken(
            parsedToken.sessionId,
            authTokens.hashRefreshSecret(parsedToken.secret),
            authTokens.hashRefreshSecret(nextSecret)
        )
        if (result.status !== 'rotated') {
            authTokens.clearAuthCookies(res)
            return res.status(401).json({ success: false, message: 'Refresh Token 無效或已使用' })
        }

        authTokens.setAuthCookies(
            res,
            accessToken,
            nextToken,
            Math.max(1, result.remainingSeconds) * 1000
        )
        return res.json({
            success: true,
            user: {
                user_id: user.user_id,
                username: user.username,
                email: user.email
            }
        })
    } catch (err) {
        console.error('auth/refresh 錯誤:', err.message)
        return res.status(500).json({ success: false, message: '伺服器錯誤' })
    }
}

exports.logout = async (req, res) => {
    const refresh = authTokens.parseRefreshToken(
        authTokens.readCookie(req, authTokens.REFRESH_COOKIE)
    )
    try {
        const revokedByRefresh = refresh
            ? await authSessionService.revokeSessionWithRefreshToken(
                refresh.sessionId,
                authTokens.hashRefreshSecret(refresh.secret)
            )
            : false

        if (!revokedByRefresh) {
            const accessToken = authTokens.readCookie(req, authTokens.ACCESS_COOKIE)
            if (accessToken) {
                try {
                    const decoded = authTokens.verifyAccessToken(accessToken)
                    await authSessionService.revokeSession(decoded.sid)
                } catch (err) {
                    if (err.name !== 'JsonWebTokenError' && err.name !== 'TokenExpiredError') {
                        throw err
                    }
                }
            }
        }

        authTokens.clearAuthCookies(res)
        return res.json({ success: true, message: '已登出' })
    } catch (err) {
        console.error('auth/logout 錯誤:', err.message)
        authTokens.clearAuthCookies(res)
        return res.status(500).json({ success: false, message: '伺服器錯誤' })
    }
}

