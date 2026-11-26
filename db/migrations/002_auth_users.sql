-- ByteBid Auth & RBAC Users Schema (MySQL 8.4 LTS)

CREATE TABLE IF NOT EXISTS users (
    id VARCHAR(64) PRIMARY KEY,
    username VARCHAR(64) NOT NULL,
    display_name VARCHAR(64) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(16) NOT NULL DEFAULT 'BUYER', -- BUYER | MERCHANT
    avatar_bg VARCHAR(64) NOT NULL DEFAULT 'from-emerald-500 to-teal-500',
    avatar_text VARCHAR(8) NOT NULL DEFAULT '买',
    is_demo TINYINT(1) NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL,
    UNIQUE KEY uk_users_username (username),
    KEY idx_users_role (role, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
