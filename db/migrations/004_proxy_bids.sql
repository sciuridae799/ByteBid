-- ByteBid Sky-Lamp Proxy Bidding ("点天灯") Schema (MySQL 8.4 LTS)

CREATE TABLE IF NOT EXISTS proxy_bids (
    id VARCHAR(64) PRIMARY KEY,
    auction_id VARCHAR(64) NOT NULL,
    user_id VARCHAR(64) NOT NULL,
    user_name VARCHAR(64) NOT NULL,
    max_price BIGINT NOT NULL,
    seq BIGINT NOT NULL DEFAULT 0,
    status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE', -- ACTIVE | EXHAUSTED | CANCELLED | ENDED
    auto_bid_count INT NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL,
    UNIQUE KEY uk_proxy_auction_user (auction_id, user_id),
    KEY idx_proxy_auction_status (auction_id, status, max_price DESC, seq ASC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Add is_auto_bid column to bid_records safely (idempotent)
SET @has_col := (
    SELECT COUNT(*)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'bid_records'
      AND COLUMN_NAME = 'is_auto_bid'
);
SET @ddl := IF(@has_col = 0,
    'ALTER TABLE bid_records ADD COLUMN is_auto_bid TINYINT(1) NOT NULL DEFAULT 0 AFTER triggered_extend',
    'SELECT 1'
);
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
