const loginAttemptLimiter = require('../services/loginAttemptLimiter')

module.exports = async function loginAttemptLock(req, res, next) {
    const username = String(req.body?.username || '').trim().toLowerCase()
    const ip = loginAttemptLimiter.getClientIp(req)

    try {
        const retryAfterSeconds = await loginAttemptLimiter.getRetryAfterSeconds(username, ip)
        if (retryAfterSeconds > 0) {
            return res
                .status(429)
                .set('Retry-After', String(retryAfterSeconds))
                .json({
                    success: false,
                    message: '嘗試次數過多，請稍後再試',
                })
        }

        return next()
    } catch (err) {
        console.error('login lock 檢查錯誤:', err.message)
        return res.status(500).json({
            success: false,
            message: '伺服器錯誤',
        })
    }
}
