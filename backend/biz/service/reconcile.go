package service

import (
	"context"
	"fmt"
	"strings"
	"time"

	"bytebid/backend/pkg/errno"
)

type ReconcileCheck struct {
	Key    string `json:"key"`
	Name   string `json:"name"`
	Passed bool   `json:"passed"`
	Detail string `json:"detail"`
}

type ReconcileReport struct {
	Passed          bool             `json:"passed"`
	CheckedAt       int64            `json:"checkedAt"`
	DurationMs      int64            `json:"durationMs"`
	StreamPending   int64            `json:"streamPending"`
	StreamLag       int64            `json:"streamLag"`
	CheckedAuctions int              `json:"checkedAuctions"`
	TotalBids       int64            `json:"totalBids"`
	TotalOrders     int64            `json:"totalOrders"`
	Checks          []ReconcileCheck `json:"checks"`
}

func (s *AuctionService) ReconcileBOE(ctx context.Context) (*ReconcileReport, error) {
	if !s.autoSeed {
		return nil, errno.ErrForbidden
	}
	t0 := time.Now()

	// Wait briefly (up to 3s) for Redis Stream workers to finish flushing right after a high-QPS burst.
	var pending, lag int64
	for i := 0; i < 15; i++ {
		pending, lag, _ = s.redis.GetBidStreamBacklog(ctx)
		if pending == 0 && lag == 0 {
			break
		}
		select {
		case <-ctx.Done():
			break
		case <-time.After(200 * time.Millisecond):
		}
	}

	auctions, err := s.repo.ListAuctions(ctx)
	if err != nil {
		return nil, err
	}
	dbStats, err := s.repo.CollectReconcileStats(ctx)
	if err != nil {
		return nil, err
	}

	ids := make([]string, 0, len(auctions))
	for i := range auctions {
		ids = append(ids, auctions[i].ID)
	}
	hotMap, err := s.redis.GetAuctionHotStates(ctx, ids)
	if err != nil {
		return nil, err
	}

	// Check 1: Stream drain
	streamOK := pending == 0 && lag == 0
	streamDetail := fmt.Sprintf("pending=%d, lag=%d（异步落库已全量消费）", pending, lag)
	if !streamOK {
		streamDetail = fmt.Sprintf("存在未消费积压：pending=%d, lag=%d", pending, lag)
	}

	// Check 2: Redis hot state <-> MySQL auctions & bid_records consistency
	var drifts []string
	hotChecked := 0
	for _, a := range auctions {
		if hs, ok := hotMap[a.ID]; ok && hs != nil {
			hotChecked++
			dbLeader := ""
			if a.LeaderUserID != nil {
				dbLeader = *a.LeaderUserID
			}
			if hs.CurrentPrice != a.CurrentPrice || int32(hs.BidCount) != a.BidCount || hs.LeaderUserID != dbLeader {
				drifts = append(drifts, fmt.Sprintf("%s(Redis ¥%d/%d次 vs MySQL ¥%d/%d次)",
					a.ID, hs.CurrentPrice, hs.BidCount, a.CurrentPrice, a.BidCount))
			}
		}
		if agg, ok := dbStats.BidAggByAuction[a.ID]; ok && agg.BidCount > 0 {
			if agg.MaxAmount != a.CurrentPrice {
				drifts = append(drifts, fmt.Sprintf("%s(auctions价 ¥%d vs max(bid_records) ¥%d)",
					a.ID, a.CurrentPrice, agg.MaxAmount))
			}
		}
	}
	consistOK := len(drifts) == 0
	consistDetail := fmt.Sprintf("核验 %d 个热态场次 + %d 个全库场次，Redis ↔ MySQL 最高价/领先者/出价次数 100%% 一致",
		hotChecked, len(auctions))
	if !consistOK {
		consistDetail = "发现不一致：" + strings.Join(drifts, "; ")
	}

	// Check 3: Strict price monotonicity & requestId idempotency
	monoOK := dbStats.DupPriceGroups == 0 && dbStats.DupRequestIDGroups == 0
	monoDetail := fmt.Sprintf("核验 %d 条出价记录，0 同价双赢、0 重复 request_id", dbStats.TotalBids)
	if !monoOK {
		monoDetail = fmt.Sprintf("检测到异常：同价冲突组=%d, 重复request_id组=%d",
			dbStats.DupPriceGroups, dbStats.DupRequestIDGroups)
	}

	// Check 4: Order uniqueness (zero oversell) & price match
	orderOK := dbStats.DupOrderAuctions == 0 && dbStats.PriceMismatchOrders == 0
	orderDetail := fmt.Sprintf("核验 %d 笔成交单，每场≤1单（0 超卖）、成交价 100%% 吻合", dbStats.TotalOrders)
	if !orderOK {
		orderDetail = fmt.Sprintf("异常订单：重复成单场次=%d, 价格不符订单=%d",
			dbStats.DupOrderAuctions, dbStats.PriceMismatchOrders)
	}

	checks := []ReconcileCheck{
		{Key: "stream_drain", Name: "Stream 异步落库积压", Passed: streamOK, Detail: streamDetail},
		{Key: "redis_mysql", Name: "Redis ↔ MySQL 终态一致", Passed: consistOK, Detail: consistDetail},
		{Key: "monotonic_idem", Name: "价格单调性与幂等防重", Passed: monoOK, Detail: monoDetail},
		{Key: "order_unique", Name: "订单唯一性（零超卖）", Passed: orderOK, Detail: orderDetail},
	}

	allOK := streamOK && consistOK && monoOK && orderOK
	return &ReconcileReport{
		Passed:          allOK,
		CheckedAt:       time.Now().UnixMilli(),
		DurationMs:      time.Since(t0).Milliseconds(),
		StreamPending:   pending,
		StreamLag:       lag,
		CheckedAuctions: len(auctions),
		TotalBids:       dbStats.TotalBids,
		TotalOrders:     dbStats.TotalOrders,
		Checks:          checks,
	}, nil
}
