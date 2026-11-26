package errno

import "errors"

var (
	ErrAuctionNotFound = errors.New("竞拍场次不存在")
	ErrProductNotFound = errors.New("商品不存在")
	ErrOrderNotFound   = errors.New("订单不存在")
	ErrLiveConflict    = errors.New("直播间同一时刻仅支持 1 件商品在拍，请等待当前场次结拍")
	ErrInvalidParam    = errors.New("请求参数不合法")
)
