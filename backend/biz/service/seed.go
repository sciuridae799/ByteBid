package service

import (
	"time"

	"bytebid/backend/biz/dal/mysql"
)

type motifPreset struct {
	Gradient string
	Accent   string
	Badge    string
}

var motifPresets = map[string]motifPreset{
	"jade":   {Gradient: "from-emerald-950 via-teal-900 to-slate-950", Accent: "#34d399", Badge: "天然A货 · 附证书"},
	"wood":   {Gradient: "from-amber-950 via-orange-950 to-stone-950", Accent: "#f59e0b", Badge: "海南老料 · 一物一拍"},
	"scroll": {Gradient: "from-stone-900 via-zinc-800 to-neutral-950", Accent: "#e2e8f0", Badge: "名家真迹 · 宣纸装裱"},
	"liquor": {Gradient: "from-red-950 via-rose-950 to-zinc-950", Accent: "#fb7185", Badge: "年份珍藏 · 保真溯源"},
	"tea":    {Gradient: "from-indigo-950 via-slate-900 to-zinc-950", Accent: "#818cf8", Badge: "手工柴烧 · 孤品建盏"},
	"watch":  {Gradient: "from-sky-950 via-slate-900 to-neutral-950", Accent: "#38bdf8", Badge: "专柜溯源 · 顺丰保价"},
}

func i64Ptr(v int64) *int64   { return &v }
func strPtr(v string) *string { return &v }

func buildSeedData() (
	[]mysql.ProductRow,
	[]mysql.RuleTemplateRow,
	[]mysql.AuctionRow,
	[]mysql.BidRecordRow,
	[]mysql.OrderRow,
	[]mysql.DemoUserRow,
) {
	now := time.Now().UnixMilli()

	products := []mysql.ProductRow{
		{
			ID: "prod_jade_01", Title: "缅甸天然冰种阳绿翡翠平安扣吊坠",
			Subtitle: "18K 金扣头镶嵌 · 质地通透起荧光 · 附 NGTC 国检证书", Category: "珠宝文玩",
			Origin: "云南瑞丽源头直发", Spec: "直径 24.6mm · 重 8.4g", Motif: "jade",
			Gradient: motifPresets["jade"].Gradient, Accent: motifPresets["jade"].Accent, Badge: motifPresets["jade"].Badge,
			ServiceTagsJSON: `["默认包邮","假一赔十","晚发即赔","一物一拍"]`, CreatedAt: now - 5*3600_000,
		},
		{
			ID: "prod_wood_02", Title: "海南黄花梨 2.0 满水波纹老料手串",
			Subtitle: "油梨紫油料 · 鬼脸对眼纹理 · 顺丰保价礼盒", Category: "木作收藏",
			Origin: "海南海口匠人手作", Spec: "20mm × 12颗 · 54.2g", Motif: "wood",
			Gradient: motifPresets["wood"].Gradient, Accent: motifPresets["wood"].Accent, Badge: motifPresets["wood"].Badge,
			ServiceTagsJSON: `["默认包邮","7天无理由","鉴定保真"]`, CreatedAt: now - 4*3600_000,
		},
		{
			ID: "prod_tea_03", Title: "建阳非遗大师手工柴烧曜变油滴建盏",
			Subtitle: "原矿铁胎 · 1320°C 龙窑自然窑变 · 附收藏证与锦盒", Category: "茶器非遗",
			Origin: "福建南平建阳产区", Spec: "口径 9.2cm · 高 5.4cm", Motif: "tea",
			Gradient: motifPresets["tea"].Gradient, Accent: motifPresets["tea"].Accent, Badge: motifPresets["tea"].Badge,
			ServiceTagsJSON: `["默认包邮","破损包赔","一物一拍"]`, CreatedAt: now - 3*3600_000,
		},
		{
			ID: "prod_scroll_04", Title: "名家手写小楷《兰亭序》洒金宣纸条屏",
			Subtitle: "手工绫布精裱 · 孤品落款钤印 · 宜书房茶室悬挂", Category: "书画艺术",
			Origin: "浙江杭州西泠画院", Spec: "画芯 136cm × 34cm", Motif: "scroll",
			Gradient: motifPresets["scroll"].Gradient, Accent: motifPresets["scroll"].Accent, Badge: motifPresets["scroll"].Badge,
			ServiceTagsJSON: `["默认包邮","真迹保真","专业防潮包装"]`, CreatedAt: now - 2*3600_000,
		},
		{
			ID: "prod_liquor_05", Title: "2012 年陈年坤沙酱香收藏礼盒（53° 500ml）",
			Subtitle: "核心产区老酒库藏 · 瓶身完好无跑酒 · 顺丰直达", Category: "陈年名酒",
			Origin: "贵州仁怀茅台镇", Spec: "53%vol · 500ml × 1瓶", Motif: "liquor",
			Gradient: motifPresets["liquor"].Gradient, Accent: motifPresets["liquor"].Accent, Badge: motifPresets["liquor"].Badge,
			ServiceTagsJSON: `["默认包邮","溯源防伪","破损包赔"]`, CreatedAt: now - 3600_000,
		},
	}

	templates := []mysql.RuleTemplateRow{
		{
			ID: "tpl_traffic", Name: "0元人气拉流 · 阶梯加价",
			Description: "适合开场引流与拉长停留，自动按官方 8 档阶梯递增，末段 10 秒防狙击延时",
			StartPrice: 0, IncrementMode: "RULE_BASED", FixedIncrement: 10, BuyoutPrice: nil,
			DurationSec: 180, ExtendSec: 10, PayWindowSec: 86400, CreatedAt: now - 3000,
		},
		{
			ID: "tpl_premium", Name: "高客单臻品 · 固定加价封顶",
			Description: "适合标品/老料收藏，固定加价 ¥50，设封顶一口价，达到即刻落槌成交",
			StartPrice: 299, IncrementMode: "FIXED", FixedIncrement: 50, BuyoutPrice: i64Ptr(2888),
			DurationSec: 300, ExtendSec: 15, PayWindowSec: 86400, CreatedAt: now - 2000,
		},
		{
			ID: "tpl_flash", Name: "30秒闪电快拍 · 可测强制结拍",
			Description: "快节奏 30 秒场次 + 10 秒延时 + 无封顶，适合快速验证防狙击延时与强制结拍",
			StartPrice: 10, IncrementMode: "RULE_BASED", FixedIncrement: 10, BuyoutPrice: nil,
			DurationSec: 30, ExtendSec: 10, PayWindowSec: 1800, CreatedAt: now - 1000,
		},
	}

	liveStart := now - 30_000
	liveEnd := now + 150_000

	auctions := []mysql.AuctionRow{
		{
			ID: "auc_live_01", ProductID: "prod_jade_01", Status: "LIVE", IsExplaining: true,
			StartPrice: 0, IncrementMode: "RULE_BASED", FixedIncrement: 10, BuyoutPrice: i64Ptr(1280),
			DurationSec: 180, ExtendSec: 10, PayWindowSec: 86400,
			CurrentPrice: 190, BidCount: 4, ViewerCount: 168,
			LeaderUserID: strPtr("u_chen"), LeaderName: strPtr("陈墨轩"),
			StartedAt: i64Ptr(liveStart), EndAt: i64Ptr(liveEnd), ExtendedCount: 0, Version: 4, CreatedAt: now - 5000,
		},
		{
			ID: "auc_prev_02", ProductID: "prod_wood_02", Status: "PREVIEW", IsExplaining: false,
			StartPrice: 199, IncrementMode: "FIXED", FixedIncrement: 50, BuyoutPrice: i64Ptr(3888),
			DurationSec: 180, ExtendSec: 15, PayWindowSec: 86400,
			CurrentPrice: 199, BidCount: 0, ViewerCount: 94, Version: 0, CreatedAt: now - 4000,
		},
		{
			ID: "auc_prev_03", ProductID: "prod_tea_03", Status: "PREVIEW", IsExplaining: false,
			StartPrice: 10, IncrementMode: "RULE_BASED", FixedIncrement: 10, BuyoutPrice: nil,
			DurationSec: 30, ExtendSec: 10, PayWindowSec: 1800,
			CurrentPrice: 10, BidCount: 0, ViewerCount: 62, Version: 0, CreatedAt: now - 3000,
		},
		{
			ID: "auc_prev_04", ProductID: "prod_scroll_04", Status: "PREVIEW", IsExplaining: false,
			StartPrice: 88, IncrementMode: "RULE_BASED", FixedIncrement: 20, BuyoutPrice: nil,
			DurationSec: 60, ExtendSec: 10, PayWindowSec: 86400,
			CurrentPrice: 88, BidCount: 0, ViewerCount: 41, Version: 0, CreatedAt: now - 2000,
		},
		{
			ID: "auc_sold_05", ProductID: "prod_liquor_05", Status: "SOLD", IsExplaining: false,
			StartPrice: 500, IncrementMode: "FIXED", FixedIncrement: 100, BuyoutPrice: i64Ptr(2600),
			DurationSec: 180, ExtendSec: 10, PayWindowSec: 86400,
			CurrentPrice: 1400, BidCount: 5, ViewerCount: 215,
			LeaderUserID: strPtr("u_su"), LeaderName: strPtr("苏婉晴"),
			StartedAt: i64Ptr(now - 1200_000), EndAt: i64Ptr(now - 1000_000),
			EndedAt: i64Ptr(now - 1000_000), EndReason: strPtr("TIMEOUT"),
			ExtendedCount: 2, Version: 5, CreatedAt: now - 1200_000,
		},
	}

	bids := []mysql.BidRecordRow{
		{ID: "bid_04", AuctionID: "auc_live_01", UserID: "u_chen", UserName: "陈墨轩", Amount: 190, RequestID: "seed_req_04", CreatedAt: now - 10_000},
		{ID: "bid_03", AuctionID: "auc_live_01", UserID: "u_su", UserName: "苏婉晴", Amount: 170, RequestID: "seed_req_03", CreatedAt: now - 16_000},
		{ID: "bid_02", AuctionID: "auc_live_01", UserID: "u_chen", UserName: "陈墨轩", Amount: 150, RequestID: "seed_req_02", CreatedAt: now - 22_000},
		{ID: "bid_01", AuctionID: "auc_live_01", UserID: "u_su", UserName: "苏婉晴", Amount: 120, RequestID: "seed_req_01", CreatedAt: now - 27_000},
		{ID: "bid_hist_01", AuctionID: "auc_sold_05", UserID: "u_su", UserName: "苏婉晴", Amount: 1400, TriggeredExtend: true, RequestID: "seed_req_05", CreatedAt: now - 1008_000},
	}

	orders := []mysql.OrderRow{
		{
			ID: "ord_hist_01", AuctionID: "auc_sold_05", ProductID: "prod_liquor_05",
			ProductTitle: "2012 年陈年坤沙酱香收藏礼盒（53° 500ml）",
			WinnerUserID: "u_su", WinnerName: "苏婉晴", FinalPrice: 1400, Status: "PAID",
			PayDeadlineAt: now + 85000_000, PaidAt: i64Ptr(now - 920_000),
			Address: "杭州市余杭区文一西路 · 苏婉晴 138****6621", CreatedAt: now - 1000_000,
		},
	}

	users := []mysql.DemoUserRow{
		{ID: "u_lin", Name: "林晓微", AvatarBg: "from-rose-500 to-orange-500", AvatarText: "林", CreatedAt: now - 10000},
		{ID: "u_chen", Name: "陈墨轩", AvatarBg: "from-blue-500 to-cyan-500", AvatarText: "陈", CreatedAt: now - 9000},
		{ID: "u_su", Name: "苏婉晴", AvatarBg: "from-violet-500 to-fuchsia-500", AvatarText: "苏", CreatedAt: now - 8000},
	}

	return products, templates, auctions, bids, orders, users
}
