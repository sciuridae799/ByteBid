package service

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log/slog"
	"strings"
	"sync"
	"time"

	"bytebid/backend/biz/dal/mysql"
	rdal "bytebid/backend/biz/dal/redis"
	apipb "bytebid/backend/biz/model/bytebid/api"
	aucpb "bytebid/backend/biz/model/bytebid/auction"
	bidpb "bytebid/backend/biz/model/bytebid/bid"
	ordpb "bytebid/backend/biz/model/bytebid/order"
	usrpb "bytebid/backend/biz/model/bytebid/user"
	"bytebid/backend/pkg/errno"
	"bytebid/backend/pkg/jwt"
	"bytebid/backend/pkg/obs"
)

type AuctionService struct {
	repo   *mysql.Repo
	redis  *rdal.Client
	jwtMgr   *jwt.Manager
	autoSeed bool
	bot      botState

	feedMu sync.RWMutex
	feed   []*apipb.LiveFeedEvent
}

func NewAuctionService(repo *mysql.Repo, redisClient *rdal.Client, jwtMgr *jwt.Manager, autoSeed bool) *AuctionService {
	return &AuctionService{
		repo:   repo,
		redis:  redisClient,
		jwtMgr:   jwtMgr,
		autoSeed: autoSeed,
		feed:   make([]*apipb.LiveFeedEvent, 0, 40),
	}
}

func (s *AuctionService) Bootstrap(ctx context.Context) error {
	if err := s.repo.EnsureProxySchema(ctx); err != nil {
		return fmt.Errorf("ensure proxy schema: %w", err)
	}
	if s.autoSeed {
		if err := s.EnsureDefaultUsers(ctx); err != nil {
			return err
		}

		cnt, err := s.repo.CountProducts(ctx)
		if err != nil {
			return err
		}
		if cnt == 0 {
			slog.Info("auto_seed enabled: seeding initial ByteBid BOE catalog into MySQL")
			if _, err := s.ResetDemo(ctx); err != nil {
				return err
			}
			return nil
		}
	}

	// Recover all LIVE auctions from MySQL into Redis hot state on restart
	liveAuctions, err := s.repo.ListLiveAuctions(ctx)
	if err != nil {
		return err
	}
	for i := range liveAuctions {
		if err := s.redis.LoadAuctionHotState(ctx, &liveAuctions[i]); err != nil {
			return err
		}
	}
	if err := s.recoverProxyBids(ctx, liveAuctions); err != nil {
		return err
	}
	slog.Info("recovered live auctions into redis hot state", "count", len(liveAuctions))
	return nil
}

func (s *AuctionService) ListProducts(ctx context.Context, q, category string) (*aucpb.ListProductsResp, error) {
	products, err := s.repo.ListProductsFiltered(ctx, strings.TrimSpace(q), strings.TrimSpace(category))
	if err != nil {
		return nil, err
	}
	out := make([]*aucpb.Product, 0, len(products))
	for i := range products {
		out = append(out, toProductDTO(&products[i]))
	}
	return &aucpb.ListProductsResp{Products: out}, nil
}

func (s *AuctionService) overlayAuctionHotState(ctx context.Context, row *mysql.AuctionRow) {
	if row == nil || row.Status != "LIVE" {
		return
	}
	if hot, err := s.redis.GetAuctionHotState(ctx, row.ID); err == nil && hot != nil {
		hot.ApplyToRow(row)
	}
}

func (s *AuctionService) overlayAuctionsHotState(ctx context.Context, rows []mysql.AuctionRow) {
	liveIDs := make([]string, 0, 8)
	for i := range rows {
		if rows[i].Status == "LIVE" {
			liveIDs = append(liveIDs, rows[i].ID)
		}
	}
	if len(liveIDs) == 0 {
		return
	}
	hotMap, err := s.redis.GetAuctionHotStates(ctx, liveIDs)
	if err != nil {
		return
	}
	for i := range rows {
		if hot, ok := hotMap[rows[i].ID]; ok {
			hot.ApplyToRow(&rows[i])
		}
	}
}

func (s *AuctionService) ListAuctions(ctx context.Context) (*aucpb.ListAuctionsResp, error) {
	auctions, err := s.repo.ListAuctions(ctx)
	if err != nil {
		return nil, err
	}
	liveIDs := make([]string, 0, 8)
	for i := range auctions {
		if auctions[i].Status == "LIVE" {
			liveIDs = append(liveIDs, auctions[i].ID)
		}
	}
	proxyCounts := make(map[string]int32, len(liveIDs))
	if len(liveIDs) > 0 {
		if hotMap, err := s.redis.GetAuctionHotStates(ctx, liveIDs); err == nil {
			for i := range auctions {
				if hot, ok := hotMap[auctions[i].ID]; ok {
					hot.ApplyToRow(&auctions[i])
					proxyCounts[auctions[i].ID] = hot.ProxyBidCount
				}
			}
		}
	}
	out := make([]*aucpb.AuctionSession, 0, len(auctions))
	for i := range auctions {
		dto := toAuctionDTO(&auctions[i])
		if cnt, ok := proxyCounts[auctions[i].ID]; ok {
			dto.ProxyBidCount = i32Ptr(cnt)
		}
		out = append(out, dto)
	}
	return &aucpb.ListAuctionsResp{
		ServerTime: time.Now().UnixMilli(),
		Auctions:   out,
	}, nil
}

func (s *AuctionService) ListBids(ctx context.Context, auctionID string, limit int) (*apipb.ListBidsResp, error) {
	bids, err := s.repo.ListBids(ctx, strings.TrimSpace(auctionID), limit)
	if err != nil {
		return nil, err
	}
	out := make([]*bidpb.BidRecord, 0, len(bids))
	for i := range bids {
		out = append(out, toBidDTO(&bids[i]))
	}
	return &apipb.ListBidsResp{Bids: out}, nil
}

func (s *AuctionService) ListOrders(ctx context.Context) (*apipb.ListOrdersResp, error) {
	orders, err := s.repo.ListOrders(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]*ordpb.OrderItem, 0, len(orders))
	for i := range orders {
		out = append(out, toOrderDTO(&orders[i]))
	}
	return &apipb.ListOrdersResp{Orders: out}, nil
}

func (s *AuctionService) ListRuleTemplates(ctx context.Context) (*aucpb.ListTemplatesResp, error) {
	templates, err := s.repo.ListTemplates(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]*aucpb.RuleTemplate, 0, len(templates))
	for i := range templates {
		out = append(out, toTemplateDTO(&templates[i]))
	}
	return &aucpb.ListTemplatesResp{Templates: out}, nil
}

func (s *AuctionService) ListFeed(ctx context.Context) (*apipb.ListFeedResp, error) {
	s.feedMu.RLock()
	out := make([]*apipb.LiveFeedEvent, len(s.feed))
	copy(out, s.feed)
	s.feedMu.RUnlock()
	return &apipb.ListFeedResp{Feed: out}, nil
}

func (s *AuctionService) CreateProduct(ctx context.Context, req *aucpb.CreateProductReq) (*aucpb.Product, error) {
	title := strings.TrimSpace(req.Title)
	if title == "" {
		return nil, errno.ErrInvalidParam
	}
	preset, ok := motifPresets[req.Motif]
	if !ok {
		preset = motifPresets["jade"]
	}
	tags := req.ServiceTags
	if len(tags) == 0 {
		tags = []string{"默认包邮", "一物一拍"}
	}
	tagsJSON, _ := json.Marshal(tags)
	now := time.Now().UnixMilli()

	subtitle := "一物一拍 · 品质溯源保障"
	if req.Subtitle != nil && strings.TrimSpace(*req.Subtitle) != "" {
		subtitle = strings.TrimSpace(*req.Subtitle)
	}
	origin := "源头产地直发"
	if req.Origin != nil && strings.TrimSpace(*req.Origin) != "" {
		origin = strings.TrimSpace(*req.Origin)
	}
	spec := "精选单品"
	if req.Spec != nil && strings.TrimSpace(*req.Spec) != "" {
		spec = strings.TrimSpace(*req.Spec)
	}

	imageURL := ""
	if req.ImageUrl != nil {
		imageURL = strings.TrimSpace(*req.ImageUrl)
	}
	prod := &mysql.ProductRow{
		ID:              genID("prod"),
		Title:           title,
		Subtitle:        subtitle,
		Category:        req.Category,
		Origin:          origin,
		Spec:            spec,
		Motif:           req.Motif,
		Gradient:        preset.Gradient,
		Accent:          preset.Accent,
		Badge:           preset.Badge,
		ImageURL:        imageURL,
		ServiceTagsJSON: string(tagsJSON),
		CreatedAt:       now,
	}
	preview := &mysql.AuctionRow{
		ID:             genID("auc"),
		ProductID:      prod.ID,
		Status:         "PREVIEW",
		IsExplaining:   false,
		StartPrice:     99,
		IncrementMode:  "RULE_BASED",
		FixedIncrement: 20,
		DurationSec:    180,
		ExtendSec:      10,
		PayWindowSec:   86400,
		CurrentPrice:   99,
		ViewerCount:    38,
		CreatedAt:      now,
	}

	if err := s.repo.CreateProductAndPreview(ctx, prod, preview); err != nil {
		return nil, err
	}
	s.publishDomainEvent("PRODUCTS_UPDATED")
	return toProductDTO(prod), nil
}

func (s *AuctionService) SaveRuleTemplate(ctx context.Context, req *aucpb.SaveTemplateReq) (*aucpb.RuleTemplate, error) {
	if strings.TrimSpace(req.Name) == "" || req.Rule == nil {
		return nil, errno.ErrInvalidParam
	}
	desc := "自定义竞拍规则模板"
	if req.Description != nil && strings.TrimSpace(*req.Description) != "" {
		desc = strings.TrimSpace(*req.Description)
	}
	row := &mysql.RuleTemplateRow{
		ID:             genID("tpl"),
		Name:           strings.TrimSpace(req.Name),
		Description:    desc,
		StartPrice:     req.Rule.StartPrice,
		IncrementMode:  req.Rule.IncrementMode,
		FixedIncrement: req.Rule.FixedIncrement,
		BuyoutPrice:    req.Rule.BuyoutPrice,
		DurationSec:    req.Rule.DurationSec,
		ExtendSec:      req.Rule.ExtendSec,
		PayWindowSec:   req.Rule.PayWindowSec,
		CreatedAt:      time.Now().UnixMilli(),
	}
	if err := s.repo.CreateTemplate(ctx, row); err != nil {
		return nil, err
	}
	s.publishDomainEvent("TEMPLATES_UPDATED")
	return toTemplateDTO(row), nil
}

func (s *AuctionService) DeleteRuleTemplate(ctx context.Context, id string) error {
	if err := s.repo.DeleteTemplate(ctx, id); err != nil {
		return err
	}
	s.publishDomainEvent("TEMPLATES_UPDATED")
	return nil
}

func (s *AuctionService) UpdateProduct(ctx context.Context, req *aucpb.UpdateProductReq) (*aucpb.Product, error) {
	existing, err := s.repo.GetProduct(ctx, req.ProductID)
	if err != nil {
		return nil, err
	}
	title := strings.TrimSpace(req.Title)
	if title == "" {
		return nil, errno.ErrInvalidParam
	}
	preset, ok := motifPresets[req.Motif]
	if !ok {
		preset = motifPresets["jade"]
	}
	tags := req.ServiceTags
	if len(tags) == 0 {
		tags = []string{"默认包邮", "一物一拍"}
	}
	tagsJSON, _ := json.Marshal(tags)

	existing.Title = title
	if req.Subtitle != nil {
		existing.Subtitle = strings.TrimSpace(*req.Subtitle)
	}
	if strings.TrimSpace(req.Category) != "" {
		existing.Category = strings.TrimSpace(req.Category)
	}
	if req.Origin != nil {
		existing.Origin = strings.TrimSpace(*req.Origin)
	}
	if req.Spec != nil {
		existing.Spec = strings.TrimSpace(*req.Spec)
	}
	existing.Motif = req.Motif
	existing.Gradient = preset.Gradient
	existing.Accent = preset.Accent
	existing.Badge = preset.Badge
	if req.ImageUrl != nil {
		existing.ImageURL = strings.TrimSpace(*req.ImageUrl)
	}
	existing.ServiceTagsJSON = string(tagsJSON)

	if err := s.repo.UpdateProduct(ctx, existing); err != nil {
		return nil, err
	}
	s.publishDomainEvent("PRODUCTS_UPDATED")
	return toProductDTO(existing), nil
}

func (s *AuctionService) DeleteProduct(ctx context.Context, id string) error {
	if err := s.repo.DeleteProductSafe(ctx, id); err != nil {
		return err
	}
	s.publishDomainEvent("PRODUCTS_UPDATED")
	return nil
}

func (s *AuctionService) UpdateRuleTemplate(ctx context.Context, req *aucpb.UpdateTemplateReq) (*aucpb.RuleTemplate, error) {
	if strings.TrimSpace(req.Name) == "" || req.Rule == nil {
		return nil, errno.ErrInvalidParam
	}
	existing, err := s.repo.GetTemplate(ctx, req.TemplateID)
	if err != nil {
		return nil, err
	}
	existing.Name = strings.TrimSpace(req.Name)
	if req.Description != nil {
		existing.Description = strings.TrimSpace(*req.Description)
	}
	existing.StartPrice = req.Rule.StartPrice
	existing.IncrementMode = req.Rule.IncrementMode
	existing.FixedIncrement = req.Rule.FixedIncrement
	existing.BuyoutPrice = req.Rule.BuyoutPrice
	existing.DurationSec = req.Rule.DurationSec
	existing.ExtendSec = req.Rule.ExtendSec
	existing.PayWindowSec = req.Rule.PayWindowSec

	if err := s.repo.UpdateTemplate(ctx, existing); err != nil {
		return nil, err
	}
	s.publishDomainEvent("TEMPLATES_UPDATED")
	return toTemplateDTO(existing), nil
}

func (s *AuctionService) LaunchAuction(ctx context.Context, req *aucpb.LaunchAuctionReq) (*aucpb.AuctionSession, error) {
	if req.Rule == nil {
		return nil, errno.ErrInvalidParam
	}
	liveList, err := s.repo.ListLiveAuctions(ctx)
	if err != nil {
		return nil, err
	}
	if len(liveList) > 0 {
		return nil, errno.ErrLiveConflict
	}

	prod, err := s.repo.GetProduct(ctx, req.ProductId)
	if err != nil {
		return nil, err
	}

	_ = s.repo.ClearAllExplaining(ctx)
	now := time.Now().UnixMilli()
	endAt := now + int64(req.Rule.DurationSec)*1000

	session, err := s.repo.FindPreviewAuctionByProduct(ctx, prod.ID)
	if err != nil {
		return nil, err
	}
	if session == nil {
		session = &mysql.AuctionRow{
			ID:        genID("auc"),
			ProductID: prod.ID,
			CreatedAt: now,
		}
	}

	session.Status = "LIVE"
	session.IsExplaining = true
	session.StartPrice = req.Rule.StartPrice
	session.IncrementMode = req.Rule.IncrementMode
	session.FixedIncrement = req.Rule.FixedIncrement
	session.BuyoutPrice = req.Rule.BuyoutPrice
	session.DurationSec = req.Rule.DurationSec
	session.ExtendSec = req.Rule.ExtendSec
	session.PayWindowSec = req.Rule.PayWindowSec
	session.CurrentPrice = req.Rule.StartPrice
	session.BidCount = 0
	session.ViewerCount = 128
	session.LeaderUserID = nil
	session.LeaderName = nil
	session.StartedAt = &now
	session.EndAt = &endAt
	session.EndedAt = nil
	session.EndReason = nil
	session.ExtendedCount = 0
	session.Version += 1

	if err := s.repo.SaveAuction(ctx, session); err != nil {
		return nil, err
	}
	if err := s.redis.LoadAuctionHotState(ctx, session); err != nil {
		return nil, err
	}
	_ = s.redis.ClearProxyBids(ctx, session.ID)
	_ = s.repo.EndActiveProxyBidsByAuction(ctx, session.ID, now)
	s.refreshProxyActiveGauge(ctx)

	s.pushFeed(session.ID, "START", fmt.Sprintf("主播已开拍「%s」，起拍价", prod.Title), formatYuan(req.Rule.StartPrice))
	dto := toAuctionDTO(session)
	_ = s.redis.PublishEvent(ctx, map[string]any{"type": "AUCTION_STARTED", "auction": dto})

	slog.Info("auction launched", "auction_id", session.ID, "product_id", prod.ID, "start_price", req.Rule.StartPrice, "duration_sec", req.Rule.DurationSec)
	return dto, nil
}

func (s *AuctionService) ToggleExplain(ctx context.Context, auctionID string) (*aucpb.AuctionSession, error) {
	row, err := s.repo.GetAuction(ctx, auctionID)
	if err != nil {
		return nil, err
	}
	var proxyCnt int32
	if hot, err := s.redis.GetAuctionHotState(ctx, row.ID); err == nil && hot != nil {
		hot.ApplyToRow(row)
		proxyCnt = hot.ProxyBidCount
	}
	row.IsExplaining = !row.IsExplaining
	if err := s.repo.UpdateAuctionExplaining(ctx, row.ID, row.IsExplaining); err != nil {
		return nil, err
	}
	_ = s.redis.UpdateExplaining(ctx, row.ID, row.IsExplaining)
	dto := toAuctionDTO(row)
	dto.ProxyBidCount = i32Ptr(proxyCnt)
	_ = s.redis.PublishEvent(ctx, map[string]any{"type": "AUCTION_UPDATED", "auction": dto})
	return dto, nil
}

func (s *AuctionService) PlaceBid(ctx context.Context, claims *jwt.Claims, req *bidpb.PlaceBidReq) (*bidpb.PlaceBidResp, error) {
	if claims == nil {
		return nil, errno.ErrUnauthorized
	}
	if claims.Role == "MERCHANT" {
		msg := "商家主播账号不能参与自己直播间的竞拍，请切换买家账号"
		return &bidpb.PlaceBidResp{Accepted: false, Reason: &msg}, nil
	}

	reqID := strings.TrimSpace(req.RequestId)
	if reqID == "" && req.IdempotencyKey != nil {
		reqID = strings.TrimSpace(*req.IdempotencyKey)
	}
	if reqID == "" {
		reqID = genID("req")
	}

	return s.PlaceBidAsUser(ctx, req.AuctionID, claims.UserID, claims.Name, req.Amount, reqID)
}

func (s *AuctionService) PlaceBidAsUser(
	ctx context.Context,
	auctionID, userID, userName string,
	amount int64,
	reqID string,
) (*bidpb.PlaceBidResp, error) {
	bidID := genID("bid")
	autoBidID := genID("bid")
	now := time.Now().UnixMilli()

	outcome, err := s.redis.PlaceBidAtomic(ctx, auctionID, bidID, autoBidID, userID, userName, amount, reqID, now)
	if err != nil {
		return nil, err
	}
	if !outcome.Accepted {
		return &bidpb.PlaceBidResp{
			Accepted: false,
			Reason:   &outcome.RejectReason,
		}, nil
	}

	// Sync MySQL proxy_bids metadata when affected
	if outcome.AutoBid != nil {
		_ = s.repo.IncrementProxyAutoBidCount(ctx, auctionID, outcome.AutoBid.UserID, 1, outcome.AutoBid.CreatedAt)
	}
	if len(outcome.ExhaustedUserIDs) > 0 {
		_ = s.repo.MarkProxyBidsExhausted(ctx, auctionID, outcome.ExhaustedUserIDs, now)
		s.refreshProxyActiveGauge(ctx)
	}
	if outcome.EndedAllProxies {
		_ = s.repo.EndActiveProxyBidsByAuction(ctx, auctionID, now)
		s.refreshProxyActiveGauge(ctx)
	}

	row, err := s.repo.GetAuction(ctx, auctionID)
	if err != nil {
		return nil, err
	}
	row.CurrentPrice = outcome.FinalPrice
	row.BidCount = outcome.NewBidCount
	row.ViewerCount = outcome.NewViewerCnt
	row.LeaderUserID = strPtr(outcome.FinalLeaderID)
	row.LeaderName = strPtr(outcome.FinalLeaderName)
	row.EndAt = i64Ptr(outcome.NewEndAt)
	row.ExtendedCount = outcome.NewExtendedCnt
	row.Version = outcome.NewVersion

	if outcome.FinalIsBuyout {
		row.Status = "SOLD"
		row.IsExplaining = false
		endedAt := now
		if outcome.AutoBid != nil {
			endedAt = outcome.AutoBid.CreatedAt
		}
		row.EndedAt = i64Ptr(endedAt)
		row.EndReason = strPtr("BUYOUT")
		_ = s.repo.UpdateAuctionHotState(ctx, row)
	}

	manualBidDTO := &bidpb.BidRecord{
		ID:              bidID,
		AuctionId:       auctionID,
		UserId:          userID,
		UserName:        userName,
		Amount:          amount,
		IsBuyout:        outcome.ManualIsBuyout,
		TriggeredExtend: outcome.ManualTriggeredExtend,
		CreatedAt:       now,
		IsAutoBid:       boolPtr(false),
	}

	var autoBidDTO *bidpb.BidRecord
	if outcome.AutoBid != nil {
		autoBidDTO = &bidpb.BidRecord{
			ID:              outcome.AutoBid.ID,
			AuctionId:       auctionID,
			UserId:          outcome.AutoBid.UserID,
			UserName:        outcome.AutoBid.UserName,
			Amount:          outcome.AutoBid.Amount,
			IsBuyout:        outcome.AutoBid.IsBuyout,
			TriggeredExtend: outcome.AutoBid.TriggeredExtend,
			CreatedAt:       outcome.AutoBid.CreatedAt,
			IsAutoBid:       boolPtr(true),
		}
	}

	aucDTO := toAuctionDTO(row)
	aucDTO.ProxyBidCount = i32Ptr(outcome.ProxyCount)

	s.pushFeed(auctionID, "BID", fmt.Sprintf("%s 出价", maskName(userName)), formatYuan(amount))
	if outcome.ManualTriggeredExtend {
		s.pushFeed(auctionID, "EXTEND", "末段抢拍触发防狙击延时", fmt.Sprintf("+%ds", row.ExtendSec))
	}
	if autoBidDTO != nil {
		s.pushFeed(auctionID, "BID", fmt.Sprintf("%s 天灯自动出价", maskName(autoBidDTO.UserName)), formatYuan(autoBidDTO.Amount))
		if autoBidDTO.TriggeredExtend {
			s.pushFeed(auctionID, "EXTEND", "末段天灯自动出价触发防狙击延时", fmt.Sprintf("+%ds", row.ExtendSec))
		}
	}

	var ordDTO *ordpb.OrderItem
	if outcome.FinalIsBuyout {
		endedAt := now
		if row.EndedAt != nil {
			endedAt = *row.EndedAt
		}
		ordRow, err := s.createOrderForWinner(ctx, row, outcome.FinalLeaderID, outcome.FinalLeaderName, outcome.FinalPrice, endedAt, "BUYOUT")
		if err == nil && ordRow != nil {
			ordDTO = toOrderDTO(ordRow)
		}
		obs.SettlementTotal.WithLabelValues("sold", "buyout").Inc()
	}

	var outbidPtr *string
	if autoBidDTO != nil {
		// First broadcast manual bid without false outbid alert to defender
		_ = s.redis.PublishEvent(ctx, map[string]any{
			"type":         "BID_ACCEPTED",
			"bid":          manualBidDTO,
			"auction":      aucDTO,
			"outbidUserId": nil,
		})
		// Then broadcast defender auto-bid which immediately outbids manual bidder
		outbidPtr = strPtr(userID)
		_ = s.redis.PublishEvent(ctx, map[string]any{
			"type":         "BID_ACCEPTED",
			"bid":          autoBidDTO,
			"auction":      aucDTO,
			"outbidUserId": outbidPtr,
		})
	} else {
		if outcome.PrevLeaderID != "" && outcome.PrevLeaderID != userID {
			outbidPtr = strPtr(outcome.PrevLeaderID)
		}
		_ = s.redis.PublishEvent(ctx, map[string]any{
			"type":         "BID_ACCEPTED",
			"bid":          manualBidDTO,
			"auction":      aucDTO,
			"outbidUserId": outbidPtr,
		})
	}

	if len(outcome.ExhaustedUserIDs) > 0 {
		_ = s.redis.PublishEvent(ctx, map[string]any{
			"type":         "SKY_LAMP_EXHAUSTED",
			"auctionId":    auctionID,
			"userIds":      outcome.ExhaustedUserIDs,
			"currentPrice": outcome.FinalPrice,
		})
	}

	if ordDTO != nil {
		_ = s.redis.PublishEvent(ctx, map[string]any{
			"type":    "AUCTION_ENDED",
			"auction": aucDTO,
			"order":   ordDTO,
		})
	}

	finalAmt := outcome.FinalPrice
	return &bidpb.PlaceBidResp{
		Accepted:     true,
		Bid:          manualBidDTO,
		AutoBid:      autoBidDTO,
		Auction:      aucDTO,
		Order:        ordDTO,
		OutbidUserId: outbidPtr,
		OutbidAmount: &finalAmt,
	}, nil
}

func (s *AuctionService) ForceEndAuction(ctx context.Context, auctionID string) (*apipb.ForceEndResp, error) {
	row, err := s.repo.GetAuction(ctx, auctionID)
	if err != nil {
		return nil, err
	}
	now := time.Now().UnixMilli()

	// Official 3-condition check
	if row.Status != "LIVE" || row.StartedAt == nil {
		msg := "当前场次未在竞拍中"
		return &apipb.ForceEndResp{Ok: false, Reason: &msg}, nil
	}
	if row.ExtendSec <= 0 {
		msg := "未开启延时加价（延时=0s），不可强制结拍"
		return &apipb.ForceEndResp{Ok: false, Reason: &msg}, nil
	}
	if row.BuyoutPrice != nil {
		msg := "已设置封顶价，不可强制结拍"
		return &apipb.ForceEndResp{Ok: false, Reason: &msg}, nil
	}
	requiredMs := int64(row.DurationSec) * 2 * 1000
	if now-*row.StartedAt < requiredMs {
		rem := (requiredMs - (now - *row.StartedAt) + 999) / 1000
		msg := fmt.Sprintf("需持续满 2 倍时长（还差 %ds）方可强制结拍", rem)
		return &apipb.ForceEndResp{Ok: false, Reason: &msg}, nil
	}

	aucDTO, ordDTO, settled, err := s.settleAuction(ctx, auctionID, "FORCE_END", now)
	if err != nil {
		return nil, err
	}
	if !settled {
		msg := "场次已结拍"
		return &apipb.ForceEndResp{Ok: false, Reason: &msg}, nil
	}
	return &apipb.ForceEndResp{Ok: true, Auction: aucDTO, Order: ordDTO}, nil
}

func (s *AuctionService) SettleExpired(ctx context.Context, auctionID string) error {
	_, _, _, err := s.settleAuction(ctx, auctionID, "TIMEOUT", time.Now().UnixMilli())
	return err
}

func (s *AuctionService) settleAuction(
	ctx context.Context,
	auctionID, reason string,
	now int64,
) (*aucpb.AuctionSession, *ordpb.OrderItem, bool, error) {
	out, err := s.redis.SettleAuctionAtomic(ctx, auctionID, reason, now)
	if err != nil {
		return nil, nil, false, err
	}
	if !out.Settled {
		return nil, nil, false, nil
	}

	row, err := s.repo.GetAuction(ctx, auctionID)
	if err != nil {
		return nil, nil, false, err
	}
	row.Status = out.FinalStatus
	row.IsExplaining = false
	row.CurrentPrice = out.CurrentPrice
	row.BidCount = out.BidCount
	row.ViewerCount = out.ViewerCount
	row.ExtendedCount = out.ExtendedCount
	row.Version = out.Version
	if out.EndAt > 0 {
		endAt := out.EndAt
		row.EndAt = &endAt
	}
	row.EndedAt = &now
	row.EndReason = &reason
	if out.LeaderUserID != "" {
		row.LeaderUserID = &out.LeaderUserID
		row.LeaderName = &out.LeaderName
	}

	if err := s.repo.UpdateAuctionHotState(ctx, row); err != nil {
		return nil, nil, false, err
	}
	_ = s.repo.EndActiveProxyBidsByAuction(ctx, auctionID, now)
	s.refreshProxyActiveGauge(ctx)

	var ordDTO *ordpb.OrderItem
	if out.FinalStatus == "SOLD" && out.LeaderUserID != "" {
		ordRow, err := s.createOrderForWinner(ctx, row, out.LeaderUserID, out.LeaderName, out.CurrentPrice, now, reason)
		if err != nil {
			return nil, nil, false, err
		}
		if ordRow != nil {
			ordDTO = toOrderDTO(ordRow)
		}
		obs.SettlementTotal.WithLabelValues("sold", strings.ToLower(reason)).Inc()
	} else {
		prod, _ := s.repo.GetProduct(ctx, row.ProductID)
		title := row.ProductID
		if prod != nil {
			title = prod.Title
		}
		s.pushFeed(row.ID, "UNSOLD", fmt.Sprintf("「%s」无人出价，本场已流拍", title), "")
		obs.SettlementTotal.WithLabelValues("unsold", strings.ToLower(reason)).Inc()
	}

	aucDTO := toAuctionDTO(row)
	_ = s.redis.PublishEvent(ctx, map[string]any{
		"type":    "AUCTION_ENDED",
		"auction": aucDTO,
		"order":   ordDTO,
	})

	slog.Info("auction settled", "auction_id", auctionID, "status", out.FinalStatus, "reason", reason, "final_price", out.CurrentPrice)
	return aucDTO, ordDTO, true, nil
}

func (s *AuctionService) createOrderForWinner(
	ctx context.Context,
	auc *mysql.AuctionRow,
	winnerID, winnerName string,
	finalPrice, now int64,
	reason string,
) (*mysql.OrderRow, error) {
	prod, _ := s.repo.GetProduct(ctx, auc.ProductID)
	title := auc.ProductID
	if prod != nil {
		title = prod.Title
	}
	ord := &mysql.OrderRow{
		ID:            genID("ord"),
		AuctionID:     auc.ID,
		ProductID:     auc.ProductID,
		ProductTitle:  title,
		WinnerUserID:  winnerID,
		WinnerName:    winnerName,
		FinalPrice:    finalPrice,
		Status:        "PENDING_PAY",
		PayDeadlineAt: now + int64(auc.PayWindowSec)*1000,
		Address:       fmt.Sprintf("北京市朝阳区抖音电商园 · %s 139****8801", winnerName),
		CreatedAt:     now,
	}
	saved, err := s.repo.CreateOrderIdempotent(ctx, ord)
	if err != nil {
		return nil, err
	}
	verb := "成功中拍"
	if reason == "BUYOUT" {
		verb = "封顶直拍"
	}
	s.pushFeed(auc.ID, "SOLD", fmt.Sprintf("%s %s「%s」", maskName(winnerName), verb, title), formatYuan(finalPrice))
	return saved, nil
}

func (s *AuctionService) PayOrder(ctx context.Context, claims *jwt.Claims, req *ordpb.PayOrderReq) (*ordpb.OrderItem, error) {
	if claims == nil {
		return nil, errno.ErrUnauthorized
	}
	existing, err := s.repo.GetOrder(ctx, req.OrderID)
	if err != nil {
		return nil, err
	}
	if existing.WinnerUserID != claims.UserID && claims.Role != "MERCHANT" {
		return nil, errno.ErrForbidden
	}

	addr := ""
	if req.Address != nil {
		addr = strings.TrimSpace(*req.Address)
	}
	ord, err := s.repo.MarkOrderPaid(ctx, req.OrderID, addr, time.Now().UnixMilli())
	if err != nil {
		return nil, err
	}
	dto := toOrderDTO(ord)
	_ = s.redis.PublishEvent(ctx, map[string]any{"type": "ORDER_PAID", "order": dto})
	slog.Info("order paid", "order_id", ord.ID, "amount", ord.FinalPrice, "payer_id", claims.UserID)
	return dto, nil
}

func (s *AuctionService) CreateUser(ctx context.Context, req *usrpb.CreateUserReq) (*usrpb.DemoUser, error) {
	name := strings.TrimSpace(req.Name)
	if name == "" {
		return nil, errno.ErrInvalidParam
	}
	runes := []rune(name)
	avatarText := string(runes[0])
	row := &mysql.DemoUserRow{
		ID:         genID("u"),
		Name:       name,
		AvatarBg:   "from-emerald-500 to-teal-500",
		AvatarText: avatarText,
		CreatedAt:  time.Now().UnixMilli(),
	}
	if err := s.repo.CreateUser(ctx, row); err != nil {
		return nil, err
	}
	return &usrpb.DemoUser{
		ID:         row.ID,
		Name:       row.Name,
		AvatarBg:   row.AvatarBg,
		AvatarText: row.AvatarText,
	}, nil
}

func (s *AuctionService) ResetDemo(ctx context.Context) (*apipb.SimpleResp, error) {
	if !s.autoSeed {
		return nil, errno.ErrForbidden
	}
	s.StopBot()
	products, templates, auctions, bids, orders, users := buildSeedData()
	if err := s.repo.TruncateAndSeed(ctx, products, templates, auctions, bids, orders, users); err != nil {
		return nil, err
	}
	if err := s.EnsureDefaultUsers(ctx); err != nil {
		return nil, err
	}
	if err := s.redis.FlushAuctionKeys(ctx); err != nil {
		return nil, err
	}
	for i := range auctions {
		if auctions[i].Status == "LIVE" {
			if err := s.redis.LoadAuctionHotState(ctx, &auctions[i]); err != nil {
				return nil, err
			}
		}
	}

	s.feedMu.Lock()
	s.feed = nil
	s.feedMu.Unlock()
	s.pushFeed("auc_live_01", "START", "主播已开启竞拍「缅甸天然冰种阳绿翡翠平安扣吊坠」", "")
	s.pushFeed("auc_live_01", "BID", "陈墨** 出价领先", "¥190")

	obs.ProxyBidActive.Set(0)
	s.publishDomainEvent("DEMO_RESET")
	return &apipb.SimpleResp{Ok: true}, nil
}

func (s *AuctionService) publishDomainEvent(eventType string) {
	_ = s.redis.PublishEvent(context.Background(), map[string]any{"type": eventType})
}

func (s *AuctionService) pushFeed(auctionID, typ, text, highlight string) {
	ev := &apipb.LiveFeedEvent{
		ID:        genID("feed"),
		AuctionId: &auctionID,
		Type:      typ,
		Text:      text,
		CreatedAt: time.Now().UnixMilli(),
	}
	if highlight != "" {
		ev.Highlight = &highlight
	}
	s.feedMu.Lock()
	s.feed = append([]*apipb.LiveFeedEvent{ev}, s.feed...)
	if len(s.feed) > 40 {
		s.feed = s.feed[:40]
	}
	s.feedMu.Unlock()
}

// --- DTO Converters & Helpers ---

func toProductDTO(r *mysql.ProductRow) *aucpb.Product {
	var tags []string
	_ = json.Unmarshal([]byte(r.ServiceTagsJSON), &tags)
	if tags == nil {
		tags = []string{}
	}
	return &aucpb.Product{
		ID:          r.ID,
		Title:       r.Title,
		Subtitle:    r.Subtitle,
		Category:    r.Category,
		ServiceTags: tags,
		Visual: &aucpb.ProductVisual{
			Gradient: r.Gradient,
			Accent:   r.Accent,
			Motif:    r.Motif,
			Badge:    r.Badge,
			Origin:   r.Origin,
			Spec:     r.Spec,
		},
		CreatedAt: r.CreatedAt,
		ImageUrl:  optStrPtr(r.ImageURL),
	}
}

func optStrPtr(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func toAuctionDTO(r *mysql.AuctionRow) *aucpb.AuctionSession {
	return &aucpb.AuctionSession{
		ID:           r.ID,
		ProductId:    r.ProductID,
		Status:       r.Status,
		IsExplaining: r.IsExplaining,
		Rule: &aucpb.AuctionRule{
			StartPrice:     r.StartPrice,
			IncrementMode:  r.IncrementMode,
			FixedIncrement: r.FixedIncrement,
			BuyoutPrice:    r.BuyoutPrice,
			DurationSec:    r.DurationSec,
			ExtendSec:      r.ExtendSec,
			PayWindowSec:   r.PayWindowSec,
		},
		CurrentPrice:  r.CurrentPrice,
		BidCount:      r.BidCount,
		ViewerCount:   r.ViewerCount,
		LeaderUserId:  r.LeaderUserID,
		LeaderName:    r.LeaderName,
		StartedAt:     r.StartedAt,
		EndAt:         r.EndAt,
		EndedAt:       r.EndedAt,
		EndReason:     r.EndReason,
		ExtendedCount: r.ExtendedCount,
		Version:       r.Version,
	}
}

func toBidDTO(r *mysql.BidRecordRow) *bidpb.BidRecord {
	return &bidpb.BidRecord{
		ID:              r.ID,
		AuctionId:       r.AuctionID,
		UserId:          r.UserID,
		UserName:        r.UserName,
		Amount:          r.Amount,
		IsBuyout:        r.IsBuyout,
		TriggeredExtend: r.TriggeredExtend,
		CreatedAt:       r.CreatedAt,
		IsAutoBid:       boolPtr(r.IsAutoBid),
	}
}

func toOrderDTO(r *mysql.OrderRow) *ordpb.OrderItem {
	return &ordpb.OrderItem{
		ID:            r.ID,
		AuctionId:     r.AuctionID,
		ProductId:     r.ProductID,
		ProductTitle:  r.ProductTitle,
		WinnerUserId:  r.WinnerUserID,
		WinnerName:    r.WinnerName,
		FinalPrice:    r.FinalPrice,
		Status:        r.Status,
		PayDeadlineAt: r.PayDeadlineAt,
		PaidAt:        r.PaidAt,
		CreatedAt:     r.CreatedAt,
		Address:       r.Address,
	}
}

func toTemplateDTO(r *mysql.RuleTemplateRow) *aucpb.RuleTemplate {
	return &aucpb.RuleTemplate{
		ID:          r.ID,
		Name:        r.Name,
		Description: r.Description,
		Rule: &aucpb.AuctionRule{
			StartPrice:     r.StartPrice,
			IncrementMode:  r.IncrementMode,
			FixedIncrement: r.FixedIncrement,
			BuyoutPrice:    r.BuyoutPrice,
			DurationSec:    r.DurationSec,
			ExtendSec:      r.ExtendSec,
			PayWindowSec:   r.PayWindowSec,
		},
	}
}

func genID(prefix string) string {
	b := make([]byte, 4)
	_, _ = rand.Read(b)
	return fmt.Sprintf("%s_%x_%s", prefix, time.Now().UnixNano()&0xfffffff, hex.EncodeToString(b))
}

func maskName(name string) string {
	r := []rune(strings.TrimSpace(name))
	if len(r) <= 1 {
		return string(r) + "**"
	}
	if len(r) == 2 {
		return string(r[:1]) + "**"
	}
	return string(r[:2]) + "**"
}

func formatYuan(v int64) string {
	return fmt.Sprintf("¥%d", v)
}
