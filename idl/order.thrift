namespace go bytebid.order

struct OrderItem {
    1: required string id
    2: required string auctionId
    3: required string productId
    4: required string productTitle
    5: required string winnerUserId
    6: required string winnerName
    7: required i64 finalPrice
    8: required string status
    9: required i64 payDeadlineAt
    10: optional i64 paidAt
    11: required i64 createdAt
    12: required string address
}

struct PayOrderReq {
    1: required string order_id (api.path="order_id")
    2: optional string address (api.body="address")
}
