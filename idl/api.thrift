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

service ByteBidService {
    SnapshotResp GetSnapshot(1: EmptyReq req) (api.get="/api/v1/snapshot")
    auction.Product CreateProduct(1: auction.CreateProductReq req) (api.post="/api/v1/products")
    auction.RuleTemplate SaveRuleTemplate(1: auction.SaveTemplateReq req) (api.post="/api/v1/rule-templates")
    SimpleResp DeleteRuleTemplate(1: auction.TemplateIdReq req) (api.delete="/api/v1/rule-templates/:template_id")
    auction.AuctionSession LaunchAuction(1: auction.LaunchAuctionReq req) (api.post="/api/v1/auctions/launch")
    ForceEndResp ForceEndAuction(1: auction.AuctionIdReq req) (api.post="/api/v1/auctions/:auction_id/force-end")
    auction.AuctionSession ToggleExplain(1: auction.AuctionIdReq req) (api.post="/api/v1/auctions/:auction_id/explain")
    bid.PlaceBidResp PlaceBid(1: bid.PlaceBidReq req) (api.post="/api/v1/auctions/:auction_id/bids")
    order.OrderItem PayOrder(1: order.PayOrderReq req) (api.post="/api/v1/orders/:order_id/pay")
    SnapshotResp ResetDemo(1: EmptyReq req) (api.post="/api/v1/demo/reset")
    user.DemoUser CreateUser(1: user.CreateUserReq req) (api.post="/api/v1/users")
}
