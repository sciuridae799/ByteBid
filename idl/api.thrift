namespace go bytebid.api

include "auction.thrift"
include "bid.thrift"
include "order.thrift"
include "user.thrift"

struct EmptyReq {}

struct LiveFeedEvent {
    1: required string id
    2: optional string auctionId
    3: required string type
    4: required string text
    5: optional string highlight
    6: required i64 createdAt
}

struct ListBidsReq {
    1: optional string auction_id (api.query="auction_id")
    2: optional i32 limit (api.query="limit")
}

struct ListBidsResp {
    1: required list<bid.BidRecord> bids
}

struct ListOrdersResp {
    1: required list<order.OrderItem> orders
}

struct ListFeedResp {
    1: required list<LiveFeedEvent> feed
}

struct ForceEndResp {
    1: required bool ok
    2: optional string reason
    3: optional auction.AuctionSession auction
    4: optional order.OrderItem order
}

struct SimpleResp {
    1: required bool ok
}

struct StartBotReq {
    1: optional i32 intervalMs (api.body="intervalMs")
    2: optional i32 maxBids (api.body="maxBids")
}

struct BotStatusResp {
    1: required bool running
    2: optional string auctionId
    3: required i32 intervalMs
    4: required i32 maxBids
    5: required i32 placedCount
}

service ByteBidService {
    // Domain-split Read APIs
    auction.ListProductsResp ListProducts(1: auction.ListProductsReq req) (api.get="/api/v1/products")
    auction.ListAuctionsResp ListAuctions(1: EmptyReq req) (api.get="/api/v1/auctions")
    ListBidsResp ListBids(1: ListBidsReq req) (api.get="/api/v1/bids")
    ListOrdersResp ListOrders(1: EmptyReq req) (api.get="/api/v1/orders")
    auction.ListTemplatesResp ListRuleTemplates(1: EmptyReq req) (api.get="/api/v1/rule-templates")
    ListFeedResp ListFeed(1: EmptyReq req) (api.get="/api/v1/feed")

    // Auth APIs
    user.DemoAccountsResp ListDemoAccounts(1: EmptyReq req) (api.get="/api/v1/auth/accounts")
    user.AuthResp Register(1: user.RegisterReq req) (api.post="/api/v1/auth/register")
    user.AuthResp Login(1: user.LoginReq req) (api.post="/api/v1/auth/login")
    user.AuthResp QuickLogin(1: user.QuickLoginReq req) (api.post="/api/v1/auth/quick-login")
    user.UserProfile GetMe(1: EmptyReq req) (api.get="/api/v1/auth/me")

    // Authenticated buyer / owner actions
    bid.PlaceBidResp PlaceBid(1: bid.PlaceBidReq req) (api.post="/api/v1/auctions/:auction_id/bids")
    bid.SetProxyBidResp SetProxyBid(1: bid.SetProxyBidReq req) (api.post="/api/v1/auctions/:auction_id/proxy-bid")
    bid.CancelProxyBidResp CancelProxyBid(1: auction.AuctionIdReq req) (api.delete="/api/v1/auctions/:auction_id/proxy-bid")
    bid.GetMyProxyBidResp GetMyProxyBid(1: auction.AuctionIdReq req) (api.get="/api/v1/auctions/:auction_id/proxy-bid/me")
    order.OrderItem PayOrder(1: order.PayOrderReq req) (api.post="/api/v1/orders/:order_id/pay")

    // Merchant Product CRUD (RBAC: MERCHANT)
    auction.Product CreateProduct(1: auction.CreateProductReq req) (api.post="/api/v1/products")
    auction.Product UpdateProduct(1: auction.UpdateProductReq req) (api.put="/api/v1/products/:product_id")
    SimpleResp DeleteProduct(1: auction.ProductIdReq req) (api.delete="/api/v1/products/:product_id")

    // Merchant Rule Template CRUD (RBAC: MERCHANT)
    auction.RuleTemplate SaveRuleTemplate(1: auction.SaveTemplateReq req) (api.post="/api/v1/rule-templates")
    auction.RuleTemplate UpdateRuleTemplate(1: auction.UpdateTemplateReq req) (api.put="/api/v1/rule-templates/:template_id")
    SimpleResp DeleteRuleTemplate(1: auction.TemplateIdReq req) (api.delete="/api/v1/rule-templates/:template_id")

    // Merchant Auction Console Actions (RBAC: MERCHANT)
    auction.AuctionSession LaunchAuction(1: auction.LaunchAuctionReq req) (api.post="/api/v1/auctions/launch")
    ForceEndResp ForceEndAuction(1: auction.AuctionIdReq req) (api.post="/api/v1/auctions/:auction_id/force-end")
    auction.AuctionSession ToggleExplain(1: auction.AuctionIdReq req) (api.post="/api/v1/auctions/:auction_id/explain")
    SimpleResp ResetDemo(1: EmptyReq req) (api.post="/api/v1/demo/reset")
    BotStatusResp GetBotStatus(1: EmptyReq req) (api.get="/api/v1/bot/status")
    BotStatusResp StartBot(1: StartBotReq req) (api.post="/api/v1/bot/start")
    BotStatusResp StopBot(1: EmptyReq req) (api.post="/api/v1/bot/stop")

    // Legacy user creation
    user.DemoUser CreateUser(1: user.CreateUserReq req) (api.post="/api/v1/users")
}
