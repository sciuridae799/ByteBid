package redis

import "context"

func (c *Client) GetBidStreamBacklog(ctx context.Context) (pending int64, lag int64, err error) {
	xp, err := c.RDB.XPending(ctx, c.KeyBidStream(), c.StreamGroup()).Result()
	if err == nil && xp != nil {
		pending = xp.Count
	}
	groups, gerr := c.RDB.XInfoGroups(ctx, c.KeyBidStream()).Result()
	if gerr == nil {
		for _, g := range groups {
			if g.Name == c.StreamGroup() {
				if g.Lag > 0 {
					lag = g.Lag
				}
				if g.Pending > pending {
					pending = g.Pending
				}
				break
			}
		}
	}
	return pending, lag, nil
}
