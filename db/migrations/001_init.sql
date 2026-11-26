-- ByteBid Core Schema (MySQL 8.4 LTS, utf8mb4)

CREATE TABLE IF NOT EXISTS products (
    id VARCHAR(64) PRIMARY KEY,
    title VARCHAR(255) NOT NULL,
    subtitle VARCHAR(512) NOT NULL DEFAULT '',
    category VARCHAR(64) NOT NULL DEFAULT '珠宝文玩',
    origin VARCHAR(128) NOT NULL DEFAULT '',
    spec VARCHAR(128) NOT NULL DEFAULT '',
    motif VARCHAR(32) NOT NULL DEFAULT 'jade',
    gradient VARCHAR(128) NOT NULL DEFAULT '',
    accent VARCHAR(32) NOT NULL DEFAULT '#34d399',
    badge VARCHAR(128) NOT NULL DEFAULT '',
    service_tags_json JSON NOT NULL,
    created_at BIGINT NOT NULL,
    KEY idx_products_created (created_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rule_templates (
    id VARCHAR(64) PRIMARY KEY,
    name VARCHAR(128) NOT NULL,
    description VARCHAR(512) NOT NULL DEFAULT '',
    start_price BIGINT NOT NULL DEFAULT 0,
    increment_mode VARCHAR(32) NOT NULL DEFAULT 'RULE_BASED',
    fixed_increment BIGINT NOT NULL DEFAULT 10,
    buyout_price BIGINT NULL,
    duration_sec INT NOT NULL DEFAULT 180,
    extend_sec INT NOT NULL DEFAULT 10,
    pay_window_sec INT NOT NULL DEFAULT 86400,
    created_at BIGINT NOT NULL,
    KEY idx_tpl_created (created_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS auctions (
    id VARCHAR(64) PRIMARY KEY,
    product_id VARCHAR(64) NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'PREVIEW', -- PREVIEW | LIVE | SOLD | UNSOLD
    is_explaining TINYINT(1) NOT NULL DEFAULT 0,
    start_price BIGINT NOT NULL DEFAULT 0,
    increment_mode VARCHAR(32) NOT NULL DEFAULT 'RULE_BASED',
    fixed_increment BIGINT NOT NULL DEFAULT 10,
    buyout_price BIGINT NULL,
    duration_sec INT NOT NULL DEFAULT 180,
    extend_sec INT NOT NULL DEFAULT 10,
    pay_window_sec INT NOT NULL DEFAULT 86400,
    current_price BIGINT NOT NULL DEFAULT 0,
    bid_count INT NOT NULL DEFAULT 0,
    viewer_count INT NOT NULL DEFAULT 100,
    leader_user_id VARCHAR(64) NULL,
    leader_name VARCHAR(64) NULL,
    started_at BIGINT NULL,
    end_at BIGINT NULL,
    ended_at BIGINT NULL,
    end_reason VARCHAR(32) NULL, -- TIMEOUT | BUYOUT | FORCE_END
    extended_count INT NOT NULL DEFAULT 0,
    version BIGINT NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL,
    KEY idx_auctions_status (status, end_at),
    KEY idx_auctions_product (product_id),
    KEY idx_auctions_ended (ended_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bid_records (
    id VARCHAR(64) PRIMARY KEY,
    auction_id VARCHAR(64) NOT NULL,
    user_id VARCHAR(64) NOT NULL,
    user_name VARCHAR(64) NOT NULL,
    amount BIGINT NOT NULL,
    is_buyout TINYINT(1) NOT NULL DEFAULT 0,
    triggered_extend TINYINT(1) NOT NULL DEFAULT 0,
    request_id VARCHAR(96) NOT NULL,
    created_at BIGINT NOT NULL,
    UNIQUE KEY uk_bid_request_id (request_id),
    KEY idx_bid_auction_amount (auction_id, amount DESC, created_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS orders (
    id VARCHAR(64) PRIMARY KEY,
    auction_id VARCHAR(64) NOT NULL,
    product_id VARCHAR(64) NOT NULL,
    product_title VARCHAR(255) NOT NULL,
    winner_user_id VARCHAR(64) NOT NULL,
    winner_name VARCHAR(64) NOT NULL,
    final_price BIGINT NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'PENDING_PAY', -- PENDING_PAY | PAID | CANCELLED
    pay_deadline_at BIGINT NOT NULL,
    paid_at BIGINT NULL,
    address VARCHAR(255) NOT NULL DEFAULT '',
    created_at BIGINT NOT NULL,
    UNIQUE KEY uk_orders_auction_id (auction_id),
    KEY idx_orders_winner (winner_user_id, created_at DESC),
    KEY idx_orders_status_deadline (status, pay_deadline_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS demo_users (
    id VARCHAR(64) PRIMARY KEY,
    name VARCHAR(64) NOT NULL,
    avatar_bg VARCHAR(64) NOT NULL,
    avatar_text VARCHAR(8) NOT NULL,
    created_at BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
