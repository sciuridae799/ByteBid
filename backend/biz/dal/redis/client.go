package redis

import (
	"context"
	_ "embed"
	"encoding/json"
	"fmt"
	"strconv"
	"time"

	"bytebid/backend/biz/dal/mysql"
	"bytebid/backend/pkg/config"
	"bytebid/backend/pkg/obs"

	goredis "github.com/redis/go-redis/v9"
)

//go:embed place_bid.lua
var placeBidScriptSrc string

//go:embed settle_auction.lua
var settleAuctionScriptSrc string

type Client struct {
	RDB          *goredis.Client
	prefix       string
	placeBidLua  *goredis.Script
	settleAucLua *goredis.Script
}

func (c *Client) KeyActiveEnds() string      { return c.prefix + "bb:active_ends" }
func (c *Client) KeyBidStream() string       { return c.prefix + "bb:bid_stream" }
func (c *Client) KeyEventsChan() string      { return c.prefix + "bb:events" }
func (c *Client) StreamGroup() string        { return c.prefix + "bytebid-db-writers" }
func (c *Client) KeyAuction(id string) string { return c.prefix + "bb:auc:" + id }
func (c *Client) KeyIdem(reqID string) string { return c.prefix + "bb:idem:" + reqID }

func NewClient(cfg *config.Config) (*Client, error) {
	rdb := goredis.NewClient(&goredis.Options{
		Addr:     cfg.RedisAddr(),
		Password: cfg.Redis.Password,
		DB:       cfg.Redis.DB,
		PoolSize: cfg.Redis.PoolSize,
	})
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := rdb.Ping(ctx).Err(); err != nil {
		return nil, fmt.Errorf("redis ping failed: %w", err)
	}
	c := &Client{
		RDB:          rdb,
		prefix:       cfg.Redis.KeyPrefix,
		placeBidLua:  goredis.NewScript(placeBidScriptSrc),
		settleAucLua: goredis.NewScript(settleAuctionScriptSrc),
	}
	// Ensure Stream consumer group exists
	_ = rdb.XGroupCreateMkStream(ctx, c.KeyBidStream(), c.StreamGroup(), "$").Err()
	return c, nil
}

func (c *Client) Close() error { return c.RDB.Close() }

func (c *Client) LoadAuctionHotState(ctx context.Context, row *mysql.AuctionRow) error {
	buyout := int64(0)
	if row.BuyoutPrice != nil {
		buyout = *row.BuyoutPrice
	}
	endAt := int64(0)
	if row.EndAt != nil {
		endAt = *row.EndAt
	}
	startedAt := int64(0)
	if row.StartedAt != nil {
		startedAt = *row.StartedAt
	}
	leaderID := ""
	if row.LeaderUserID != nil {
		leaderID = *row.LeaderUserID
	}
	leaderName := ""
	if row.LeaderName != nil {
		leaderName = *row.LeaderName
	}
	isExp := "0"
	if row.IsExplaining {
		isExp = "1"
	}

	pipe := c.RDB.Pipeline()
	pipe.HSet(ctx, c.KeyAuction(row.ID),
		"status", row.Status,
		"is_explaining", isExp,
		"start_price", row.StartPrice,
		"inc_mode", row.IncrementMode,
		"fixed_inc", row.FixedIncrement,
		"buyout_price", buyout,
		"duration_sec", row.DurationSec,
		"extend_sec", row.ExtendSec,
		"current_price", row.CurrentPrice,
		"bid_count", row.BidCount,
		"viewer_count", row.ViewerCount,
		"leader_user_id", leaderID,
		"leader_name", leaderName,
		"started_at", startedAt,
		"end_at", endAt,
		"ended_at", 0,
		"end_reason", "",
		"extended_count", row.ExtendedCount,
		"version", row.Version,
	)
	if row.Status == "LIVE" && endAt > 0 {
		pipe.ZAdd(ctx, c.KeyActiveEnds(), goredis.Z{Score: float64(endAt), Member: row.ID})
	} else {
		pipe.ZRem(ctx, c.KeyActiveEnds(), row.ID)
	}
	_, err := pipe.Exec(ctx)
	return err
}

func (c *Client) UpdateExplaining(ctx context.Context, auctionID string, explaining bool) error {
	v := "0"
	if explaining {
		v = "1"
	}
	return c.RDB.HSet(ctx, c.KeyAuction(auctionID), "is_explaining", v).Err()
}

type LuaBidOutcome struct {
	Accepted        bool
	RejectCode      string
	RejectReason    string
	IsBuyout        bool
	TriggeredExtend bool
	NewEndAt        int64
	NewVersion      int64
	PrevLeaderID    string
	NewBidCount     int32
	NewExtendedCnt  int32
	NewViewerCnt    int32
}

func (c *Client) PlaceBidAtomic(
	ctx context.Context,
	auctionID, bidID, userID, userName string,
	amount int64,
	requestID string,
	nowMs int64,
) (*LuaBidOutcome, error) {
	start := time.Now()
	res, err := c.placeBidLua.Run(ctx, c.RDB,
		[]string{c.KeyAuction(auctionID), c.KeyIdem(requestID), c.KeyActiveEnds(), c.KeyBidStream()},
		auctionID, bidID, userID, userName, amount, requestID, nowMs,
	).StringSlice()
	obs.BidLuaDuration.Observe(time.Since(start).Seconds())
	if err != nil {
		obs.BidTotal.WithLabelValues("error").Inc()
		return nil, err
	}
	if len(res) < 2 {
		return nil, fmt.Errorf("unexpected lua response: %v", res)
	}
	if res[0] != "OK" {
		code := res[1]
		reason := ""
		if len(res) >= 3 {
			reason = res[2]
		}
		obs.BidTotal.WithLabelValues("rejected_" + code).Inc()
		return &LuaBidOutcome{Accepted: false, RejectCode: code, RejectReason: reason}, nil
	}

	out := &LuaBidOutcome{
		Accepted:        true,
		IsBuyout:        res[1] == "1",
		TriggeredExtend: res[2] == "1",
		NewEndAt:        parseI64(res[3]),
		NewVersion:      parseI64(res[4]),
		PrevLeaderID:    res[5],
		NewBidCount:     int32(parseI64(res[6])),
		NewExtendedCnt:  int32(parseI64(res[7])),
		NewViewerCnt:    int32(parseI64(res[8])),
	}
	if out.IsBuyout {
		obs.BidTotal.WithLabelValues("buyout").Inc()
	} else {
		obs.BidTotal.WithLabelValues("accepted").Inc()
	}
	if out.TriggeredExtend {
		obs.AntiSnipeExtendsTotal.Inc()
	}
	return out, nil
}

type LuaSettleOutcome struct {
	Settled       bool
	SkipReason    string
	FinalStatus   string
	CurrentPrice  int64
	BidCount      int32
	LeaderUserID  string
	LeaderName    string
	EndAt         int64
	ExtendedCount int32
	Version       int64
	ViewerCount   int32
}

func (c *Client) SettleAuctionAtomic(ctx context.Context, auctionID, reason string, nowMs int64) (*LuaSettleOutcome, error) {
	res, err := c.settleAucLua.Run(ctx, c.RDB,
		[]string{c.KeyAuction(auctionID), c.KeyActiveEnds()},
		auctionID, reason, nowMs,
	).StringSlice()
	if err != nil {
		return nil, err
	}
	if len(res) < 2 || res[0] != "SETTLED" {
		skip := "unknown"
		if len(res) >= 2 {
			skip = res[1]
		}
		return &LuaSettleOutcome{Settled: false, SkipReason: skip}, nil
	}
	return &LuaSettleOutcome{
		Settled:       true,
		FinalStatus:   res[1],
		CurrentPrice:  parseI64(res[2]),
		BidCount:      int32(parseI64(res[3])),
		LeaderUserID:  res[4],
		LeaderName:    res[5],
		EndAt:         parseI64(res[6]),
		ExtendedCount: int32(parseI64(res[7])),
		Version:       parseI64(res[8]),
		ViewerCount:   int32(parseI64(res[9])),
	}, nil
}

func (c *Client) PopDueAuctions(ctx context.Context, nowMs int64) ([]string, error) {
	return c.RDB.ZRangeByScore(ctx, c.KeyActiveEnds(), &goredis.ZRangeBy{
		Min: "-inf",
		Max: strconv.FormatInt(nowMs, 10),
	}).Result()
}

func (c *Client) PublishEvent(ctx context.Context, payload any) error {
	b, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	return c.RDB.Publish(ctx, c.KeyEventsChan(), b).Err()
}

func (c *Client) FlushAuctionKeys(ctx context.Context) error {
	iter := c.RDB.Scan(ctx, 0, c.prefix+"bb:*", 500).Iterator()
	var keys []string
	for iter.Next(ctx) {
		keys = append(keys, iter.Val())
	}
	if len(keys) > 0 {
		if err := c.RDB.Del(ctx, keys...).Err(); err != nil {
			return err
		}
	}
	_ = c.RDB.XGroupCreateMkStream(ctx, c.KeyBidStream(), c.StreamGroup(), "$").Err()
	return nil
}

func parseI64(s string) int64 {
	n, _ := strconv.ParseInt(s, 10, 64)
	return n
}
