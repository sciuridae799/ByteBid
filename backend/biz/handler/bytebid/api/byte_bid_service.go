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

var auctionSvc *service.AuctionService

func Init(svc *service.AuctionService) {
	auctionSvc = svc
}

func writeErr(c *app.RequestContext, err error) {
	code := consts.StatusInternalServerError
	switch {
	case errors.Is(err, errno.ErrInvalidParam):
		code = consts.StatusBadRequest
	case errors.Is(err, errno.ErrUnauthorized), errors.Is(err, errno.ErrInvalidCreds):
		code = consts.StatusUnauthorized
	case errors.Is(err, errno.ErrForbidden):
		code = consts.StatusForbidden
	case errors.Is(err, errno.ErrAuctionNotFound), errors.Is(err, errno.ErrProductNotFound), errors.Is(err, errno.ErrOrderNotFound), errors.Is(err, errno.ErrUserNotFound):
		code = consts.StatusNotFound
	case errors.Is(err, errno.ErrLiveConflict), errors.Is(err, errno.ErrNoLiveAuction), errors.Is(err, errno.ErrUserExists):
		code = consts.StatusConflict
	}
	c.String(code, err.Error())
}

// GetSnapshot .
// @router /api/v1/snapshot [GET]
func GetSnapshot(ctx context.Context, c *app.RequestContext) {
	var req apipb.EmptyReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := auctionSvc.GetSnapshot(ctx)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// ListDemoAccounts .
// @router /api/v1/auth/demo-accounts [GET]
func ListDemoAccounts(ctx context.Context, c *app.RequestContext) {
	resp, err := auctionSvc.ListDemoAccounts(ctx)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// Register .
// @router /api/v1/auth/register [POST]
func Register(ctx context.Context, c *app.RequestContext) {
	var req usrpb.RegisterReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := auctionSvc.Register(ctx, &req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// Login .
// @router /api/v1/auth/login [POST]
func Login(ctx context.Context, c *app.RequestContext) {
	var req usrpb.LoginReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := auctionSvc.Login(ctx, &req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// QuickLogin .
// @router /api/v1/auth/quick-login [POST]
func QuickLogin(ctx context.Context, c *app.RequestContext) {
	var req usrpb.QuickLoginReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := auctionSvc.QuickLogin(ctx, &req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// GetMe .
// @router /api/v1/auth/me [GET]
func GetMe(ctx context.Context, c *app.RequestContext) {
	claims := mw.GetClaims(c)
	if claims == nil {
		writeErr(c, errno.ErrUnauthorized)
		return
	}
	resp, err := auctionSvc.GetMe(ctx, claims.UserID)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// CreateProduct .
// @router /api/v1/products [POST]
func CreateProduct(ctx context.Context, c *app.RequestContext) {
	var req aucpb.CreateProductReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := auctionSvc.CreateProduct(ctx, &req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// SaveRuleTemplate .
// @router /api/v1/rule-templates [POST]
func SaveRuleTemplate(ctx context.Context, c *app.RequestContext) {
	var req aucpb.SaveTemplateReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := auctionSvc.SaveRuleTemplate(ctx, &req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// DeleteRuleTemplate .
// @router /api/v1/rule-templates/:template_id [DELETE]
func DeleteRuleTemplate(ctx context.Context, c *app.RequestContext) {
	var req aucpb.TemplateIdReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	if err := auctionSvc.DeleteRuleTemplate(ctx, req.TemplateID); err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, &apipb.SimpleResp{Ok: true})
}

// LaunchAuction .
// @router /api/v1/auctions/launch [POST]
func LaunchAuction(ctx context.Context, c *app.RequestContext) {
	var req aucpb.LaunchAuctionReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := auctionSvc.LaunchAuction(ctx, &req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// ForceEndAuction .
// @router /api/v1/auctions/:auction_id/force-end [POST]
func ForceEndAuction(ctx context.Context, c *app.RequestContext) {
	var req aucpb.AuctionIdReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := auctionSvc.ForceEndAuction(ctx, req.AuctionID)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// ToggleExplain .
// @router /api/v1/auctions/:auction_id/explain [POST]
func ToggleExplain(ctx context.Context, c *app.RequestContext) {
	var req aucpb.AuctionIdReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := auctionSvc.ToggleExplain(ctx, req.AuctionID)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// PlaceBid .
// @router /api/v1/auctions/:auction_id/bids [POST]
func PlaceBid(ctx context.Context, c *app.RequestContext) {
	var req bidpb.PlaceBidReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := auctionSvc.PlaceBid(ctx, mw.GetClaims(c), &req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// PayOrder .
// @router /api/v1/orders/:order_id/pay [POST]
func PayOrder(ctx context.Context, c *app.RequestContext) {
	var req ordpb.PayOrderReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := auctionSvc.PayOrder(ctx, mw.GetClaims(c), &req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// ResetDemo .
// @router /api/v1/demo/reset [POST]
func ResetDemo(ctx context.Context, c *app.RequestContext) {
	var req apipb.EmptyReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := auctionSvc.ResetDemo(ctx)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// GetBotStatus .
// @router /api/v1/bot/status [GET]
func GetBotStatus(ctx context.Context, c *app.RequestContext) {
	c.JSON(consts.StatusOK, auctionSvc.GetBotStatus())
}

// StartBot .
// @router /api/v1/bot/start [POST]
func StartBot(ctx context.Context, c *app.RequestContext) {
	var req apipb.StartBotReq
	_ = c.Bind(&req)
	resp, err := auctionSvc.StartBot(ctx, &req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// StopBot .
// @router /api/v1/bot/stop [POST]
func StopBot(ctx context.Context, c *app.RequestContext) {
	c.JSON(consts.StatusOK, auctionSvc.StopBot())
}

// CreateUser .
// @router /api/v1/users [POST]
func CreateUser(ctx context.Context, c *app.RequestContext) {
	var req usrpb.CreateUserReq
	if err := c.BindAndValidate(&req); err != nil {
		c.String(consts.StatusBadRequest, err.Error())
		return
	}
	resp, err := auctionSvc.CreateUser(ctx, &req)
	if err != nil {
		writeErr(c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}
