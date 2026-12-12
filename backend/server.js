require('dotenv').config() // .env setting

const morgan = require("morgan")
const express = require("express")
const axios = require('axios');
const path = require("path")
const cors = require('cors') //處理跨域問題
const fs = require('fs')
const authTokens = require('./services/authTokens')

const app = express()
app.disable('x-powered-by')
authTokens.assertAuthConfig()

// -- Log 
const logDir = path.join(__dirname, './logs')
if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, { recursive: true })
}
const accessLogStream = fs.createWriteStream(
    path.join(logDir, 'access.log'), { flags: 'a' }
)

// -- 數據庫連接
const pool = require('./config/database')

// -- set 基本設定
const trustProxyHops = process.env.TRUST_PROXY_HOPS === undefined
    ? 0
    : Number(process.env.TRUST_PROXY_HOPS)
if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0) {
    throw new Error('TRUST_PROXY_HOPS must be a non-negative integer')
}
app.set('trust proxy', trustProxyHops)

// -- Middleware
app.use(morgan('combined')) // console 輸出
app.use(morgan('combined', { stream: accessLogStream })) 
app.use(cors({
    origin: [
        process.env.FRONTEND_URL, 
        process.env.FRONTEND_URL_LH,
        process.env.FRONTEND_URL_NW,
        process.env.FRONTEND_URL_I,
	    process.env.FRONTEND_URL_VITE,
    ].filter(Boolean),
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true
}))
app.use(express.json())
// app.use(express.static(path.join(__dirname, '../frontend')))

// --- API 路由 
const authRoutes = require('./routes/auth')
const aiRoutes   = require('./routes/ai')
const Sentiment_Analysis = require('./routes/sa')

app.use('/api/auth', authRoutes)
app.use('/api/ai', aiRoutes)
app.use('/api/sa', Sentiment_Analysis)

// 路由邏輯寫在nginx try_files
app.get('/api/data', (req, res) => {
    res.json({ message: "回傳資料"})
})

app.use('/api', (req, res) => {
    return res.status(404).json({
        success: false,
        message: 'Not Found',
    })
})

app.use((err, req, res, next) => {
    console.error('Unhandled request error:', err)

    if (res.headersSent) {
        return next(err)
    }

    if (err?.type === 'entity.parse.failed') {
        return res.status(400).json({
            success: false,
            message: '請求格式錯誤',
        })
    }

    return res.status(500).json({
        success: false,
        message: '系統錯誤',
    })
})

const PORT = process.env.NODE_PORT || 3000;
app.listen(PORT, () => {
    console.log(`Backend API 已成功啟動！`);
    console.log(`Backend API 已啟動:http://localhost:${PORT}`)
    console.log(`區網存取位址:http://192.168.50.150:${PORT}`)
})
