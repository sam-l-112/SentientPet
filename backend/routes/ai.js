const express = require("express")
const router = express.Router()
const aiController = require("../controllers/aiController")
const authMiddleware = require('../middleware/authMiddleware')

// ==== AI ====
// 已停用：沒有登入檢查，前端也沒用到
// router.post('/ask', aiController.askAI)

// === chat test ===
// router.post('/chat',            authMiddleware, aiController.chat)

// ==== sessions ===
router.post('/sessions',         authMiddleware, aiController.createSession)
router.get('/sessions',         authMiddleware, aiController.getSessions)

// ==== messages ===
router.post('/sessions/:cs_id/user-messages',        authMiddleware, aiController.saveUserMessages)
router.post('/sessions/:cs_id/messages',        authMiddleware, aiController.chat)
router.get('/sessions/:cs_id/messages',        authMiddleware, aiController.getHistory)
// router.get('/history/:cs_id',   authMiddleware, aiController.getHistory)

module.exports = router