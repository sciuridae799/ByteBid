package service

import (
	"context"
	"log/slog"
	"math/rand/v2"
	"sync"
	"time"

	apipb "bytebid/backend/biz/model/bytebid/api"
	"bytebid/backend/pkg/errno"
)

type botState struct {
	mu          sync.Mutex
	running     bool
	auctionID   string
	intervalMs  int32
	maxBids     int32
	placedCount int32
	cancel      context.CancelFunc
}

func (s *AuctionService) GetBotStatus() *apipb.BotStatusResp {
	s.bot.mu.Lock()
	defer s.bot.mu.Unlock()
	return s.botStatusLocked()
}

func (s *AuctionService) botStatusLocked() *apipb.BotStatusResp {
	resp := &apipb.BotStatusResp{
		Running:     s.bot.running,
		IntervalMs:  s.bot.intervalMs,
		MaxBids:     s.bot.maxBids,
		PlacedCount: s.bot.placedCount,
	}
	if resp.IntervalMs <= 0 {
		resp.IntervalMs = 1500
	}
	if resp.MaxBids <= 0 {
		resp.MaxBids = 20
	}
	if s.bot.auctionID != "" {
		id := s.bot.auctionID
		resp.AuctionId = &id
	}
	return resp
}

func (s *AuctionService) StartBot(ctx context.Context, req *apipb.StartBotReq) (*apipb.BotStatusResp, error) {
	liveList, err := s.repo.ListLiveAuctions(ctx)
	if err != nil {
		return nil, err
	}
	if len(liveList) == 0 {
		return nil, errno.ErrNoLiveAuction
	}
	targetAuctionID := liveList[0].ID

	buyers, err := s.repo.ListBotBuyers(ctx)
	if err != nil {
		return nil, err
	}
	if len(buyers) == 0 {
		return nil, errno.ErrUserNotFound
	}

	intervalMs := int32(1500)
	if req != nil && req.IntervalMs != nil && *req.IntervalMs > 0 {
		intervalMs = *req.IntervalMs
	}
	if intervalMs < 400 {
		intervalMs = 400
	}
	if intervalMs > 10000 {
		intervalMs = 10000
	}

	maxBids := int32(20)
	if req != nil && req.MaxBids != nil && *req.MaxBids > 0 {
		maxBids = *req.MaxBids
	}
	if maxBids > 100 {
		maxBids = 100
	}

	s.bot.mu.Lock()
	if s.bot.cancel != nil {
		s.bot.cancel()
	}
	runCtx, cancel := context.WithCancel(context.Background())
	s.bot.running = true
	s.bot.auctionID = targetAuctionID
	s.bot.intervalMs = intervalMs
	s.bot.maxBids = maxBids
	s.bot.placedCount = 0
	s.bot.cancel = cancel
	resp := s.botStatusLocked()
	s.bot.mu.Unlock()

	s.publishBotStatus(resp)
	slog.Info("bot bidding simulator started", "auction_id", targetAuctionID, "interval_ms", intervalMs, "max_bids", maxBids)

	go s.runBotLoop(runCtx, targetAuctionID, intervalMs, maxBids)
	return resp, nil
}

func (s *AuctionService) StopBot() *apipb.BotStatusResp {
	s.bot.mu.Lock()
	if s.bot.cancel != nil {
		s.bot.cancel()
		s.bot.cancel = nil
	}
	s.bot.running = false
	resp := s.botStatusLocked()
	s.bot.mu.Unlock()

	s.publishBotStatus(resp)
	slog.Info("bot bidding simulator stopped", "placed_count", resp.PlacedCount)
	return resp
}

func (s *AuctionService) runBotLoop(ctx context.Context, auctionID string, intervalMs, maxBids int32) {
	defer func() {
		s.bot.mu.Lock()
		if s.bot.auctionID == auctionID && s.bot.running {
			s.bot.running = false
			s.bot.cancel = nil
			status := s.botStatusLocked()
			s.bot.mu.Unlock()
			s.publishBotStatus(status)
			return
		}
		s.bot.mu.Unlock()
	}()

	ticker := time.NewTicker(time.Duration(intervalMs) * time.Millisecond)
	defer ticker.Stop()

	// Fire one immediate tick after a tiny 300ms pause so the merchant sees instant feedback
	firstTimer := time.NewTimer(300 * time.Millisecond)
	defer firstTimer.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-firstTimer.C:
			if !s.executeSingleBotBid(ctx, auctionID, maxBids) {
				return
			}
		case <-ticker.C:
			if !s.executeSingleBotBid(ctx, auctionID, maxBids) {
				return
			}
		}
	}
}

func (s *AuctionService) executeSingleBotBid(ctx context.Context, auctionID string, maxBids int32) bool {
	s.bot.mu.Lock()
	if !s.bot.running || s.bot.placedCount >= maxBids {
		s.bot.mu.Unlock()
		return false
	}
	s.bot.mu.Unlock()

	row, err := s.repo.GetAuction(ctx, auctionID)
	if err != nil || row.Status != "LIVE" {
		return false
	}
	s.overlayAuctionHotState(ctx, row)
	if row.Status != "LIVE" {
		return false
	}
	if row.EndAt != nil && time.Now().UnixMilli() >= *row.EndAt {
		return false
	}

	buyers, err := s.repo.ListBotBuyers(ctx)
	if err != nil || len(buyers) == 0 {
		return false
	}

	leaderID := ""
	if row.LeaderUserID != nil {
		leaderID = *row.LeaderUserID
	}

	// Pick a random buyer who is not the current leader
	candidates := make([]int, 0, len(buyers))
	for i := range buyers {
		if buyers[i].ID != leaderID {
			candidates = append(candidates, i)
		}
	}
	if len(candidates) == 0 {
		return false
	}
	chosen := buyers[candidates[rand.IntN(len(candidates))]]

	step := calcStepIncrement(row.CurrentPrice, row.IncrementMode, row.FixedIncrement)
	amount := row.CurrentPrice + step
	if row.BidCount == 0 {
		if row.StartPrice > 0 {
			amount = row.StartPrice
		} else {
			amount = step
		}
	} else if rand.IntN(4) == 0 {
		// 25% chance to jump +2 steps to simulate competitive bidding
		amount += step
	}

	if row.BuyoutPrice != nil && amount >= *row.BuyoutPrice {
		// Avoid accidental instant buyout unless minBid itself reaches buyout
		minBid := row.CurrentPrice + step
		if row.BidCount == 0 {
			if row.StartPrice > 0 {
				minBid = row.StartPrice
			} else {
				minBid = step
			}
		}
		if minBid >= *row.BuyoutPrice {
			amount = *row.BuyoutPrice
		} else {
			amount = minBid
		}
	}

	res, err := s.PlaceBidAsUser(ctx, auctionID, chosen.ID, chosen.DisplayName, amount, genID("bot"))
	if err != nil {
		slog.Warn("bot bid failed", "err", err)
		return true
	}
	if res.Accepted {
		s.bot.mu.Lock()
		s.bot.placedCount++
		status := s.botStatusLocked()
		done := s.bot.placedCount >= maxBids || (res.Bid != nil && res.Bid.IsBuyout)
		s.bot.mu.Unlock()
		s.publishBotStatus(status)
		if done {
			return false
		}
	}
	return true
}

func (s *AuctionService) publishBotStatus(status *apipb.BotStatusResp) {
	_ = s.redis.PublishEvent(context.Background(), map[string]any{
		"type":      "BOT_STATUS",
		"botStatus": status,
	})
}

func calcStepIncrement(currentPrice int64, mode string, fixed int64) int64 {
	if mode == "FIXED" {
		if fixed > 0 {
			return fixed
		}
		return 10
	}
	switch {
	case currentPrice < 50:
		return 5
	case currentPrice < 150:
		return 10
	case currentPrice < 350:
		return 20
	case currentPrice < 1000:
		return 50
	case currentPrice < 2000:
		return 100
	case currentPrice < 4000:
		return 200
	case currentPrice < 10000:
		return 500
	default:
		return 1000
	}
}
