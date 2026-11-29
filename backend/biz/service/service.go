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
	slog.Info("recovered live auctions into redis hot state", "count", len(liveAuctions))
	return nil
}

func (s *AuctionService) GetSnapshot(ctx context.Context) (*apipb.SnapshotResp, error) {
	products, err := s.repo.ListProducts(ctx)
	if err != nil {
		return nil, err
	}
	auctions, err := s.repo.ListAuctions(ctx)
	if err != nil {
		return nil, err
	}
	bids, err := s.repo.ListRecentBids(ctx, 120)
	if err != nil {
		return nil, err
	}
	orders, err := s.repo.ListOrders(ctx)
	if err != nil {
		return nil, err
	}
	templates, err := s.repo.ListTemplates(ctx)
	if err != nil {
		return nil, err
	}

	outProducts := make([]*aucpb.Product, 0, len(products))
	for i := range products {
		outProducts = append(outProducts, toProductDTO(&products[i]))
	}
	outAuctions := make([]*aucpb.AuctionSession, 0, len(auctions))
	for i := range auctions {
		outAuctions = append(outAuctions, toAuctionDTO(&auctions[i]))
	}
	outBids := make([]*bidpb.BidRecord, 0, len(bids))
	for i := range bids {
		outBids = append(outBids, toBidDTO(&bids[i]))
	}
	outOrders := make([]*ordpb.OrderItem, 0, len(orders))
	for i := range orders {
		outOrders = append(outOrders, toOrderDTO(&orders[i]))
	}
	outTemplates := make([]*aucpb.RuleTemplate, 0, len(templates))
	for i := range templates {
		outTemplates = append(outTemplates, toTemplateDTO(&templates[i]))
	}

	s.feedMu.RLock()
	outFeed := make([]*apipb.LiveFeedEvent, len(s.feed))
	copy(outFeed, s.feed)
	s.feedMu.RUnlock()

	return &apipb.SnapshotResp{
		ServerTime: time.Now().UnixMilli(),
		Products:   outProducts,
		Auctions:   outAuctions,
		Bids:       outBids,
		Orders:     outOrders,
		Templates:  outTemplates,
		Feed:       outFeed,
	}, nil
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
	s.broadcastSnapshot(ctx)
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
	s.broadcastSnapshot(ctx)
	return toTemplateDTO(row), nil
}

func (s *AuctionService) DeleteRuleTemplate(ctx context.Context, id string) error {
	if err := s.repo.DeleteTemplate(ctx, id); err != nil {
		return err
	}
	s.broadcastSnapshot(ctx)
	return nil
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

	s.pushFeed(session.ID, "START", fmt.Sprintf("主播已开拍「%s」，起拍价", prod.Title), formatYuan(req.Rule.StartPrice))
	dto := toAuctionDTO(session)
	_ = s.redis.PublishEvent(ctx, map[string]any{"type": "AUCTION_STARTED", "auction": dto})
	s.broadcastSnapshot(ctx)

	slog.Info("auction launched", "auction_id", session.ID, "product_id", prod.ID, "start_price", req.Rule.StartPrice, "duration_sec", req.Rule.DurationSec)
	return dto, nil
}

func (s *AuctionService) ToggleExplain(ctx context.Context, auctionID string) (*aucpb.AuctionSession, error) {
	row, err := s.repo.GetAuction(ctx, auctionID)
	if err != nil {
		return nil, err
	}
	row.IsExplaining = !row.IsExplaining
	if err := s.repo.SaveAuction(ctx, row); err != nil {
		return nil, err
	}
	_ = s.redis.UpdateExplaining(ctx, row.ID, row.IsExplaining)
	s.broadcastSnapshot(ctx)
	return toAuctionDTO(row), nil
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
	now := time.Now().UnixMilli()

	outcome, err := s.redis.PlaceBidAtomic(ctx, auctionID, bidID, userID, userName, amount, reqID, now)
	if err != nil {
		return nil, err
	}
	if !outcome.Accepted {
		return &bidpb.PlaceBidResp{
			Accepted: false,
			Reason:   &outcome.RejectReason,
		}, nil
	}

	row, err := s.repo.GetAuction(ctx, auctionID)
	if err != nil {
		return nil, err
	}
	row.CurrentPrice = amount
	row.BidCount = outcome.NewBidCount
	row.ViewerCount = outcome.NewViewerCnt
	row.LeaderUserID = strPtr(userID)
	row.LeaderName = strPtr(userName)
	row.EndAt = i64Ptr(outcome.NewEndAt)
	row.ExtendedCount = outcome.NewExtendedCnt
	row.Version = outcome.NewVersion

	if outcome.IsBuyout {
		row.Status = "SOLD"
		row.IsExplaining = false
		row.EndedAt = i64Ptr(now)
		row.EndReason = strPtr("BUYOUT")
		_ = s.repo.UpdateAuctionHotState(ctx, row)
	}

	bidDTO := &bidpb.BidRecord{
		ID:              bidID,
		AuctionId:       auctionID,
		UserId:          userID,
		UserName:        userName,
		Amount:          amount,
		IsBuyout:        outcome.IsBuyout,
		TriggeredExtend: outcome.TriggeredExtend,
		CreatedAt:       now,
	}
	aucDTO := toAuctionDTO(row)

	s.pushFeed(auctionID, "BID", fmt.Sprintf("%s 出价", maskName(userName)), formatYuan(amount))
	if outcome.TriggeredExtend {
		s.pushFeed(auctionID, "EXTEND", "末段抢拍触发防狙击延时", fmt.Sprintf("+%ds", row.ExtendSec))
	}

	var ordDTO *ordpb.OrderItem
	if outcome.IsBuyout {
		ordRow, err := s.createOrderForWinner(ctx, row, userID, userName, amount, now, "BUYOUT")
		if err == nil && ordRow != nil {
			ordDTO = toOrderDTO(ordRow)
		}
		obs.SettlementTotal.WithLabelValues("sold", "buyout").Inc()
	}

	var outbidPtr *string
	if outcome.PrevLeaderID != "" && outcome.PrevLeaderID != userID {
		outbidPtr = strPtr(outcome.PrevLeaderID)
	}
	_ = s.redis.PublishEvent(ctx, map[string]any{
		"type":         "BID_ACCEPTED",
		"bid":          bidDTO,
		"auction":      aucDTO,
		"outbidUserId": outbidPtr,
	})
	if ordDTO != nil {
		_ = s.redis.PublishEvent(ctx, map[string]any{
			"type":    "AUCTION_ENDED",
			"auction": aucDTO,
			"order":   ordDTO,
		})
	}
	s.broadcastSnapshot(ctx)

	return &bidpb.PlaceBidResp{
		Accepted:     true,
		Bid:          bidDTO,
		Auction:      aucDTO,
		Order:        ordDTO,
		OutbidUserId: outbidPtr,
		OutbidAmount: &amount,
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
	row.EndedAt = &now
	row.EndReason = &reason
	if out.LeaderUserID != "" {
		row.LeaderUserID = &out.LeaderUserID
		row.LeaderName = &out.LeaderName
	}

	if err := s.repo.UpdateAuctionHotState(ctx, row); err != nil {
		return nil, nil, false, err
	}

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
	s.broadcastSnapshot(ctx)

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
	s.broadcastSnapshot(ctx)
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

func (s *AuctionService) ResetDemo(ctx context.Context) (*apipb.SnapshotResp, error) {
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

	snap, err := s.GetSnapshot(ctx)
	if err != nil {
		return nil, err
	}
	_ = s.redis.PublishEvent(ctx, map[string]any{"type": "SNAPSHOT_SYNC", "snapshot": snap})
	return snap, nil
}

func (s *AuctionService) broadcastSnapshot(ctx context.Context) {
	snap, err := s.GetSnapshot(ctx)
	if err != nil {
		return
	}
	_ = s.redis.PublishEvent(ctx, map[string]any{"type": "SNAPSHOT_SYNC", "snapshot": snap})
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
	}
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
