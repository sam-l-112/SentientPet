const bcrypt = require('bcrypt')

const DUMMY_HASH_10 = '$2b$10$V.VaEA29ju1LTRwV.v7BE.Rf7VEFgUEs07/npxbG2NQjgA4BhRtmG'
const DUMMY_HASH_12 = '$2b$12$nJ3w9ENmKnFdS7bD3fEHmejyf0v9/VapjVac5iG0QYzcLI8dWBPqG'

function getBcryptCost(hash) {
    const match = /^\$2[aby]\$(\d{2})\$/.exec(hash)
    return match ? Number(match[1]) : null
}

async function verifyPassword(password, user) {
    const storedHash = user && typeof user.password === 'string'
        ? user.password
        : null
    const storedCost = storedHash ? getBcryptCost(storedHash) : null
    const primaryHash = storedCost === 10 || storedCost === 12
        ? storedHash
        : DUMMY_HASH_10
    const paddingHash = storedCost === 12
        ? DUMMY_HASH_10
        : DUMMY_HASH_12

    const isMatch = await bcrypt.compare(password, primaryHash)
    await bcrypt.compare(password, paddingHash)
    return Boolean(user && isMatch)
}

module.exports = {
    DUMMY_HASH_10,
    DUMMY_HASH_12,
    verifyPassword,
}
