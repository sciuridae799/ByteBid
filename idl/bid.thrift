namespace go bytebid.bid

include "auction.thrift"
include "order.thrift"

struct BidRecord {
    1: required string id
    2: required string auctionId
    3: required string userId
    4: required string userName
    5: required i64 amount
    6: required bool isBuyout
    7: required bool triggeredExtend
    8: required i64 createdAt
    9: optional bool isAutoBid
}

struct PlaceBidReq {
    1: required string auction_id (api.path="auction_id")
    2: optional string idempotency_key (api.header="Idempotency-Key")
    3: optional string userId (api.body="userId")
    4: optional string userName (api.body="userName")
    5: required i64 amount (api.body="amount")
    6: required string requestId (api.body="requestId")
}

struct PlaceBidResp {
    1: required bool accepted
    2: optional string reason
    3: optional BidRecord bid
    4: optional auction.AuctionSession auction
    5: optional order.OrderItem order
    6: optional string outbidUserId
    7: optional i64 outbidAmount
    8: optional BidRecord autoBid
}

struct ProxyBidItem {
    1: required string id
    2: required string auctionId
    3: required string userId
    4: required string userName
    5: required i64 maxPrice
    6: required string status
    7: required i32 autoBidCount
    8: required i64 createdAt
    9: required i64 updatedAt
}

struct SetProxyBidReq {
    1: required string auction_id (api.path="auction_id")
    2: optional string idempotency_key (api.header="Idempotency-Key")
    3: required i64 maxPrice (api.body="maxPrice")
    4: optional string requestId (api.body="requestId")
}

struct SetProxyBidResp {
    1: required bool ok
    2: optional string reason
    3: optional ProxyBidItem proxyBid
    4: optional auction.AuctionSession auction
    5: optional list<BidRecord> bids
    6: optional order.OrderItem order
    7: optional bool tieLost
}

struct GetMyProxyBidResp {
    1: optional ProxyBidItem proxyBid
}

struct CancelProxyBidResp {
    1: required bool ok
    2: optional string reason
    3: optional auction.AuctionSession auction
}
