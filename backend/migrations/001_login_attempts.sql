CREATE TABLE IF NOT EXISTS login_attempts (
    attempt_key CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    failure_count INT UNSIGNED NOT NULL,
    window_expires_at BIGINT UNSIGNED NOT NULL,
    locked_until BIGINT UNSIGNED NOT NULL DEFAULT 0,
    INDEX idx_login_attempts_expiry (window_expires_at)
);
