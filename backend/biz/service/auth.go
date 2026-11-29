package service

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"regexp"
	"strings"
	"sync"
	"time"

	"bytebid/backend/biz/dal/mysql"
	usrpb "bytebid/backend/biz/model/bytebid/user"
	"bytebid/backend/pkg/errno"

	"golang.org/x/crypto/bcrypt"
)

var (
	defaultPassOnce sync.Once
	defaultPassHash string
	usernameRe      = regexp.MustCompile(`^[a-zA-Z0-9_]{3,32}$`)
	avatarPool      = []string{
		"from-emerald-500 to-teal-500",
		"from-amber-500 to-orange-500",
		"from-pink-500 to-rose-500",
		"from-indigo-500 to-blue-500",
		"from-cyan-500 to-sky-500",
	}
)

type LoadTestAccountToken struct {
	ID       string `json:"id"`
	Username string `json:"username"`
	Name     string `json:"name"`
	Token    string `json:"token"`
}

type AccountStats struct {
	RealCount     int64 `json:"realCount"`
	LoadTestCount int64 `json:"loadtestCount"`
}

type CleanupLoadTestResult struct {
	DeletedUsers  int64 `json:"deletedUsers"`
	DeletedBids   int64 `json:"deletedBids"`
	DeletedOrders int64 `json:"deletedOrders"`
}

func getDefaultPasswordHash() string {
	defaultPassOnce.Do(func() {
		h, err := bcrypt.GenerateFromPassword([]byte("123456"), bcrypt.DefaultCost)
		if err != nil {
			panic(err)
		}
		defaultPassHash = string(h)
	})
	return defaultPassHash
}

func buildDefaultAuthUsers() []mysql.UserRow {
	now := time.Now().UnixMilli()
	hash := getDefaultPasswordHash()
	return []mysql.UserRow{
		{
			ID: "u_merchant", Username: "anchor", DisplayName: "ByteBid 主播中控",
			PasswordHash: hash, Role: "MERCHANT",
			AvatarBg: "from-blue-600 to-indigo-600", AvatarText: "播", IsDemo: true, CreatedAt: now - 60000,
		},
		{
			ID: "u_lin", Username: "lin", DisplayName: "林晓微",
			PasswordHash: hash, Role: "BUYER",
			AvatarBg: "from-rose-500 to-orange-500", AvatarText: "林", IsDemo: true, CreatedAt: now - 50000,
		},
		{
			ID: "u_chen", Username: "chen", DisplayName: "陈墨轩",
			PasswordHash: hash, Role: "BUYER",
			AvatarBg: "from-blue-500 to-cyan-500", AvatarText: "陈", IsDemo: true, CreatedAt: now - 40000,
		},
		{
			ID: "u_su", Username: "su", DisplayName: "苏婉晴",
			PasswordHash: hash, Role: "BUYER",
			AvatarBg: "from-violet-500 to-fuchsia-500", AvatarText: "苏", IsDemo: true, CreatedAt: now - 30000,
		},
		{
			ID: "u_zhou", Username: "zhou", DisplayName: "周景明",
			PasswordHash: hash, Role: "BUYER",
			AvatarBg: "from-emerald-500 to-teal-500", AvatarText: "周", IsDemo: true, CreatedAt: now - 20000,
		},
		{
			ID: "u_tang", Username: "tang", DisplayName: "唐诗雅",
			PasswordHash: hash, Role: "BUYER",
			AvatarBg: "from-amber-500 to-orange-500", AvatarText: "唐", IsDemo: true, CreatedAt: now - 10000,
		},
	}
}

func (s *AuctionService) EnsureDefaultUsers(ctx context.Context) error {
	return s.repo.UpsertDefaultUsers(ctx, buildDefaultAuthUsers())
}

// ListDemoAccounts serves GET /api/v1/auth/accounts (real persistent accounts, excluding loadtest fixtures).
func (s *AuctionService) ListDemoAccounts(ctx context.Context) (*usrpb.DemoAccountsResp, error) {
	rows, err := s.repo.ListAccounts(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]*usrpb.UserProfile, 0, len(rows))
	for i := range rows {
		out = append(out, toUserProfileDTO(&rows[i]))
	}
	return &usrpb.DemoAccountsResp{Accounts: out}, nil
}

func (s *AuctionService) Register(ctx context.Context, req *usrpb.RegisterReq) (*usrpb.AuthResp, error) {
	username := strings.ToLower(strings.TrimSpace(req.Username))
	name := strings.TrimSpace(req.Name)
	password := req.Password
	if !usernameRe.MatchString(username) || len(password) < 4 || len(password) > 64 || name == "" {
		return nil, errno.ErrInvalidParam
	}
	if strings.HasPrefix(username, "lt_buyer_") {
		return nil, errno.ErrInvalidParam
	}

	role := "BUYER"
	if req.Role != nil {
		r := strings.ToUpper(strings.TrimSpace(*req.Role))
		if r == "MERCHANT" || r == "BUYER" {
			role = r
		}
	}

	if _, err := s.repo.GetUserByUsername(ctx, username); err == nil {
		return nil, errno.ErrUserExists
	} else if !errors.Is(err, errno.ErrUserNotFound) {
		return nil, err
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return nil, err
	}

	runes := []rune(name)
	avatarText := string(runes[0])
	avatarBg := avatarPool[int(time.Now().UnixNano()%int64(len(avatarPool)))]
	if role == "MERCHANT" {
		avatarBg = "from-blue-600 to-indigo-600"
	}

	row := &mysql.UserRow{
		ID:           genID("u"),
		Username:     username,
		DisplayName:  name,
		PasswordHash: string(hash),
		Role:         role,
		AvatarBg:     avatarBg,
		AvatarText:   avatarText,
		IsDemo:       false,
		CreatedAt:    time.Now().UnixMilli(),
	}
	if err := s.repo.CreateAuthUser(ctx, row); err != nil {
		return nil, err
	}
	return s.issueAuthResp(row)
}

func (s *AuctionService) Login(ctx context.Context, req *usrpb.LoginReq) (*usrpb.AuthResp, error) {
	username := strings.ToLower(strings.TrimSpace(req.Username))
	if username == "" || req.Password == "" {
		return nil, errno.ErrInvalidCreds
	}
	row, err := s.repo.GetUserByUsername(ctx, username)
	if err != nil {
		if errors.Is(err, errno.ErrUserNotFound) {
			return nil, errno.ErrInvalidCreds
		}
		return nil, err
	}
	if err := bcrypt.CompareHashAndPassword([]byte(row.PasswordHash), []byte(req.Password)); err != nil {
		return nil, errno.ErrInvalidCreds
	}
	return s.issueAuthResp(row)
}

func (s *AuctionService) QuickLogin(ctx context.Context, req *usrpb.QuickLoginReq) (*usrpb.AuthResp, error) {
	uid := strings.TrimSpace(req.UserId)
	if uid == "" || strings.HasPrefix(uid, mysql.LoadTestUserIDPrefix) {
		return nil, errno.ErrForbidden
	}
	row, err := s.repo.GetUserByID(ctx, uid)
	if err != nil {
		return nil, err
	}
	return s.issueAuthResp(row)
}

func (s *AuctionService) GetMe(ctx context.Context, userID string) (*usrpb.UserProfile, error) {
	row, err := s.repo.GetUserByID(ctx, userID)
	if err != nil {
		return nil, err
	}
	return toUserProfileDTO(row), nil
}

// SeedLoadTestAccounts bulk-creates N real temporary buyer rows in MySQL and issues real HS256 JWTs for 1-VU-1-User load testing.
func (s *AuctionService) SeedLoadTestAccounts(ctx context.Context, count int) ([]LoadTestAccountToken, error) {
	if count < 1 {
		count = 20
	}
	if count > 500 {
		count = 500
	}
	hash := getDefaultPasswordHash()
	now := time.Now().UnixMilli()
	rows := make([]mysql.UserRow, 0, count)
	for i := 1; i <= count; i++ {
		rows = append(rows, mysql.UserRow{
			ID:           fmt.Sprintf("%s%04d", mysql.LoadTestUserIDPrefix, i),
			Username:     fmt.Sprintf("lt_buyer_%04d", i),
			DisplayName:  fmt.Sprintf("压测买家%04d", i),
			PasswordHash: hash,
			Role:         "BUYER",
			AvatarBg:     avatarPool[i%len(avatarPool)],
			AvatarText:   "测",
			IsDemo:       false,
			CreatedAt:    now + int64(i),
		})
	}
	if err := s.repo.SeedLoadTestUsers(ctx, rows); err != nil {
		return nil, err
	}

	out := make([]LoadTestAccountToken, 0, count)
	for i := range rows {
		tok, err := s.jwtMgr.Sign(rows[i].ID, rows[i].Username, rows[i].DisplayName, rows[i].Role)
		if err != nil {
			return nil, err
		}
		out = append(out, LoadTestAccountToken{
			ID:       rows[i].ID,
			Username: rows[i].Username,
			Name:     rows[i].DisplayName,
			Token:    tok,
		})
	}
	slog.Info("loadtest accounts seeded", "count", count)
	return out, nil
}

func (s *AuctionService) GetAccountStats(ctx context.Context) (*AccountStats, error) {
	realCnt, ltCnt, err := s.repo.CountAccountStats(ctx)
	if err != nil {
		return nil, err
	}
	return &AccountStats{RealCount: realCnt, LoadTestCount: ltCnt}, nil
}

func (s *AuctionService) CleanupLoadTestAccounts(ctx context.Context) (*CleanupLoadTestResult, error) {
	u, b, o, err := s.repo.CleanupLoadTestData(ctx)
	if err != nil {
		return nil, err
	}
	s.publishDomainEvent("DEMO_RESET")
	slog.Info("loadtest accounts cleaned up", "users", u, "bids", b, "orders", o)
	return &CleanupLoadTestResult{
		DeletedUsers:  u,
		DeletedBids:   b,
		DeletedOrders: o,
	}, nil
}

func (s *AuctionService) issueAuthResp(row *mysql.UserRow) (*usrpb.AuthResp, error) {
	token, err := s.jwtMgr.Sign(row.ID, row.Username, row.DisplayName, row.Role)
	if err != nil {
		return nil, err
	}
	return &usrpb.AuthResp{
		Token: token,
		User:  toUserProfileDTO(row),
	}, nil
}

func toUserProfileDTO(r *mysql.UserRow) *usrpb.UserProfile {
	return &usrpb.UserProfile{
		ID:         r.ID,
		Username:   r.Username,
		Name:       r.DisplayName,
		Role:       r.Role,
		AvatarBg:   r.AvatarBg,
		AvatarText: r.AvatarText,
	}
}
