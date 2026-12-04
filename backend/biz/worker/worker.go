package worker

import (
	"context"
	"log/slog"
	"strconv"
	"sync"
	"time"

	"bytebid/backend/biz/dal/mysql"
	rdal "bytebid/backend/biz/dal/redis"
	"bytebid/backend/biz/service"
	"bytebid/backend/pkg/obs"

	goredis "github.com/redis/go-redis/v9"
)

type Runner struct {
	repo  *mysql.Repo
	redis *rdal.Client
	svc   *service.AuctionService
	wg    sync.WaitGroup
}

func NewRunner(repo *mysql.Repo, redisClient *rdal.Client, svc *service.AuctionService) *Runner {
	return &Runner{repo: repo, redis: redisClient, svc: svc}
}

func (r *Runner) Start(ctx context.Context) {
	r.wg.Add(4)
	go r.runBidStreamConsumer(ctx)
	go r.runAuctionSnapshotSyncer(ctx)
	go r.runSettlementScheduler(ctx)
	go r.runOrderTimeoutReaper(ctx)
}

func (r *Runner) Wait() {
	r.wg.Wait()
}

func (r *Runner) runBidStreamConsumer(ctx context.Context) {
	defer r.wg.Done()
	consumer := "writer-1"
	slog.Info("bid stream consumer started", "stream", r.redis.KeyBidStream(), "group", r.redis.StreamGroup())

	for {
		if ctx.Err() != nil {
			return
		}
		// Ensure group exists (e.g., after demo reset flushed bb:* keys)
		_ = r.redis.RDB.XGroupCreateMkStream(ctx, r.redis.KeyBidStream(), r.redis.StreamGroup(), "0").Err()

		streams, err := r.redis.RDB.XReadGroup(ctx, &goredis.XReadGroupArgs{
			Group:    r.redis.StreamGroup(),
			Consumer: consumer,
			Streams:  []string{r.redis.KeyBidStream(), ">"},
			Count:    32,
			Block:    1 * time.Second,
		}).Result()

		if err != nil {
			if err != goredis.Nil && ctx.Err() == nil {
				slog.Warn("xreadgroup error", "err", err)
				time.Sleep(500 * time.Millisecond)
			}
			r.updateStreamLag(ctx)
			continue
		}

		for _, st := range streams {
			for _, msg := range st.Messages {
				if err := r.persistStreamMsg(ctx, msg.Values); err != nil {
					slog.Error("persist bid stream message failed", "msg_id", msg.ID, "err", err)
					continue
				}
				_ = r.redis.RDB.XAck(ctx, r.redis.KeyBidStream(), r.redis.StreamGroup(), msg.ID).Err()
			}
		}
		r.updateStreamLag(ctx)
	}
}

func (r *Runner) persistStreamMsg(ctx context.Context, vals map[string]any) error {
	str := func(k string) string {
		if v, ok := vals[k]; ok && v != nil {
			return toString(v)
		}
		return ""
	}
	i64 := func(k string) int64 {
		n, _ := strconv.ParseInt(str(k), 10, 64)
		return n
	}

	bid := &mysql.BidRecordRow{
		ID:              str("bid_id"),
		AuctionID:       str("auction_id"),
		UserID:          str("user_id"),
		UserName:        str("user_name"),
		Amount:          i64("amount"),
		IsBuyout:        str("is_buyout") == "1",
		TriggeredExtend: str("triggered_extend") == "1",
		IsAutoBid:       str("is_auto_bid") == "1",
		RequestID:       str("request_id"),
		CreatedAt:       i64("created_at"),
	}
	return r.repo.InsertBidIgnoreDup(ctx, bid)
}

func (r *Runner) runAuctionSnapshotSyncer(ctx context.Context) {
	defer r.wg.Done()
	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()

	lastSynced := make(map[string]int64)
	for {
		select {
		case <-ctx.Done():
			flushCtx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
			r.syncActiveAuctionSnapshots(flushCtx, lastSynced)
			cancel()
			return
		case <-ticker.C:
			r.syncActiveAuctionSnapshots(ctx, lastSynced)
		}
	}
}

func (r *Runner) syncActiveAuctionSnapshots(ctx context.Context, lastSynced map[string]int64) {
	activeIDs, err := r.redis.ActiveAuctionIDs(ctx)
	if err != nil || len(activeIDs) == 0 {
		clear(lastSynced)
		return
	}

	hotMap, err := r.redis.GetAuctionHotStates(ctx, activeIDs)
	if err != nil {
		slog.Warn("sync auction snapshots: read redis hot state failed", "err", err)
		return
	}

	activeSet := make(map[string]struct{}, len(activeIDs))
	for _, id := range activeIDs {
		activeSet[id] = struct{}{}
		hot, ok := hotMap[id]
		if !ok || hot.Version <= lastSynced[id] {
			continue
		}
		row := &mysql.AuctionRow{ID: id}
		hot.ApplyToRow(row)
		if err := r.repo.UpdateAuctionHotState(ctx, row); err != nil {
			slog.Error("sync auction snapshot to mysql failed", "auction_id", id, "err", err)
			continue
		}
		lastSynced[id] = hot.Version
	}
	for id := range lastSynced {
		if _, ok := activeSet[id]; !ok {
			delete(lastSynced, id)
		}
	}
}

func (r *Runner) updateStreamLag(ctx context.Context) {
	if p, err := r.redis.RDB.XPending(ctx, r.redis.KeyBidStream(), r.redis.StreamGroup()).Result(); err == nil {
		obs.BidStreamLag.Set(float64(p.Count))
	}
}

func (r *Runner) runSettlementScheduler(ctx context.Context) {
	defer r.wg.Done()
	ticker := time.NewTicker(500 * time.Millisecond)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			due, err := r.redis.PopDueAuctions(ctx, time.Now().UnixMilli())
			if err != nil {
				continue
			}
			for _, id := range due {
				if err := r.svc.SettleExpired(ctx, id); err != nil {
					slog.Error("settle expired auction failed", "auction_id", id, "err", err)
				}
			}
		}
	}
}

func (r *Runner) runOrderTimeoutReaper(ctx context.Context) {
	defer r.wg.Done()
	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if ids, err := r.repo.CancelExpiredOrders(ctx, time.Now().UnixMilli()); err == nil && len(ids) > 0 {
				_ = r.redis.PublishEvent(ctx, map[string]any{"type": "ORDER_CANCELLED", "orderIds": ids})
				slog.Info("cancelled expired unpaid orders", "count", len(ids))
			}
		}
	}
}

func toString(v any) string {
	switch x := v.(type) {
	case string:
		return x
	case []byte:
		return string(x)
	default:
		return ""
	}
}
