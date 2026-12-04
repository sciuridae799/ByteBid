namespace go bytebid.auction

struct ProductVisual {
    1: required string gradient
    2: required string accent
    3: required string motif
    4: required string badge
    5: required string origin
    6: required string spec
}

struct Product {
    1: required string id
    2: required string title
    3: required string subtitle
    4: required string category
    5: required list<string> serviceTags
    6: required ProductVisual visual
    7: required i64 createdAt
    8: optional string imageUrl
}

struct AuctionRule {
    1: required i64 startPrice
    2: required string incrementMode
    3: required i64 fixedIncrement
    4: optional i64 buyoutPrice
    5: required i32 durationSec
    6: required i32 extendSec
    7: required i32 payWindowSec
}

struct AuctionSession {
    1: required string id
    2: required string productId
    3: required string status
    4: required bool isExplaining
    5: required AuctionRule rule
    6: required i64 currentPrice
    7: required i32 bidCount
    8: required i32 viewerCount
    9: optional string leaderUserId
    10: optional string leaderName
    11: optional i64 startedAt
    12: optional i64 endAt
    13: optional i64 endedAt
    14: optional string endReason
    15: required i32 extendedCount
    16: required i64 version
    17: optional i32 proxyBidCount
}

struct RuleTemplate {
    1: required string id
    2: required string name
    3: required string description
    4: required AuctionRule rule
}

struct ListProductsReq {
    1: optional string q (api.query="q")
    2: optional string category (api.query="category")
}

struct ListProductsResp {
    1: required list<Product> products
}

struct ListAuctionsResp {
    1: required i64 serverTime
    2: required list<AuctionSession> auctions
}

struct ListTemplatesResp {
    1: required list<RuleTemplate> templates
}

struct CreateProductReq {
    1: required string title (api.body="title")
    2: optional string subtitle (api.body="subtitle")
    3: required string category (api.body="category")
    4: optional string origin (api.body="origin")
    5: optional string spec (api.body="spec")
    6: required string motif (api.body="motif")
    7: optional list<string> serviceTags (api.body="serviceTags")
    8: optional string imageUrl (api.body="imageUrl")
}

struct UpdateProductReq {
    1: required string product_id (api.path="product_id")
    2: required string title (api.body="title")
    3: optional string subtitle (api.body="subtitle")
    4: required string category (api.body="category")
    5: optional string origin (api.body="origin")
    6: optional string spec (api.body="spec")
    7: required string motif (api.body="motif")
    8: optional list<string> serviceTags (api.body="serviceTags")
    9: optional string imageUrl (api.body="imageUrl")
}

struct ProductIdReq {
    1: required string product_id (api.path="product_id")
}

struct LaunchAuctionReq {
    1: required string productId (api.body="productId")
    2: required AuctionRule rule (api.body="rule")
}

struct AuctionIdReq {
    1: required string auction_id (api.path="auction_id")
}

struct SaveTemplateReq {
    1: required string name (api.body="name")
    2: optional string description (api.body="description")
    3: required AuctionRule rule (api.body="rule")
}

struct UpdateTemplateReq {
    1: required string template_id (api.path="template_id")
    2: required string name (api.body="name")
    3: optional string description (api.body="description")
    4: required AuctionRule rule (api.body="rule")
}

struct TemplateIdReq {
    1: required string template_id (api.path="template_id")
}
