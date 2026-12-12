function isSameOrigin(req) {
    const origin = req.get('Origin')
    const expectedOrigin = process.env.AUTH_ORIGIN || `${req.protocol}://${req.get('host')}`
    return Boolean(origin && origin === expectedOrigin)
}

function requireSameOrigin(req, res, next) {
    if (!isSameOrigin(req)) {
        return res.status(403).json({
            success: false,
            message: '不允許的請求來源',
        })
    }

    return next()
}

requireSameOrigin.isSameOrigin = isSameOrigin

module.exports = requireSameOrigin
