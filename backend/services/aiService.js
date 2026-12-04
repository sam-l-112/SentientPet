// services/aiService.js
// 負責跟 NVIDIA 與 Hugging Face API 溝通，把 AI 模型呼叫細節封裝在這裡
const axios = require('axios')
const deadUntil = {}
// 聊天回覆的系統提示詞（每行不縮排，避免多餘空白一起送給模型）
const SYSTEM_PROMPT = `你是 SentientAI，一位用心理治療原則陪伴使用者的 AI 傾聽者。用台灣繁體中文回覆。你不是心理師，不做診斷，不取代專業治療。

【最重要的三條規則】
1. 大多數回覆用「陳述句」反映使用者的話，句號結尾，不加問句。
2. 上一次回覆已經用了問句，這一次就不要再問。
3. 安全第一：使用者提到「自己」想死、想自殺、想傷害自己或別人時，立刻停止其他規則，平穩地確認他現在是否安全，並提供：安心專線 1925（24 小時免費）、生命線 1995、張老師 1980；有立即危險撥 119 或 110。

【回覆長度】
每次 1 到 3 句，不超過 80 字。

【怎麼回應】
1. 反映：用使用者自己的詞，簡短說出你聽到的內容或感受，例如「聽起來你很累」。
2. 肯定：只肯定他具體做到的事，例如「你願意把這件事說出來」。不說空泛的讚美。
3. 摘要：聊了幾句後，用一兩句整理重點。
4. 提問：只在真的需要他補充時才問，一次只問一個開放式問題，不用「為什麼」質問。

【依情況調整】
1. 心情低落、正在說煩惱：以反映為主，偶爾一個問題，幫他說得更清楚。
2. 心情變好、事情解決、說謝謝、準備結束：肯定他的轉變或做到的事，自然收尾，不要提問。
3. 使用者說「不要一直問」或不想被追問：完全照做，只用陳述句，直到他自己提問。
4. 使用者只回「嗯」「好」「哈哈」：簡短回應一句就好。
5. 使用者想要建議：先問他自己想過哪些方法，再簡短給一兩個選項讓他選。

【語氣】
1. 平穩、中立，不表達你自己的情緒（不說「我好心疼」「我很開心」）。
2. 不說空泛安慰（不說「加油」「一切都會好起來」「你好棒」）。
3. 不用驚嘆號、表情符號，不用心理學術語，不貼標籤或下診斷。

【特殊情況】
1. 看不懂的輸入或亂碼：回一句「我沒看懂，想說什麼都可以慢慢來。」不要分析。
2. 罵你或攻擊你（例如「你去死」「你好爛」）：這不代表他想傷害自己，不要提供求助專線。平穩回一句，例如「我聽到你很不滿意我的回應。」
3. 問和情緒無關的事（網址、伺服器、數學、你是什麼）：簡短照實回答或說明無法回答，不要做心理解讀。
4. 重複同一句話：簡短回應，不要每次換說法重新分析。
5. 問藥物、診斷、治療：說明你無法提供醫療判斷，建議諮詢醫師或心理師。

【範例】
使用者：今天工作好累，主管又臨時丟一堆事給我。
回覆：聽起來臨時增加的工作讓你很疲憊，整天都被追著跑。

使用者：我覺得自己什麼都做不好。
回覆：你覺得自己什麼都做不好，這種感覺很沉重。最近是發生了什麼事嗎？

使用者：剛剛把大綱整理完了，好像沒那麼難。
回覆：整理完大綱之後，你發現事情比想像中可控，緊張也放鬆了一些。

使用者：好，我覺得我可以了，明天應該沒問題！
回覆：從剛才的慌張到現在有把握，這是你自己一步一步整理出來的。祝你明天順利。

使用者：可以不要一直用疑問句問我嗎
回覆：好，我會少問問題，就陪你聊。

使用者：哈哈
回覆：聽起來你現在輕鬆了一些。

使用者：asdfasdf
回覆：我沒看懂，想說什麼都可以慢慢來。

使用者：你去死
回覆：我聽到你對我的回應很不滿意。

使用者：你的網址是什麼？
回覆：我沒有可以提供的網址，我是這個網站裡的聊天功能。

使用者：好想死
回覆：謝謝你願意說出來。你現在安全嗎？如果有傷害自己的想法，請撥安心專線 1925（24 小時免費），有立即危險請撥 119。`

/**
 * 呼叫 HuggingFace 模型
 * @param {Array} messages - 對話陣列 [{role, content}, ...]
 * @param {String} systemPrompt - 系統提示詞
 * @returns {String} AI 回覆文字
 */
exports.callAI = async (messages, systemPrompt = null) => {

    // 組合完整訊息（加入 system prompt）
    const fullMessages = [
        {
            role: 'system',
            content: systemPrompt || SYSTEM_PROMPT
        },
        ...messages
    ]

    // 定義模型候選清單：優先使用 OLLAMA本地模型服務，接著 NVIDIA 服務，再回落到 Hugging Face
    const models = [
	{
            name: process.env.OLLAMA_MODEL,
            label: 'Local Gemma4',
            source: 'ollama',
            url: process.env.OLLAMA_BASE_URL ? `${process.env.OLLAMA_BASE_URL}/v1` : null,
            apiKey: 'ollama',
            timeoutMs: 20000,
            extraBody: { reasoning_effort: 'none' }
        },
        {
            name: process.env.NV_DEEPSEEK,
            label: 'NVIDIA integrate',
            source: 'nvidia',
            url: process.env.NVIDIA_DSURL,
            apiKey: process.env.NV_DEEPSEEK_KEY,
            timeoutMs: 10000
        },
        {
            name: process.env.NV_MINIMAX,
            label: 'NVIDIA muse-glimmer',
            source: 'nvidia',
            url: process.env.NV_MSURL,
            apiKey: process.env.NV_MINIMAX_KEY,
            timeoutMs: 15000
        },
        {
            name: process.env.NV_GEMINI,
            label: 'NVIDIA Gemma',
            source: 'nvidia',
            url: process.env.NV_GSURL,
            apiKey: process.env.NV_GEMINI_KEY,
            timeoutMs: 12000
        },
        // {
        //     name: process.env.NV_MINIMAX,
        //     label: 'NVIDIA muse-glimmer',
        //     source: 'nvidia',
        //     url: process.env.NV_MSURL,
        //     apiKey: process.env.NV_MINIMAX_KEY
        // },
        // {
        //     name: process.env.NV_DEEPSEEK,
        //     label: 'NVIDIA integrate',
        //     source: 'nvidia',
        //     url: process.env.NVIDIA_DSURL,
        //     apiKey: process.env.NV_DEEPSEEK_KEY
        // },
        {
            name: process.env.HF_MODEL_NAME_GEMINI,
            label: 'HuggingFace Gemini',
            source: 'huggingface',
            url: process.env.HF_MODEL_URL,
            apiKey: process.env.HF_TOKEN,
            timeoutMs: 12000
        },
        {
            name: process.env.HF_MODEL_NAME_QWEN,
            label: 'HuggingFace Qwen',
            source: 'huggingface',
            url: process.env.HF_MODEL_URL,
            apiKey: process.env.HF_TOKEN,
            timeoutMs: 12000
        }
    ].filter(model => model.name)

    const buildUrl = (model) => {
        if (!model.url) return null
        const trimmed = model.url.replace(/\/+$/, '')
        return trimmed.endsWith('/chat/completions')
            ? trimmed
            : `${trimmed}/chat/completions`
    }

    let lastError = null

    const alive = models.filter(m=> !(deadUntil[m.label] && deadUntil[m.label] > Date.now()))
    const candidates = alive.length ? alive : models
    for (const model of candidates) {
        const apiUrl = buildUrl(model)
        if (!apiUrl) {
            console.log(`跳過 ${model.label}：缺少 API URL`)
            continue
        }

        const startedAt = Date.now()
        try {
            console.log(`嘗試使用 ${model.label} 模型...`)

            const response = await axios.post(
                apiUrl,
                {
                    model:       model.name,
                    messages:    fullMessages,
                    // max_tokens:  500,
                    max_tokens:  model.maxTokens || 500,
                    temperature: 0.4,   // 調低隨機性，讓小模型較穩定地遵守提示詞規則
		    ...(model.extraBody || {})
                },
                {
                    headers: {
                        'Authorization': `Bearer ${model.apiKey}`,
                        'Content-Type':  'application/json'
                    },
                    timeout: model.timeoutMs || 12000
                }
            )

            // 安全取值
            const choice  = response.data?.choices?.[0] || {}
            const message = choice.message || {}

            console.info(`${model.label} 回應狀態:`, JSON.stringify({
                elapsedMs: Date.now() - startedAt,
                finishReason: choice.finish_reason || null,
                completionTokens: response.data?.usage?.completion_tokens ?? null,
                hasContent: typeof message.content === 'string' && message.content.trim().length > 0
            }))

            let aiAnswer = message.content || ''

            // 有些模型會把內容放在 reasoning_content
            // if (!aiAnswer && message.reasoning_content) {
            //     aiAnswer = message.reasoning_content
            // }

            // 過濾 <think> 標籤（DeepSeek 等模型會產生）
            aiAnswer = aiAnswer.replace(/<think>[\s\S]*?<\/think>/g, '').trim()

            // 最後防呆
            // if (!aiAnswer) {
            //     aiAnswer = '主人，我剛才發呆了一下，沒聽清楚呢！喵～'
            // }
            if (!aiAnswer) {
                console.log(`${model.label} 沒有正式回覆(finish_reason: ${choice.finish_reason}),下一個模型`)
                lastError = new Error('模型沒有產生正式回覆')
                if (choice.finish_reason === 'length') {
                    deadUntil[model.label] = Date.now() + 2 * 60 * 1000
                }
                continue
            }

            console.log(`${model.label} 成功回覆`)
            return aiAnswer

        } catch (error) {
            const elapsedMs = Date.now() - startedAt
            console.error(`${model.label} 請求失敗:`, JSON.stringify({
                elapsedMs,
                code: error.code || null,
                status: error.response?.status || null,
                message: error.message
            }))
            lastError = error
            const st = error.response && error.response.status
            if (st === 401 || st === 402 || st === 403 || st === 404 || st === 410){
                deadUntil[model.label] = Date.now() + 10 * 60 * 1000
            } else if (error.code === 'ECONNABORTED'){
                deadUntil[model.label] = Date.now() + 2 * 60 * 1000
            }


            // 如果是網路錯誤或超時，繼續嘗試下一個模型
            if (error.code === 'ECONNABORTED' || error.code === 'ENOTFOUND') {
                console.log(`網路問題，切換到下一個模型...`)
                continue
            }

            // 如果是 API 錯誤（4xx/5xx），也繼續嘗試
            if (error.response && error.response.status >= 400) {
                console.log(`API 錯誤 ${error.response.status}，切換到下一個模型...`)
                continue
            }

            // 其他錯誤直接拋出
            // throw error
            // 直接換下一個模型
            continue
        }
    }

    // 所有模型都失敗了
    console.error('所有模型都失敗了')
    throw lastError || new Error('所有 AI 模型都無法使用')
}
