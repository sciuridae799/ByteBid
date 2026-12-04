package mysql

type ProductRow struct {
	ID              string `gorm:"column:id;primaryKey"`
	Title           string `gorm:"column:title"`
	Subtitle        string `gorm:"column:subtitle"`
	Category        string `gorm:"column:category"`
	Origin          string `gorm:"column:origin"`
	Spec            string `gorm:"column:spec"`
	Motif           string `gorm:"column:motif"`
	Gradient        string `gorm:"column:gradient"`
	Accent          string `gorm:"column:accent"`
	Badge           string `gorm:"column:badge"`
	ImageURL        string `gorm:"column:image_url"`
	ServiceTagsJSON string `gorm:"column:service_tags_json"`
	CreatedAt       int64  `gorm:"column:created_at"`
}

func (ProductRow) TableName() string { return "products" }

type RuleTemplateRow struct {
	ID             string `gorm:"column:id;primaryKey"`
	Name           string `gorm:"column:name"`
	Description    string `gorm:"column:description"`
	StartPrice     int64  `gorm:"column:start_price"`
	IncrementMode  string `gorm:"column:increment_mode"`
	FixedIncrement int64  `gorm:"column:fixed_increment"`
	BuyoutPrice    *int64 `gorm:"column:buyout_price"`
	DurationSec    int32  `gorm:"column:duration_sec"`
	ExtendSec      int32  `gorm:"column:extend_sec"`
	PayWindowSec   int32  `gorm:"column:pay_window_sec"`
	CreatedAt      int64  `gorm:"column:created_at"`
}

func (RuleTemplateRow) TableName() string { return "rule_templates" }

type AuctionRow struct {
	ID             string  `gorm:"column:id;primaryKey"`
	ProductID      string  `gorm:"column:product_id"`
	Status         string  `gorm:"column:status"`
	IsExplaining   bool    `gorm:"column:is_explaining"`
	StartPrice     int64   `gorm:"column:start_price"`
	IncrementMode  string  `gorm:"column:increment_mode"`
	FixedIncrement int64   `gorm:"column:fixed_increment"`
	BuyoutPrice    *int64  `gorm:"column:buyout_price"`
	DurationSec    int32   `gorm:"column:duration_sec"`
	ExtendSec      int32   `gorm:"column:extend_sec"`
	PayWindowSec   int32   `gorm:"column:pay_window_sec"`
	CurrentPrice   int64   `gorm:"column:current_price"`
	BidCount       int32   `gorm:"column:bid_count"`
	ViewerCount    int32   `gorm:"column:viewer_count"`
	LeaderUserID   *string `gorm:"column:leader_user_id"`
	LeaderName     *string `gorm:"column:leader_name"`
	StartedAt      *int64  `gorm:"column:started_at"`
	EndAt          *int64  `gorm:"column:end_at"`
	EndedAt        *int64  `gorm:"column:ended_at"`
	EndReason      *string `gorm:"column:end_reason"`
	ExtendedCount  int32   `gorm:"column:extended_count"`
	Version        int64   `gorm:"column:version"`
	CreatedAt      int64   `gorm:"column:created_at"`
}

func (AuctionRow) TableName() string { return "auctions" }

type BidRecordRow struct {
	ID              string `gorm:"column:id;primaryKey"`
	AuctionID       string `gorm:"column:auction_id"`
	UserID          string `gorm:"column:user_id"`
	UserName        string `gorm:"column:user_name"`
	Amount          int64  `gorm:"column:amount"`
	IsBuyout        bool   `gorm:"column:is_buyout"`
	TriggeredExtend bool   `gorm:"column:triggered_extend"`
	IsAutoBid       bool   `gorm:"column:is_auto_bid"`
	RequestID       string `gorm:"column:request_id"`
	CreatedAt       int64  `gorm:"column:created_at"`
}

func (BidRecordRow) TableName() string { return "bid_records" }

type OrderRow struct {
	ID            string `gorm:"column:id;primaryKey"`
	AuctionID     string `gorm:"column:auction_id"`
	ProductID     string `gorm:"column:product_id"`
	ProductTitle  string `gorm:"column:product_title"`
	WinnerUserID  string `gorm:"column:winner_user_id"`
	WinnerName    string `gorm:"column:winner_name"`
	FinalPrice    int64  `gorm:"column:final_price"`
	Status        string `gorm:"column:status"`
	PayDeadlineAt int64  `gorm:"column:pay_deadline_at"`
	PaidAt        *int64 `gorm:"column:paid_at"`
	Address       string `gorm:"column:address"`
	CreatedAt     int64  `gorm:"column:created_at"`
}

func (OrderRow) TableName() string { return "orders" }

type DemoUserRow struct {
	ID         string `gorm:"column:id;primaryKey"`
	Name       string `gorm:"column:name"`
	AvatarBg   string `gorm:"column:avatar_bg"`
	AvatarText string `gorm:"column:avatar_text"`
	CreatedAt  int64  `gorm:"column:created_at"`
}

func (DemoUserRow) TableName() string { return "demo_users" }

type UserRow struct {
	ID           string `gorm:"column:id;primaryKey"`
	Username     string `gorm:"column:username;uniqueIndex"`
	DisplayName  string `gorm:"column:display_name"`
	PasswordHash string `gorm:"column:password_hash"`
	Role         string `gorm:"column:role"`
	AvatarBg     string `gorm:"column:avatar_bg"`
	AvatarText   string `gorm:"column:avatar_text"`
	IsDemo       bool   `gorm:"column:is_demo"`
	CreatedAt    int64  `gorm:"column:created_at"`
}

func (UserRow) TableName() string { return "users" }

type ProxyBidRow struct {
	ID           string `gorm:"column:id;primaryKey"`
	AuctionID    string `gorm:"column:auction_id"`
	UserID       string `gorm:"column:user_id"`
	UserName     string `gorm:"column:user_name"`
	MaxPrice     int64  `gorm:"column:max_price"`
	Seq          int64  `gorm:"column:seq"`
	Status       string `gorm:"column:status"`
	AutoBidCount int32  `gorm:"column:auto_bid_count"`
	CreatedAt    int64  `gorm:"column:created_at"`
	UpdatedAt    int64  `gorm:"column:updated_at"`
}

func (ProxyBidRow) TableName() string { return "proxy_bids" }
