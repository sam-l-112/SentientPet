const authSessionService = require('../services/authSessionService')
const authTokens = require('../services/authTokens')
const requireSameOrigin = require('./requireSameOrigin')

module.exports = async (req, res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !requireSameOrigin.isSameOrigin(req)) {
        return res.status(403).json({ success: false, message: '不允許的請求來源' })
    }

    const token = authTokens.readCookie(req, authTokens.ACCESS_COOKIE)
    if (!token) {
        return res.status(401).json({ success: false, message: '請先登入' })
    }

    try {
        const decoded = authTokens.verifyAccessToken(token)
        const active = await authSessionService.isSessionActive(decoded.sid, decoded.user_id)
        if (!active) {
            return res.status(401).json({ success: false, message: '登入狀態已失效' })
        }
        req.user = decoded
        return next()
    } catch (err) {
        if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
            return res.status(401).json({ success: false, message: 'Token 無效或已過期' })
        }
        console.error('auth middleware 錯誤:', err.message)
        return res.status(500).json({ success: false, message: '伺服器錯誤' })
    }
}