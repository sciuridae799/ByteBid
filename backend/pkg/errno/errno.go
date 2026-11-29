package errno

import "errors"

var (
	ErrAuctionNotFound = errors.New("竞拍场次不存在")
	ErrProductNotFound = errors.New("商品不存在")
	ErrOrderNotFound   = errors.New("订单不存在")
	ErrNotFound     = errors.New("记录不存在")
	ErrUserNotFound    = errors.New("账号不存在")
	ErrLiveConflict    = errors.New("直播间同一时刻仅支持 1 件商品在拍，请等待当前场次结拍")
	ErrNoLiveAuction   = errors.New("当前直播间没有正在竞拍的商品，请先开拍")
	ErrInvalidParam    = errors.New("请求参数不合法")
	ErrUnauthorized    = errors.New("请先登录后再操作")
	ErrForbidden       = errors.New("权限不足，无权执行此操作")
	ErrUserExists      = errors.New("该用户名已被注册")
	ErrInvalidCreds    = errors.New("用户名或密码错误")
)
