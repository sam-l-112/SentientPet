const assert = require('node:assert/strict')
const test = require('node:test')
const bcrypt = require('bcrypt')
const authPassword = require('../services/authPassword')

test('dummy hashes cover both bcrypt costs used by stored accounts', () => {
    assert.ok(/^\$2b\$10\$/.exec(authPassword.DUMMY_HASH_10))
    assert.ok(/^\$2b\$12\$/.exec(authPassword.DUMMY_HASH_12))
})

test('password verification always invokes bcrypt for existing and missing users', async () => {
    const originalCompare = bcrypt.compare
    let compareCalls = 0
    bcrypt.compare = async (_password, hash) => {
        compareCalls += 1
        assert.ok(hash === authPassword.DUMMY_HASH_10 || hash === authPassword.DUMMY_HASH_12)
        return false
    }

    try {
        assert.equal(await authPassword.verifyPassword('wrong', null), false)
        assert.equal(await authPassword.verifyPassword('wrong', { password: 'stored-hash' }), false)
        assert.equal(compareCalls, 4)
    } finally {
        bcrypt.compare = originalCompare
    }
})

test('comparison workload is constant across missing, cost-10, and cost-12 users', async () => {
    const originalCompare = bcrypt.compare
    const calls = []
    bcrypt.compare = async (_password, hash) => {
        calls.push(hash)
        return false
    }

    try {
        await authPassword.verifyPassword('wrong', null)
        await authPassword.verifyPassword('wrong', { password: authPassword.DUMMY_HASH_10 })
        await authPassword.verifyPassword('wrong', { password: authPassword.DUMMY_HASH_12 })

        assert.deepEqual(calls, [
            authPassword.DUMMY_HASH_10,
            authPassword.DUMMY_HASH_12,
            authPassword.DUMMY_HASH_10,
            authPassword.DUMMY_HASH_12,
            authPassword.DUMMY_HASH_12,
            authPassword.DUMMY_HASH_10,
        ])
    } finally {
        bcrypt.compare = originalCompare
    }
})

test('password verification rejects a wrong password for an existing user', async () => {
    const hash = await bcrypt.hash('correct-password', 12)
    assert.equal(
        await authPassword.verifyPassword('wrong-password', { password: hash }),
        false
    )
})
