package redis

import (
	"context"
	_ "embed"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"time"

	"bytebid/backend/biz/dal/mysql"
	"bytebid/backend/pkg/config"
	"bytebid/backend/pkg/obs"

	goredis "github.com/redis/go-redis/v9"
)

//go:embed place_bid.lua
var placeBidScriptSrc string

//go:embed set_proxy_bid.lua
var setProxyBidScriptSrc string

//go:embed settle_auction.lua
var settleAuctionScriptSrc string

type Client struct {
	RDB            *goredis.Client
	prefix         string
	placeBidLua    *goredis.Script
	setProxyBidLua *goredis.Script
	settleAucLua   *goredis.Script
}

func (c *Client) KeyActiveEnds() string          { return c.prefix + "bb:active_ends" }
func (c *Client) KeyBidStream() string           { return c.prefix + "bb:bid_stream" }
func (c *Client) KeyEventsChan() string          { return c.prefix + "bb:events" }
func (c *Client) StreamGroup() string            { return c.prefix + "bytebid-db-writers" }
func (c *Client) KeyAuction(id string) string    { return c.prefix + "bb:auc:" + id }
func (c *Client) KeyIdem(reqID string) string    { return c.prefix + "bb:idem:" + reqID }
func (c *Client) KeyProxyRank(id string) string  { return c.prefix + "bb:proxy_rank:" + id }
func (c *Client) KeyProxyMeta(id string) string  { return c.prefix + "bb:proxy_meta:" + id }
func (c *Client) KeyProxySeq() string            { return c.prefix + "bb:proxy_seq" }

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
		RDB:            rdb,
		prefix:         cfg.Redis.KeyPrefix,
		placeBidLua:    goredis.NewScript(placeBidScriptSrc),
		setProxyBidLua: goredis.NewScript(setProxyBidScriptSrc),
		settleAucLua:   goredis.NewScript(settleAuctionScriptSrc),
	}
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

func (c *Client) LoadProxyBids(ctx context.Context, auctionIDs []string, rows []mysql.ProxyBidRow) error {
	pipe := c.RDB.Pipeline()
	for _, aid := range auctionIDs {
		pipe.Del(ctx, c.KeyProxyRank(aid), c.KeyProxyMeta(aid))
	}
	var maxSeq int64
	for _, r := range rows {
		if r.Status != "ACTIVE" {
			continue
		}
		meta := fmt.Sprintf("%d|%d|%s", r.MaxPrice, r.Seq, r.UserName)
		pipe.ZAdd(ctx, c.KeyProxyRank(r.AuctionID), goredis.Z{Score: float64(r.MaxPrice), Member: r.UserID})
		pipe.HSet(ctx, c.KeyProxyMeta(r.AuctionID), r.UserID, meta)
		if r.Seq > maxSeq {
			maxSeq = r.Seq
		}
	}
	if _, err := pipe.Exec(ctx); err != nil {
		return err
	}
	if maxSeq > 0 {
		cur, _ := c.RDB.Get(ctx, c.KeyProxySeq()).Int64()
		if cur < maxSeq {
			_ = c.RDB.Set(ctx, c.KeyProxySeq(), maxSeq, 0).Err()
		}
	}
	return nil
}

func (c *Client) RemoveProxyBid(ctx context.Context, auctionID, userID string) (int32, error) {
	pipe := c.RDB.Pipeline()
	pipe.ZRem(ctx, c.KeyProxyRank(auctionID), userID)
	pipe.HDel(ctx, c.KeyProxyMeta(auctionID), userID)
	cardCmd := pipe.ZCard(ctx, c.KeyProxyRank(auctionID))
	if _, err := pipe.Exec(ctx); err != nil {
		return 0, err
	}
	cnt, _ := cardCmd.Result()
	return int32(cnt), nil
}

func (c *Client) ClearProxyBids(ctx context.Context, auctionID string) error {
	return c.RDB.Del(ctx, c.KeyProxyRank(auctionID), c.KeyProxyMeta(auctionID)).Err()
}

func (c *Client) UpdateExplaining(ctx context.Context, auctionID string, explaining bool) error {
	v := "0"
	if explaining {
		v = "1"
	}
	return c.RDB.HSet(ctx, c.KeyAuction(auctionID), "is_explaining", v).Err()
}

type LuaEmittedBid struct {
	ID              string `json:"id"`
	UserID          string `json:"userId"`
	UserName        string `json:"userName"`
	Amount          int64  `json:"amount"`
	IsBuyout        bool   `json:"isBuyout"`
	TriggeredExtend bool   `json:"triggeredExtend"`
	CreatedAt       int64  `json:"createdAt"`
}

type LuaBidOutcome struct {
	Accepted              bool           `json:"accepted"`
	RejectCode            string         `json:"code"`
	RejectReason          string         `json:"reason"`
	ManualIsBuyout        bool           `json:"manualIsBuyout"`
	ManualTriggeredExtend bool           `json:"manualTriggeredExtend"`
	FinalIsBuyout         bool           `json:"finalIsBuyout"`
	FinalPrice            int64          `json:"finalPrice"`
	FinalLeaderID         string         `json:"finalLeaderId"`
	FinalLeaderName       string         `json:"finalLeaderName"`
	PrevLeaderID          string         `json:"prevLeaderId"`
	NewEndAt              int64          `json:"newEndAt"`
	NewVersion            int64          `json:"newVersion"`
	NewBidCount           int32          `json:"newBidCount"`
	NewExtendedCnt        int32          `json:"newExtendedCount"`
	NewViewerCnt          int32          `json:"newViewerCount"`
	ProxyCount            int32          `json:"proxyCount"`
	EndedAllProxies       bool           `json:"endedAllProxies"`
	ExhaustedCsv          string         `json:"exhaustedCsv"`
	ExhaustedUserIDs      []string       `json:"-"`
	AutoBid               *LuaEmittedBid `json:"autoBid"`
}

func splitCSV(s string) []string {
	s = strings.TrimSpace(s)
	if s == "" {
		return nil
	}
	parts := strings.Split(s, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if t := strings.TrimSpace(p); t != "" {
			out = append(out, t)
		}
	}
	return out
}

func (c *Client) PlaceBidAtomic(
	ctx context.Context,
	auctionID, bidID, autoBidID, userID, userName string,
	amount int64,
	requestID string,
	nowMs int64,
) (*LuaBidOutcome, error) {
	start := time.Now()
	raw, err := c.placeBidLua.Run(ctx, c.RDB,
		[]string{
			c.KeyAuction(auctionID),
			c.KeyIdem(requestID),
			c.KeyActiveEnds(),
			c.KeyBidStream(),
			c.KeyProxyRank(auctionID),
			c.KeyProxyMeta(auctionID),
		},
		auctionID, bidID, userID, userName, amount, requestID, nowMs, autoBidID,
	).Text()
	obs.BidLuaDuration.Observe(time.Since(start).Seconds())
	if err != nil {
		obs.BidTotal.WithLabelValues("error").Inc()
		return nil, err
	}

	var out LuaBidOutcome
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		obs.BidTotal.WithLabelValues("error").Inc()
		return nil, fmt.Errorf("parse place_bid lua json: %w (%s)", err, raw)
	}
	if !out.Accepted {
		obs.BidTotal.WithLabelValues("rejected_" + out.RejectCode).Inc()
		return &out, nil
	}
	out.ExhaustedUserIDs = splitCSV(out.ExhaustedCsv)

	if out.ManualIsBuyout {
		obs.BidTotal.WithLabelValues("buyout").Inc()
	} else {
		obs.BidTotal.WithLabelValues("accepted").Inc()
	}
	if out.ManualTriggeredExtend || (out.AutoBid != nil && out.AutoBid.TriggeredExtend) {
		obs.AntiSnipeExtendsTotal.Inc()
	}
	if out.AutoBid != nil {
		if out.AutoBid.IsBuyout {
			obs.AutoBidTotal.WithLabelValues("buyout").Inc()
		} else {
			obs.AutoBidTotal.WithLabelValues("normal").Inc()
		}
	}
	if len(out.ExhaustedUserIDs) > 0 {
		obs.AutoBidTotal.WithLabelValues("exhausted").Add(float64(len(out.ExhaustedUserIDs)))
	}
	return &out, nil
}

type LuaProxyOutcome struct {
	Ok               bool           `json:"ok"`
	Code             string         `json:"code"`
	Reason           string         `json:"reason"`
	MyStatus         string         `json:"myStatus"`
	MySeq            int64          `json:"mySeq"`
	TieLost          bool           `json:"tieLost"`
	MyAutoInc        int32          `json:"myAutoInc"`
	OtherAutoUserID  string         `json:"otherAutoUserId"`
	OtherAutoInc     int32          `json:"otherAutoInc"`
	FinalIsBuyout    bool           `json:"finalIsBuyout"`
	FinalPrice       int64          `json:"finalPrice"`
	FinalLeaderID    string         `json:"finalLeaderId"`
	FinalLeaderName  string         `json:"finalLeaderName"`
	PrevLeaderID     string         `json:"prevLeaderId"`
	NewEndAt         int64          `json:"newEndAt"`
	NewVersion       int64          `json:"newVersion"`
	NewBidCount      int32          `json:"newBidCount"`
	NewExtendedCnt   int32          `json:"newExtendedCount"`
	NewViewerCnt     int32          `json:"newViewerCount"`
	ProxyCount       int32          `json:"proxyCount"`
	EndedAllProxies  bool           `json:"endedAllProxies"`
	ExhaustedCsv     string         `json:"exhaustedCsv"`
	ExhaustedUserIDs []string       `json:"-"`
	Bid1             *LuaEmittedBid `json:"bid1"`
	Bid2             *LuaEmittedBid `json:"bid2"`
}

func (c *Client) SetProxyBidAtomic(
	ctx context.Context,
	auctionID, userID, userName string,
	maxPrice int64,
	requestID string,
	nowMs int64,
	bidID1, bidID2 string,
) (*LuaProxyOutcome, error) {
	start := time.Now()
	raw, err := c.setProxyBidLua.Run(ctx, c.RDB,
		[]string{
			c.KeyAuction(auctionID),
			c.KeyIdem(requestID),
			c.KeyActiveEnds(),
			c.KeyBidStream(),
			c.KeyProxyRank(auctionID),
			c.KeyProxyMeta(auctionID),
			c.KeyProxySeq(),
		},
		auctionID, userID, userName, maxPrice, requestID, nowMs, bidID1, bidID2,
	).Text()
	obs.BidLuaDuration.Observe(time.Since(start).Seconds())
	if err != nil {
		return nil, err
	}

	var out LuaProxyOutcome
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		return nil, fmt.Errorf("parse set_proxy_bid lua json: %w (%s)", err, raw)
	}
	if !out.Ok {
		return &out, nil
	}
	out.ExhaustedUserIDs = splitCSV(out.ExhaustedCsv)

	for _, b := range []*LuaEmittedBid{out.Bid1, out.Bid2} {
		if b == nil {
			continue
		}
		if b.IsBuyout {
			obs.AutoBidTotal.WithLabelValues("buyout").Inc()
			obs.BidTotal.WithLabelValues("buyout").Inc()
		} else {
			obs.AutoBidTotal.WithLabelValues("normal").Inc()
			obs.BidTotal.WithLabelValues("accepted").Inc()
		}
		if b.TriggeredExtend {
			obs.AntiSnipeExtendsTotal.Inc()
		}
	}
	if len(out.ExhaustedUserIDs) > 0 {
		obs.AutoBidTotal.WithLabelValues("exhausted").Add(float64(len(out.ExhaustedUserIDs)))
	}
	if out.MyStatus == "EXHAUSTED" {
		obs.AutoBidTotal.WithLabelValues("exhausted").Inc()
	}
	return &out, nil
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
		[]string{c.KeyAuction(auctionID), c.KeyActiveEnds(), c.KeyProxyRank(auctionID), c.KeyProxyMeta(auctionID)},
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

type AuctionHotState struct {
	Status        string
	IsExplaining  bool
	CurrentPrice  int64
	BidCount      int32
	ViewerCount   int32
	LeaderUserID  string
	LeaderName    string
	EndAt         int64
	EndedAt       int64
	EndReason     string
	ExtendedCount int32
	Version       int64
	ProxyBidCount int32
}

func (h *AuctionHotState) ApplyToRow(row *mysql.AuctionRow) {
	if h == nil || row == nil || h.Version < row.Version {
		return
	}
	if h.Status != "" {
		row.Status = h.Status
	}
	row.IsExplaining = h.IsExplaining
	row.CurrentPrice = h.CurrentPrice
	row.BidCount = h.BidCount
	row.ViewerCount = h.ViewerCount
	if h.LeaderUserID != "" {
		lid := h.LeaderUserID
		lname := h.LeaderName
		row.LeaderUserID = &lid
		row.LeaderName = &lname
	}
	if h.EndAt > 0 {
		v := h.EndAt
		row.EndAt = &v
	}
	if h.EndedAt > 0 {
		v := h.EndedAt
		row.EndedAt = &v
	}
	if h.EndReason != "" {
		v := h.EndReason
		row.EndReason = &v
	}
	row.ExtendedCount = h.ExtendedCount
	row.Version = h.Version
}

func (c *Client) ActiveAuctionIDs(ctx context.Context) ([]string, error) {
	return c.RDB.ZRange(ctx, c.KeyActiveEnds(), 0, -1).Result()
}

func (c *Client) GetAuctionHotState(ctx context.Context, id string) (*AuctionHotState, error) {
	m, err := c.GetAuctionHotStates(ctx, []string{id})
	if err != nil {
		return nil, err
	}
	return m[id], nil
}

func (c *Client) GetAuctionHotStates(ctx context.Context, ids []string) (map[string]*AuctionHotState, error) {
	out := make(map[string]*AuctionHotState, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	pipe := c.RDB.Pipeline()
	cmds := make(map[string]*goredis.SliceCmd, len(ids))
	proxyCmds := make(map[string]*goredis.IntCmd, len(ids))
	for _, id := range ids {
		cmds[id] = pipe.HMGet(ctx, c.KeyAuction(id),
			"status", "is_explaining", "current_price", "bid_count", "viewer_count",
			"leader_user_id", "leader_name", "end_at", "ended_at", "end_reason",
			"extended_count", "version",
		)
		proxyCmds[id] = pipe.ZCard(ctx, c.KeyProxyRank(id))
	}
	if _, err := pipe.Exec(ctx); err != nil && err != goredis.Nil {
		return nil, err
	}
	for id, cmd := range cmds {
		vals, err := cmd.Result()
		if err != nil || len(vals) < 12 || vals[0] == nil {
			continue
		}
		status := toStr(vals[0])
		if status == "" {
			continue
		}
		pcnt, _ := proxyCmds[id].Result()
		out[id] = &AuctionHotState{
			Status:        status,
			IsExplaining:  toStr(vals[1]) == "1",
			CurrentPrice:  parseI64(toStr(vals[2])),
			BidCount:      int32(parseI64(toStr(vals[3]))),
			ViewerCount:   int32(parseI64(toStr(vals[4]))),
			LeaderUserID:  toStr(vals[5]),
			LeaderName:    toStr(vals[6]),
			EndAt:         parseI64(toStr(vals[7])),
			EndedAt:       parseI64(toStr(vals[8])),
			EndReason:     toStr(vals[9]),
			ExtendedCount: int32(parseI64(toStr(vals[10]))),
			Version:       parseI64(toStr(vals[11])),
			ProxyBidCount: int32(pcnt),
		}
	}
	return out, nil
}

func toStr(v any) string {
	if v == nil {
		return ""
	}
	switch x := v.(type) {
	case string:
		return x
	case []byte:
		return string(x)
	default:
		return fmt.Sprint(x)
	}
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
