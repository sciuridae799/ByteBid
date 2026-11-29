package mysql

import (
	"context"
	"errors"

	"bytebid/backend/pkg/errno"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const LoadTestUserIDPrefix = "lt_u_"

func (r *Repo) UpsertDefaultUsers(ctx context.Context, users []UserRow) error {
	if len(users) == 0 {
		return nil
	}
	return r.db.WithContext(ctx).
		Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "id"}}, DoNothing: true}).
		Create(&users).Error
}

// ListAccounts returns all real persistent accounts (excluding temporary loadtest accounts).
func (r *Repo) ListAccounts(ctx context.Context) ([]UserRow, error) {
	var rows []UserRow
	err := r.db.WithContext(ctx).
		Where("id NOT LIKE ?", LoadTestUserIDPrefix+"%").
		Order("CASE WHEN role = 'MERCHANT' THEN 0 ELSE 1 END, created_at ASC").
		Find(&rows).Error
	return rows, err
}

func (r *Repo) ListBotBuyers(ctx context.Context) ([]UserRow, error) {
	var rows []UserRow
	err := r.db.WithContext(ctx).
		Where("id NOT LIKE ? AND role = ?", LoadTestUserIDPrefix+"%", "BUYER").
		Order("created_at ASC").
		Limit(20).
		Find(&rows).Error
	return rows, err
}

func (r *Repo) GetUserByID(ctx context.Context, id string) (*UserRow, error) {
	var row UserRow
	err := r.db.WithContext(ctx).First(&row, "id = ?", id).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, errno.ErrUserNotFound
	}
	return &row, err
}

func (r *Repo) GetUserByUsername(ctx context.Context, username string) (*UserRow, error) {
	var row UserRow
	err := r.db.WithContext(ctx).First(&row, "username = ?", username).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, errno.ErrUserNotFound
	}
	return &row, err
}

func (r *Repo) CreateAuthUser(ctx context.Context, u *UserRow) error {
	return r.db.WithContext(ctx).Create(u).Error
}

func (r *Repo) SeedLoadTestUsers(ctx context.Context, users []UserRow) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("id LIKE ?", LoadTestUserIDPrefix+"%").Delete(&UserRow{}).Error; err != nil {
			return err
		}
		if len(users) == 0 {
			return nil
		}
		return tx.CreateInBatches(&users, 100).Error
	})
}

func (r *Repo) CountAccountStats(ctx context.Context) (realCount int64, loadtestCount int64, err error) {
	if err = r.db.WithContext(ctx).Model(&UserRow{}).
		Where("id NOT LIKE ?", LoadTestUserIDPrefix+"%").
		Count(&realCount).Error; err != nil {
		return
	}
	if err = r.db.WithContext(ctx).Model(&UserRow{}).
		Where("id LIKE ?", LoadTestUserIDPrefix+"%").
		Count(&loadtestCount).Error; err != nil {
		return
	}
	return
}

func (r *Repo) CleanupLoadTestData(ctx context.Context) (deletedUsers, deletedBids, deletedOrders int64, err error) {
	err = r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		resBids := tx.Where("user_id LIKE ?", LoadTestUserIDPrefix+"%").Delete(&BidRecordRow{})
		if resBids.Error != nil {
			return resBids.Error
		}
		deletedBids = resBids.RowsAffected

		resOrders := tx.Where("winner_user_id LIKE ?", LoadTestUserIDPrefix+"%").Delete(&OrderRow{})
		if resOrders.Error != nil {
			return resOrders.Error
		}
		deletedOrders = resOrders.RowsAffected

		resUsers := tx.Where("id LIKE ?", LoadTestUserIDPrefix+"%").Delete(&UserRow{})
		if resUsers.Error != nil {
			return resUsers.Error
		}
		deletedUsers = resUsers.RowsAffected
		return nil
	})
	return
}
