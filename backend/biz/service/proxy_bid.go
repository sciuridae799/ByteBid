package service

import (
	"context"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"bytebid/backend/biz/dal/mysql"
	rdal "bytebid/backend/biz/dal/redis"
	bidpb "bytebid/backend/biz/model/bytebid/bid"
	ordpb "bytebid/backend/biz/model/bytebid/order"
	"bytebid/backend/pkg/errno"
	"bytebid/backend/pkg/jwt"
	"bytebid/backend/pkg/obs"
)

func boolPtr(v bool) *bool    { return &v }
func i32Ptr(v int32) *int32   { return &v }

func toProxyBidDTO(r *mysql.ProxyBidRow) *bidpb.ProxyBidItem {
	if r == nil {
		return nil
	}
	return &bidpb.ProxyBidItem{
		ID:           r.ID,
		AuctionId:    r.AuctionID,
		UserId:       r.UserID,
		UserName:     r.UserName,
		MaxPrice:     r.MaxPrice,
		Status:       r.Status,
		AutoBidCount: r.AutoBidCount,
		CreatedAt:    r.CreatedAt,
		UpdatedAt:    r.UpdatedAt,
	}
}

func (s *AuctionService) recoverProxyBids(ctx context.Context, liveAuctions []mysql.AuctionRow) error {
	if len(liveAuctions) == 0 {
		s.refreshProxyActiveGauge(ctx)
		return nil
	}
	ids := make([]string, 0, len(liveAuctions))
	for i := range liveAuctions {
		ids = append(ids, liveAuctions[i].ID)
	}
	rows, err := s.repo.ListActiveProxyBidsByAuctions(ctx, ids)
	if err != nil {
		return err
	}
	if err := s.redis.LoadProxyBids(ctx, ids, rows); err != nil {
		return err
	}
	obs.ProxyBidActive.Set(float64(len(rows)))
	slog.Info("recovered active sky-lamp proxy bids into redis", "count", len(rows))
	return nil
}

func (s *AuctionService) refreshProxyActiveGauge(ctx context.Context) {
	if n, err := s.repo.CountAllActiveProxyBids(ctx); err == nil {
		obs.ProxyBidActive.Set(float64(n))
	}
}

func (s *AuctionService) GetMyProxyBid(ctx context.Context, claims *jwt.Claims, auctionID string) (*bidpb.GetMyProxyBidResp, error) {
	if claims == nil {
		return nil, errno.ErrUnauthorized
	}
	row, err := s.repo.GetProxyBid(ctx, auctionID, claims.UserID)
	if err != nil {
		return nil, err
	}
	return &bidpb.GetMyProxyBidResp{ProxyBid: toProxyBidDTO(row)}, nil
}

func (s *AuctionService) SetProxyBid(ctx context.Context, claims *jwt.Claims, req *bidpb.SetProxyBidReq) (*bidpb.SetProxyBidResp, error) {
	if claims == nil {
		return nil, errno.ErrUnauthorized
	}
	if claims.Role == "MERCHANT" {
		msg := "商家主播账号不能参与自己直播间的点天灯，请切换买家账号"
		return &bidpb.SetProxyBidResp{Ok: false, Reason: &msg}, nil
	}
	if req.MaxPrice <= 0 {
		msg := "天灯上限金额必须为正整数"
		return &bidpb.SetProxyBidResp{Ok: false, Reason: &msg}, nil
	}

	reqID := ""
	if req.RequestId != nil {
		reqID = strings.TrimSpace(*req.RequestId)
	}
	if reqID == "" && req.IdempotencyKey != nil {
		reqID = strings.TrimSpace(*req.IdempotencyKey)
	}
	if reqID == "" {
		reqID = genID("pxyreq")
	}

	now := time.Now().UnixMilli()
	out, err := s.redis.SetProxyBidAtomic(
		ctx, req.AuctionID, claims.UserID, claims.Name,
		req.MaxPrice, reqID, now, genID("bid"), genID("bid"),
	)
	if err != nil {
		return nil, err
	}
	if !out.Ok {
		return &bidpb.SetProxyBidResp{Ok: false, Reason: &out.Reason}, nil
	}

	// Sync MySQL proxy_bids records
	if out.OtherAutoUserID != "" && out.OtherAutoInc > 0 {
		_ = s.repo.IncrementProxyAutoBidCount(ctx, req.AuctionID, out.OtherAutoUserID, out.OtherAutoInc, now)
	}
	if len(out.ExhaustedUserIDs) > 0 {
		_ = s.repo.MarkProxyBidsExhausted(ctx, req.AuctionID, out.ExhaustedUserIDs, now)
	}

	savedProxy, err := s.repo.UpsertProxyBid(ctx, &mysql.ProxyBidRow{
		ID:           genID("pxy"),
		AuctionID:    req.AuctionID,
		UserID:       claims.UserID,
		UserName:     claims.Name,
		MaxPrice:     req.MaxPrice,
		Seq:          out.MySeq,
		Status:       out.MyStatus,
		AutoBidCount: out.MyAutoInc,
		CreatedAt:    now,
		UpdatedAt:    now,
	}, out.MyAutoInc)
	if err != nil {
		slog.Error("upsert proxy_bid failed", "auction_id", req.AuctionID, "user_id", claims.UserID, "err", err)
	}

	if out.EndedAllProxies {
		_ = s.repo.EndActiveProxyBidsByAuction(ctx, req.AuctionID, now)
	}
	s.refreshProxyActiveGauge(ctx)

	row, err := s.repo.GetAuction(ctx, req.AuctionID)
	if err != nil {
		return nil, err
	}
	row.CurrentPrice = out.FinalPrice
	row.BidCount = out.NewBidCount
	row.ViewerCount = out.NewViewerCnt
	if out.FinalLeaderID != "" {
		row.LeaderUserID = strPtr(out.FinalLeaderID)
		row.LeaderName = strPtr(out.FinalLeaderName)
	}
	if out.NewEndAt > 0 {
		row.EndAt = i64Ptr(out.NewEndAt)
	}
	row.ExtendedCount = out.NewExtendedCnt
	row.Version = out.NewVersion
	if out.FinalIsBuyout {
		row.Status = "SOLD"
		row.IsExplaining = false
		endedAt := now
		if out.Bid2 != nil {
			endedAt = out.Bid2.CreatedAt
		} else if out.Bid1 != nil {
			endedAt = out.Bid1.CreatedAt
		}
		row.EndedAt = i64Ptr(endedAt)
		row.EndReason = strPtr("BUYOUT")
		_ = s.repo.UpdateAuctionHotState(ctx, row)
	}

	aucDTO := toAuctionDTO(row)
	aucDTO.ProxyBidCount = i32Ptr(out.ProxyCount)

	emitted := make([]*bidpb.BidRecord, 0, 2)
	for _, eb := range []*rdal.LuaEmittedBid{out.Bid1, out.Bid2} {
		if eb == nil {
			continue
		}
		dto := &bidpb.BidRecord{
			ID:              eb.ID,
			AuctionId:       req.AuctionID,
			UserId:          eb.UserID,
			UserName:        eb.UserName,
			Amount:          eb.Amount,
			IsBuyout:        eb.IsBuyout,
			TriggeredExtend: eb.TriggeredExtend,
			CreatedAt:       eb.CreatedAt,
			IsAutoBid:       boolPtr(true),
		}
		emitted = append(emitted, dto)
		s.pushFeed(req.AuctionID, "BID", fmt.Sprintf("%s 天灯自动出价", maskName(eb.UserName)), formatYuan(eb.Amount))
		if eb.TriggeredExtend {
			s.pushFeed(req.AuctionID, "EXTEND", "末段天灯自动出价触发防狙击延时", fmt.Sprintf("+%ds", row.ExtendSec))
		}
	}

	var ordDTO *ordpb.OrderItem
	if out.FinalIsBuyout && out.FinalLeaderID != "" {
		endedAt := now
		if row.EndedAt != nil {
			endedAt = *row.EndedAt
		}
		ordRow, err := s.createOrderForWinner(ctx, row, out.FinalLeaderID, out.FinalLeaderName, out.FinalPrice, endedAt, "BUYOUT")
		if err == nil && ordRow != nil {
			ordDTO = toOrderDTO(ordRow)
		}
		obs.SettlementTotal.WithLabelValues("sold", "buyout").Inc()
	}

	// Publish WS events (NEVER include maxPrice in broadcast!)
	if len(emitted) == 0 {
		_ = s.redis.PublishEvent(ctx, map[string]any{
			"type":    "AUCTION_UPDATED",
			"auction": aucDTO,
		})
	} else {
		for idx, b := range emitted {
			var outbidPtr *string
			if idx == len(emitted)-1 {
				if out.PrevLeaderID != "" && out.PrevLeaderID != out.FinalLeaderID {
					outbidPtr = strPtr(out.PrevLeaderID)
				} else if out.MyStatus == "EXHAUSTED" && out.FinalLeaderID != claims.UserID {
					outbidPtr = strPtr(claims.UserID)
				}
			}
			_ = s.redis.PublishEvent(ctx, map[string]any{
				"type":         "BID_ACCEPTED",
				"bid":          b,
				"auction":      aucDTO,
				"outbidUserId": outbidPtr,
			})
		}
	}

	notifyExhausted := append([]string(nil), out.ExhaustedUserIDs...)
	if out.MyStatus == "EXHAUSTED" {
		notifyExhausted = append(notifyExhausted, claims.UserID)
	}
	if len(notifyExhausted) > 0 {
		_ = s.redis.PublishEvent(ctx, map[string]any{
			"type":         "SKY_LAMP_EXHAUSTED",
			"auctionId":    req.AuctionID,
			"userIds":      notifyExhausted,
			"currentPrice": out.FinalPrice,
		})
	}

	if ordDTO != nil {
		_ = s.redis.PublishEvent(ctx, map[string]any{
			"type":    "AUCTION_ENDED",
			"auction": aucDTO,
			"order":   ordDTO,
		})
	}

	var reasonPtr *string
	if out.TieLost {
		msg := fmt.Sprintf("已有买家更早设置了相同上限 %s，按先到先得规则由对方以 %s 领先", formatYuan(req.MaxPrice), formatYuan(out.FinalPrice))
		reasonPtr = &msg
	} else if out.MyStatus == "EXHAUSTED" {
		msg := fmt.Sprintf("已有更高天灯上限，对方已自动出价至 %s 领先，可提高上限继续竞拍", formatYuan(out.FinalPrice))
		reasonPtr = &msg
	}

	slog.Info("proxy bid processed",
		"auction_id", req.AuctionID,
		"user_id", claims.UserID,
		"status", out.MyStatus,
		"tie_lost", out.TieLost,
		"emitted_bids", len(emitted),
		"final_price", out.FinalPrice,
	)

	return &bidpb.SetProxyBidResp{
		Ok:       true,
		Reason:   reasonPtr,
		ProxyBid: toProxyBidDTO(savedProxy),
		Auction:  aucDTO,
		Bids:     emitted,
		Order:    ordDTO,
		TieLost:  boolPtr(out.TieLost),
	}, nil
}

func (s *AuctionService) CancelProxyBid(ctx context.Context, claims *jwt.Claims, auctionID string) (*bidpb.CancelProxyBidResp, error) {
	if claims == nil {
		return nil, errno.ErrUnauthorized
	}
	now := time.Now().UnixMilli()
	proxyCnt, err := s.redis.RemoveProxyBid(ctx, auctionID, claims.UserID)
	if err != nil {
		return nil, err
	}
	_, err = s.repo.CancelProxyBid(ctx, auctionID, claims.UserID, now)
	if err != nil {
		return nil, err
	}
	s.refreshProxyActiveGauge(ctx)

	row, err := s.repo.GetAuction(ctx, auctionID)
	if err != nil {
		return nil, err
	}
	s.overlayAuctionHotState(ctx, row)
	dto := toAuctionDTO(row)
	dto.ProxyBidCount = i32Ptr(proxyCnt)
	_ = s.redis.PublishEvent(ctx, map[string]any{
		"type":    "AUCTION_UPDATED",
		"auction": dto,
	})
	slog.Info("proxy bid cancelled", "auction_id", auctionID, "user_id", claims.UserID)
	return &bidpb.CancelProxyBidResp{Ok: true, Auction: dto}, nil
}
