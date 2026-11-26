package mysql

import (
	"context"
	"errors"

	"bytebid/backend/pkg/errno"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

func (r *Repo) UpsertDefaultUsers(ctx context.Context, users []UserRow) error {
	if len(users) == 0 {
		return nil
	}
	return r.db.WithContext(ctx).
		Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "id"}}, DoNothing: true}).
		Create(&users).Error
}

func (r *Repo) ListDemoUsers(ctx context.Context) ([]UserRow, error) {
	var rows []UserRow
	err := r.db.WithContext(ctx).
		Where("is_demo = ?", true).
		Order("CASE WHEN role = 'MERCHANT' THEN 0 ELSE 1 END, created_at ASC").
		Find(&rows).Error
	return rows, err
}

func (r *Repo) ListBotBuyers(ctx context.Context) ([]UserRow, error) {
	var rows []UserRow
	err := r.db.WithContext(ctx).
		Where("is_demo = ? AND role = ?", true, "BUYER").
		Order("created_at ASC").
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
