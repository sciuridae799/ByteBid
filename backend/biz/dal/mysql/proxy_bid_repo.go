package mysql

import (
	"context"
	"errors"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// EnsureProxySchema idempotently ensures proxy_bids table and bid_records.is_auto_bid column exist.
func (r *Repo) EnsureProxySchema(ctx context.Context) error {
	createSQL := `CREATE TABLE IF NOT EXISTS proxy_bids (
		id VARCHAR(64) PRIMARY KEY,
		auction_id VARCHAR(64) NOT NULL,
		user_id VARCHAR(64) NOT NULL,
		user_name VARCHAR(64) NOT NULL,
		max_price BIGINT NOT NULL,
		seq BIGINT NOT NULL DEFAULT 0,
		status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',
		auto_bid_count INT NOT NULL DEFAULT 0,
		created_at BIGINT NOT NULL,
		updated_at BIGINT NOT NULL,
		UNIQUE KEY uk_proxy_auction_user (auction_id, user_id),
		KEY idx_proxy_auction_status (auction_id, status, max_price DESC, seq ASC)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
	if err := r.db.WithContext(ctx).Exec(createSQL).Error; err != nil {
		return err
	}

	var colCnt int64
	if err := r.db.WithContext(ctx).Raw(
		`SELECT COUNT(*) FROM information_schema.COLUMNS
		 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
		"bid_records", "is_auto_bid",
	).Scan(&colCnt).Error; err != nil {
		return err
	}
	if colCnt == 0 {
		if err := r.db.WithContext(ctx).Exec(
			`ALTER TABLE bid_records ADD COLUMN is_auto_bid TINYINT(1) NOT NULL DEFAULT 0 AFTER triggered_extend`,
		).Error; err != nil {
			return err
		}
	}
	return nil
}

func (r *Repo) UpsertProxyBid(ctx context.Context, row *ProxyBidRow, autoInc int32) (*ProxyBidRow, error) {
	updates := map[string]any{
		"user_name":  row.UserName,
		"max_price":  row.MaxPrice,
		"seq":        row.Seq,
		"status":     row.Status,
		"updated_at": row.UpdatedAt,
	}
	if autoInc > 0 {
		updates["auto_bid_count"] = gorm.Expr("auto_bid_count + ?", autoInc)
	}
	err := r.db.WithContext(ctx).Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "auction_id"}, {Name: "user_id"}},
		DoUpdates: clause.Assignments(updates),
	}).Create(row).Error
	if err != nil {
		return nil, err
	}
	return r.GetProxyBid(ctx, row.AuctionID, row.UserID)
}

func (r *Repo) GetProxyBid(ctx context.Context, auctionID, userID string) (*ProxyBidRow, error) {
	var row ProxyBidRow
	err := r.db.WithContext(ctx).Where("auction_id = ? AND user_id = ?", auctionID, userID).First(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	return &row, err
}

func (r *Repo) ListActiveProxyBidsByAuctions(ctx context.Context, auctionIDs []string) ([]ProxyBidRow, error) {
	if len(auctionIDs) == 0 {
		return nil, nil
	}
	var rows []ProxyBidRow
	err := r.db.WithContext(ctx).
		Where("auction_id IN ? AND status = ?", auctionIDs, "ACTIVE").
		Order("max_price DESC, seq ASC").
		Find(&rows).Error
	return rows, err
}

func (r *Repo) CountAllActiveProxyBids(ctx context.Context) (int64, error) {
	var n int64
	err := r.db.WithContext(ctx).Model(&ProxyBidRow{}).Where("status = ?", "ACTIVE").Count(&n).Error
	return n, err
}

func (r *Repo) MarkProxyBidsExhausted(ctx context.Context, auctionID string, userIDs []string, nowMs int64) error {
	if len(userIDs) == 0 {
		return nil
	}
	return r.db.WithContext(ctx).Model(&ProxyBidRow{}).
		Where("auction_id = ? AND user_id IN ? AND status = ?", auctionID, userIDs, "ACTIVE").
		Updates(map[string]any{"status": "EXHAUSTED", "updated_at": nowMs}).Error
}

func (r *Repo) IncrementProxyAutoBidCount(ctx context.Context, auctionID, userID string, delta int32, nowMs int64) error {
	if userID == "" || delta <= 0 {
		return nil
	}
	return r.db.WithContext(ctx).Model(&ProxyBidRow{}).
		Where("auction_id = ? AND user_id = ?", auctionID, userID).
		Updates(map[string]any{
			"auto_bid_count": gorm.Expr("auto_bid_count + ?", delta),
			"updated_at":     nowMs,
		}).Error
}

func (r *Repo) CancelProxyBid(ctx context.Context, auctionID, userID string, nowMs int64) (int64, error) {
	res := r.db.WithContext(ctx).Model(&ProxyBidRow{}).
		Where("auction_id = ? AND user_id = ? AND status = ?", auctionID, userID, "ACTIVE").
		Updates(map[string]any{"status": "CANCELLED", "updated_at": nowMs})
	return res.RowsAffected, res.Error
}

func (r *Repo) EndActiveProxyBidsByAuction(ctx context.Context, auctionID string, nowMs int64) error {
	return r.db.WithContext(ctx).Model(&ProxyBidRow{}).
		Where("auction_id = ? AND status = ?", auctionID, "ACTIVE").
		Updates(map[string]any{"status": "ENDED", "updated_at": nowMs}).Error
}
