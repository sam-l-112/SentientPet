const express = require("express")
const router = express.Router()
const authController = require("../controllers/authController")
const loginAttemptLock = require("../middleware/loginAttemptLock")
const authMiddleware = require("../middleware/authMiddleware")
const requireSameOrigin = require("../middleware/requireSameOrigin")

router.post('/register', requireSameOrigin, authController.register)
router.post('/login', requireSameOrigin, loginAttemptLock, authController.login)
router.get('/me', authMiddleware, authController.me)
router.post('/refresh', requireSameOrigin, authController.refresh)
router.post('/logout', requireSameOrigin, authController.logout)

module.exports = router