package api

import (
	"context"
	"errors"

	apipb "bytebid/backend/biz/model/bytebid/api"
	aucpb "bytebid/backend/biz/model/bytebid/auction"
	bidpb "bytebid/backend/biz/model/bytebid/bid"
	ordpb "bytebid/backend/biz/model/bytebid/order"
	usrpb "bytebid/backend/biz/model/bytebid/user"
	"bytebid/backend/biz/mw"
	"bytebid/backend/biz/service"
	"bytebid/backend/pkg/errno"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/cloudwego/hertz/pkg/protocol/consts"
)

var svc *service.AuctionService

func Init(s *service.AuctionService) {
	svc = s
}

func writeErr(c *app.RequestContext, err error) {
	switch {
	case errors.Is(err, errno.ErrInvalidParam):
		c.String(consts.StatusBadRequest, err.Error())
	case errors.Is(err, errno.ErrUnauthorized), errors.Is(err, errno.ErrInvalidCreds):
		c.String(consts.StatusUnauthorized, err.Error())
	case errors.Is(err, errno.ErrForbidden):
		c.String(consts.StatusForbidden, err.Error())
	case errors.Is(err, errno.ErrNotFound), errors.Is(err, errno.ErrUserNotFound):
		c.String(consts.StatusNotFound, err.Error())
	case errors.Is(err, errno.ErrLiveConflict), errors.Is(err, errno.ErrUserExists):
		c.String(consts.StatusConflict, err.Error())
	default:
		c.String(consts.StatusBadRequest, err.Error())
	}
}

func ListProducts(ctx context.Context, c *app.RequestContext) {
	var req aucpb.ListProductsReq
	_ = c.BindAndValidate(&req)
	q, cat := "", ""
	if req.Q != nil {
		q = *req.Q
	}
	if req.Category != nil {
		cat = *req.Category
	}
	resp, err := svc.ListProducts(ctx, q, cat)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

func ListAuctions(ctx context.Context, c *app.RequestContext) {
	resp, err := svc.ListAuctions(ctx)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

func ListBids(ctx context.Context, c *app.RequestContext) {
	var req apipb.ListBidsReq
	_ = c.BindAndValidate(&req)
	aid := ""
	if req.AuctionID != nil {
		aid = *req.AuctionID
	}
	limit := 120
	if req.Limit != nil && *req.Limit > 0 {
		limit = int(*req.Limit)
	}
	resp, err := svc.ListBids(ctx, aid, limit)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

func ListOrders(ctx context.Context, c *app.RequestContext) {
	resp, err := svc.ListOrders(ctx)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

func ListRuleTemplates(ctx context.Context, c *app.RequestContext) {
	resp, err := svc.ListRuleTemplates(ctx)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

func ListFeed(ctx context.Context, c *app.RequestContext) {
	resp, err := svc.ListFeed(ctx)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

func ListDemoAccounts(ctx context.Context, c *app.RequestContext) {
	resp, err := svc.ListDemoAccounts(ctx)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

func Register(ctx context.Context, c *app.RequestContext) {
	var req usrpb.RegisterReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := svc.Register(ctx, &req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

func Login(ctx context.Context, c *app.RequestContext) {
	var req usrpb.LoginReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := svc.Login(ctx, &req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

func QuickLogin(ctx context.Context, c *app.RequestContext) {
	var req usrpb.QuickLoginReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := svc.QuickLogin(ctx, &req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

func GetMe(ctx context.Context, c *app.RequestContext) {
	claims := mw.GetClaims(c)
	if claims == nil {
		writeErr(c, errno.ErrUnauthorized)
		return
	}
	resp, err := svc.GetMe(ctx, claims.UserID)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

func CreateProduct(ctx context.Context, c *app.RequestContext) {
	var req aucpb.CreateProductReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := svc.CreateProduct(ctx, &req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

func UpdateProduct(ctx context.Context, c *app.RequestContext) {
	var req aucpb.UpdateProductReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := svc.UpdateProduct(ctx, &req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

func DeleteProduct(ctx context.Context, c *app.RequestContext) {
	var req aucpb.ProductIdReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	if err := svc.DeleteProduct(ctx, req.ProductID); err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, &apipb.SimpleResp{Ok: true})
}

func SaveRuleTemplate(ctx context.Context, c *app.RequestContext) {
	var req aucpb.SaveTemplateReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := svc.SaveRuleTemplate(ctx, &req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

func UpdateRuleTemplate(ctx context.Context, c *app.RequestContext) {
	var req aucpb.UpdateTemplateReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := svc.UpdateRuleTemplate(ctx, &req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

func DeleteRuleTemplate(ctx context.Context, c *app.RequestContext) {
	var req aucpb.TemplateIdReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	if err := svc.DeleteRuleTemplate(ctx, req.TemplateID); err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, &apipb.SimpleResp{Ok: true})
}

func LaunchAuction(ctx context.Context, c *app.RequestContext) {
	var req aucpb.LaunchAuctionReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := svc.LaunchAuction(ctx, &req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

func ForceEndAuction(ctx context.Context, c *app.RequestContext) {
	var req aucpb.AuctionIdReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := svc.ForceEndAuction(ctx, req.AuctionID)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

func ToggleExplain(ctx context.Context, c *app.RequestContext) {
	var req aucpb.AuctionIdReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := svc.ToggleExplain(ctx, req.AuctionID)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

func PlaceBid(ctx context.Context, c *app.RequestContext) {
	var req bidpb.PlaceBidReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := svc.PlaceBid(ctx, mw.GetClaims(c), &req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

func PayOrder(ctx context.Context, c *app.RequestContext) {
	var req ordpb.PayOrderReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := svc.PayOrder(ctx, mw.GetClaims(c), &req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

func ResetDemo(ctx context.Context, c *app.RequestContext) {
	resp, err := svc.ResetDemo(ctx)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

func GetBotStatus(ctx context.Context, c *app.RequestContext) {
	c.JSON(consts.StatusOK, svc.GetBotStatus())
}

func StartBot(ctx context.Context, c *app.RequestContext) {
	var req apipb.StartBotReq
	_ = c.BindAndValidate(&req)
	resp, err := svc.StartBot(ctx, &req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

func StopBot(ctx context.Context, c *app.RequestContext) {
	c.JSON(consts.StatusOK, svc.StopBot())
}

func CreateUser(ctx context.Context, c *app.RequestContext) {
	var req usrpb.CreateUserReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := svc.CreateUser(ctx, &req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// SetProxyBid .
// @router /api/v1/auctions/:auction_id/proxy-bid [POST]
func SetProxyBid(ctx context.Context, c *app.RequestContext) {
	var req bidpb.SetProxyBidReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := svc.SetProxyBid(ctx, mw.GetClaims(c), &req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// CancelProxyBid .
// @router /api/v1/auctions/:auction_id/proxy-bid [DELETE]
func CancelProxyBid(ctx context.Context, c *app.RequestContext) {
	var req aucpb.AuctionIdReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := svc.CancelProxyBid(ctx, mw.GetClaims(c), req.AuctionID)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// GetMyProxyBid .
// @router /api/v1/auctions/:auction_id/proxy-bid/me [GET]
func GetMyProxyBid(ctx context.Context, c *app.RequestContext) {
	var req aucpb.AuctionIdReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := svc.GetMyProxyBid(ctx, mw.GetClaims(c), req.AuctionID)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}
