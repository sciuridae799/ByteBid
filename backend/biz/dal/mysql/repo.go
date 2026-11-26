package mysql

import (
	"context"
	"errors"
	"time"

	"bytebid/backend/pkg/config"
	"bytebid/backend/pkg/errno"

	gormmysql "gorm.io/driver/mysql"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"gorm.io/gorm/logger"
)

type Repo struct {
	db *gorm.DB
}

func NewRepo(cfg *config.Config) (*Repo, error) {
	db, err := gorm.Open(gormmysql.Open(cfg.MySQLDSN()), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Warn),
	})
	if err != nil {
		return nil, err
	}
	sqlDB, err := db.DB()
	if err != nil {
		return nil, err
	}
	sqlDB.SetMaxOpenConns(cfg.MySQL.MaxOpenConns)
	sqlDB.SetMaxIdleConns(cfg.MySQL.MaxIdleConns)
	sqlDB.SetConnMaxLifetime(time.Duration(cfg.MySQL.ConnMaxLifetimeMin) * time.Minute)
	if err := sqlDB.Ping(); err != nil {
		return nil, err
	}
	return &Repo{db: db}, nil
}

func (r *Repo) Close() error {
	sqlDB, err := r.db.DB()
	if err != nil {
		return err
	}
	return sqlDB.Close()
}

func (r *Repo) CountProducts(ctx context.Context) (int64, error) {
	var n int64
	err := r.db.WithContext(ctx).Model(&ProductRow{}).Count(&n).Error
	return n, err
}

func (r *Repo) ListProducts(ctx context.Context) ([]ProductRow, error) {
	var rows []ProductRow
	err := r.db.WithContext(ctx).Order("created_at DESC").Find(&rows).Error
	return rows, err
}

func (r *Repo) GetProduct(ctx context.Context, id string) (*ProductRow, error) {
	var row ProductRow
	err := r.db.WithContext(ctx).First(&row, "id = ?", id).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, errno.ErrProductNotFound
	}
	return &row, err
}

func (r *Repo) CreateProductAndPreview(ctx context.Context, prod *ProductRow, preview *AuctionRow) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(prod).Error; err != nil {
			return err
		}
		return tx.Create(preview).Error
	})
}

func (r *Repo) ListTemplates(ctx context.Context) ([]RuleTemplateRow, error) {
	var rows []RuleTemplateRow
	err := r.db.WithContext(ctx).Order("created_at DESC").Find(&rows).Error
	return rows, err
}

func (r *Repo) CreateTemplate(ctx context.Context, row *RuleTemplateRow) error {
	return r.db.WithContext(ctx).Create(row).Error
}

func (r *Repo) DeleteTemplate(ctx context.Context, id string) error {
	return r.db.WithContext(ctx).Delete(&RuleTemplateRow{}, "id = ?", id).Error
}

func (r *Repo) ListAuctions(ctx context.Context) ([]AuctionRow, error) {
	var rows []AuctionRow
	err := r.db.WithContext(ctx).Order("created_at DESC").Find(&rows).Error
	return rows, err
}

func (r *Repo) ListLiveAuctions(ctx context.Context) ([]AuctionRow, error) {
	var rows []AuctionRow
	err := r.db.WithContext(ctx).Where("status = ?", "LIVE").Find(&rows).Error
	return rows, err
}

func (r *Repo) GetAuction(ctx context.Context, id string) (*AuctionRow, error) {
	var row AuctionRow
	err := r.db.WithContext(ctx).First(&row, "id = ?", id).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, errno.ErrAuctionNotFound
	}
	return &row, err
}

func (r *Repo) FindPreviewAuctionByProduct(ctx context.Context, productID string) (*AuctionRow, error) {
	var row AuctionRow
	err := r.db.WithContext(ctx).Where("product_id = ? AND status = ?", productID, "PREVIEW").First(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	return &row, err
}

func (r *Repo) SaveAuction(ctx context.Context, row *AuctionRow) error {
	return r.db.WithContext(ctx).Save(row).Error
}

func (r *Repo) ClearAllExplaining(ctx context.Context) error {
	return r.db.WithContext(ctx).Model(&AuctionRow{}).Where("is_explaining = ?", true).Update("is_explaining", false).Error
}

func (r *Repo) UpdateAuctionHotState(ctx context.Context, row *AuctionRow) error {
	return r.db.WithContext(ctx).Model(&AuctionRow{}).Where("id = ? AND version <= ?", row.ID, row.Version).Updates(map[string]any{
		"status":         row.Status,
		"is_explaining":  row.IsExplaining,
		"current_price":  row.CurrentPrice,
		"bid_count":      row.BidCount,
		"viewer_count":   row.ViewerCount,
		"leader_user_id": row.LeaderUserID,
		"leader_name":    row.LeaderName,
		"end_at":         row.EndAt,
		"ended_at":       row.EndedAt,
		"end_reason":     row.EndReason,
		"extended_count": row.ExtendedCount,
		"version":        row.Version,
	}).Error
}

func (r *Repo) InsertBidIgnoreDup(ctx context.Context, bid *BidRecordRow) error {
	return r.db.WithContext(ctx).
		Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "request_id"}}, DoNothing: true}).
		Create(bid).Error
}

func (r *Repo) ListRecentBids(ctx context.Context, limit int) ([]BidRecordRow, error) {
	var rows []BidRecordRow
	err := r.db.WithContext(ctx).Order("created_at DESC").Limit(limit).Find(&rows).Error
	return rows, err
}

func (r *Repo) CreateOrderIdempotent(ctx context.Context, ord *OrderRow) (*OrderRow, error) {
	err := r.db.WithContext(ctx).
		Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "auction_id"}}, DoNothing: true}).
		Create(ord).Error
	if err != nil {
		return nil, err
	}
	var existing OrderRow
	if err := r.db.WithContext(ctx).First(&existing, "auction_id = ?", ord.AuctionID).Error; err != nil {
		return nil, err
	}
	return &existing, nil
}

func (r *Repo) ListOrders(ctx context.Context) ([]OrderRow, error) {
	var rows []OrderRow
	err := r.db.WithContext(ctx).Order("created_at DESC").Find(&rows).Error
	return rows, err
}

func (r *Repo) GetOrder(ctx context.Context, id string) (*OrderRow, error) {
	var row OrderRow
	err := r.db.WithContext(ctx).First(&row, "id = ?", id).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, errno.ErrOrderNotFound
	}
	return &row, err
}

func (r *Repo) MarkOrderPaid(ctx context.Context, id, address string, paidAt int64) (*OrderRow, error) {
	updates := map[string]any{
		"status":  "PAID",
		"paid_at": paidAt,
	}
	if address != "" {
		updates["address"] = address
	}
	if err := r.db.WithContext(ctx).Model(&OrderRow{}).Where("id = ? AND status = ?", id, "PENDING_PAY").Updates(updates).Error; err != nil {
		return nil, err
	}
	return r.GetOrder(ctx, id)
}

func (r *Repo) CancelExpiredOrders(ctx context.Context, nowMs int64) (int64, error) {
	res := r.db.WithContext(ctx).Model(&OrderRow{}).
		Where("status = ? AND pay_deadline_at < ?", "PENDING_PAY", nowMs).
		Update("status", "CANCELLED")
	return res.RowsAffected, res.Error
}

func (r *Repo) CreateUser(ctx context.Context, u *DemoUserRow) error {
	return r.db.WithContext(ctx).Create(u).Error
}

func (r *Repo) TruncateAndSeed(
	ctx context.Context,
	products []ProductRow,
	templates []RuleTemplateRow,
	auctions []AuctionRow,
	bids []BidRecordRow,
	orders []OrderRow,
	users []DemoUserRow,
) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		for _, tbl := range []string{"bid_records", "orders", "auctions", "rule_templates", "products", "demo_users"} {
			if err := tx.Exec("DELETE FROM " + tbl).Error; err != nil {
				return err
			}
		}
		if len(products) > 0 {
			if err := tx.Create(&products).Error; err != nil {
				return err
			}
		}
		if len(templates) > 0 {
			if err := tx.Create(&templates).Error; err != nil {
				return err
			}
		}
		if len(auctions) > 0 {
			if err := tx.Create(&auctions).Error; err != nil {
				return err
			}
		}
		if len(bids) > 0 {
			if err := tx.Create(&bids).Error; err != nil {
				return err
			}
		}
		if len(orders) > 0 {
			if err := tx.Create(&orders).Error; err != nil {
				return err
			}
		}
		if len(users) > 0 {
			if err := tx.Create(&users).Error; err != nil {
				return err
			}
		}
		return nil
	})
}
