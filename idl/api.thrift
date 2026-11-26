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

struct SnapshotResp {
    1: required i64 serverTime
    2: required list<auction.Product> products
    3: required list<auction.AuctionSession> auctions
    4: required list<bid.BidRecord> bids
    5: required list<order.OrderItem> orders
    6: required list<auction.RuleTemplate> templates
    7: required list<LiveFeedEvent> feed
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
    // Public read & auth
    SnapshotResp GetSnapshot(1: EmptyReq req) (api.get="/api/v1/snapshot")
    user.DemoAccountsResp ListDemoAccounts(1: EmptyReq req) (api.get="/api/v1/auth/demo-accounts")
    user.AuthResp Register(1: user.RegisterReq req) (api.post="/api/v1/auth/register")
    user.AuthResp Login(1: user.LoginReq req) (api.post="/api/v1/auth/login")
    user.AuthResp QuickLogin(1: user.QuickLoginReq req) (api.post="/api/v1/auth/quick-login")
    user.UserProfile GetMe(1: EmptyReq req) (api.get="/api/v1/auth/me")

    // Authenticated buyer / owner actions
    bid.PlaceBidResp PlaceBid(1: bid.PlaceBidReq req) (api.post="/api/v1/auctions/:auction_id/bids")
    order.OrderItem PayOrder(1: order.PayOrderReq req) (api.post="/api/v1/orders/:order_id/pay")

    // Merchant console actions (RBAC: MERCHANT)
    auction.Product CreateProduct(1: auction.CreateProductReq req) (api.post="/api/v1/products")
    auction.RuleTemplate SaveRuleTemplate(1: auction.SaveTemplateReq req) (api.post="/api/v1/rule-templates")
    SimpleResp DeleteRuleTemplate(1: auction.TemplateIdReq req) (api.delete="/api/v1/rule-templates/:template_id")
    auction.AuctionSession LaunchAuction(1: auction.LaunchAuctionReq req) (api.post="/api/v1/auctions/launch")
    ForceEndResp ForceEndAuction(1: auction.AuctionIdReq req) (api.post="/api/v1/auctions/:auction_id/force-end")
    auction.AuctionSession ToggleExplain(1: auction.AuctionIdReq req) (api.post="/api/v1/auctions/:auction_id/explain")
    SnapshotResp ResetDemo(1: EmptyReq req) (api.post="/api/v1/demo/reset")
    BotStatusResp GetBotStatus(1: EmptyReq req) (api.get="/api/v1/bot/status")
    BotStatusResp StartBot(1: StartBotReq req) (api.post="/api/v1/bot/start")
    BotStatusResp StopBot(1: EmptyReq req) (api.post="/api/v1/bot/stop")

    // Legacy demo user creation
    user.DemoUser CreateUser(1: user.CreateUserReq req) (api.post="/api/v1/users")
}
