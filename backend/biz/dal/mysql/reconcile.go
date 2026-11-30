package mysql

import "context"

type AuctionBidAgg struct {
	AuctionID string `gorm:"column:auction_id"`
	BidCount  int64  `gorm:"column:bid_count"`
	MaxAmount int64  `gorm:"column:max_amount"`
}

type ReconcileDBStats struct {
	TotalBids           int64
	DupPriceGroups      int64
	DupRequestIDGroups  int64
	TotalOrders         int64
	DupOrderAuctions    int64
	PriceMismatchOrders int64
	BidAggByAuction     map[string]AuctionBidAgg
}

func (r *Repo) CollectReconcileStats(ctx context.Context) (*ReconcileDBStats, error) {
	st := &ReconcileDBStats{
		BidAggByAuction: make(map[string]AuctionBidAgg),
	}

	if err := r.db.WithContext(ctx).Model(&BidRecordRow{}).Count(&st.TotalBids).Error; err != nil {
		return nil, err
	}
	if err := r.db.WithContext(ctx).Model(&OrderRow{}).Count(&st.TotalOrders).Error; err != nil {
		return nil, err
	}

	// Duplicate (auction_id, amount) check -> verifies Lua atomicity / strict price monotonicity
	if err := r.db.WithContext(ctx).Raw(`
		SELECT COUNT(*) FROM (
			SELECT auction_id, amount FROM bid_records GROUP BY auction_id, amount HAVING COUNT(*) > 1
		) t
	`).Scan(&st.DupPriceGroups).Error; err != nil {
		return nil, err
	}

	// Duplicate request_id check -> verifies idempotency
	if err := r.db.WithContext(ctx).Raw(`
		SELECT COUNT(*) FROM (
			SELECT request_id FROM bid_records WHERE request_id <> '' GROUP BY request_id HAVING COUNT(*) > 1
		) t
	`).Scan(&st.DupRequestIDGroups).Error; err != nil {
		return nil, err
	}

	// Duplicate orders per auction -> verifies zero oversell
	if err := r.db.WithContext(ctx).Raw(`
		SELECT COUNT(*) FROM (
			SELECT auction_id FROM orders GROUP BY auction_id HAVING COUNT(*) > 1
		) t
	`).Scan(&st.DupOrderAuctions).Error; err != nil {
		return nil, err
	}

	// Order final_price vs auction current_price mismatch
	if err := r.db.WithContext(ctx).Raw(`
		SELECT COUNT(*) FROM orders o
		JOIN auctions a ON o.auction_id = a.id
		WHERE o.final_price <> a.current_price
	`).Scan(&st.PriceMismatchOrders).Error; err != nil {
		return nil, err
	}

	var aggs []AuctionBidAgg
	if err := r.db.WithContext(ctx).Raw(`
		SELECT auction_id, COUNT(*) AS bid_count, COALESCE(MAX(amount), 0) AS max_amount
		FROM bid_records GROUP BY auction_id
	`).Scan(&aggs).Error; err != nil {
		return nil, err
	}
	for _, a := range aggs {
		st.BidAggByAuction[a.AuctionID] = a
	}

	return st, nil
}
