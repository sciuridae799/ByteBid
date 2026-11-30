package ops

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/cloudwego/hertz/pkg/protocol/consts"
)

func (h *Handler) GetLoadtestStatus(ctx context.Context, c *app.RequestContext) {
	h.proxyLoadgen(ctx, c, http.MethodGet, "/status", nil)
}

func (h *Handler) RunLoadtest(ctx context.Context, c *app.RequestContext) {
	raw := c.Request.Body()
	var probe struct {
		Env string `json:"env"`
	}
	if err := json.Unmarshal(raw, &probe); err != nil {
		c.JSON(consts.StatusBadRequest, map[string]string{"error": "invalid json"})
		return
	}
	env := strings.ToLower(strings.TrimSpace(probe.Env))
	if env != "" && env != "boe" {
		c.JSON(consts.StatusForbidden, map[string]string{"error": "仅允许对 BOE 线下环境执行压测，已拒绝 CN 生产环境"})
		return
	}
	h.proxyLoadgen(ctx, c, http.MethodPost, "/run", raw)
}

func (h *Handler) StopLoadtest(ctx context.Context, c *app.RequestContext) {
	h.proxyLoadgen(ctx, c, http.MethodPost, "/stop", nil)
}

func (h *Handler) ClearLoadtestHistory(ctx context.Context, c *app.RequestContext) {
	h.proxyLoadgen(ctx, c, http.MethodDelete, "/history", nil)
}

// GetLoadtestMetrics returns short-window BOE throughput & P50/P95/P99 series for inline PTS charts.
func (h *Handler) GetLoadtestMetrics(ctx context.Context, c *app.RequestContext) {
	winMin := 10
	switch string(c.Query("range")) {
	case "5m":
		winMin = 5
	case "15m":
		winMin = 15
	case "30m":
		winMin = 30
	}
	end := time.Now()
	start := end.Add(-time.Duration(winMin) * time.Minute)
	step := 5
	if winMin >= 15 {
		step = 10
	}

	const job = `job="bytebid-api-boe"`
	qpsExpr := `sum(rate(bytebid_http_requests_total{` + job + `}[30s])) or vector(0)`
	err5Expr := `sum(rate(bytebid_http_requests_total{` + job + `,status=~"5.."}[30s])) or vector(0)`
	p50Expr := `1000 * histogram_quantile(0.50, sum(rate(bytebid_http_request_duration_seconds_bucket{` + job + `}[30s])) by (le))`
	p95Expr := `1000 * histogram_quantile(0.95, sum(rate(bytebid_http_request_duration_seconds_bucket{` + job + `}[30s])) by (le))`
	p99Expr := `1000 * histogram_quantile(0.99, sum(rate(bytebid_http_request_duration_seconds_bucket{` + job + `}[30s])) by (le))`

	var (
		wg                                      sync.WaitGroup
		qpsS, err5S, p50S, p95S, p99S           []Series
	)
	run := func(fn func()) { wg.Add(1); go func() { defer wg.Done(); fn() }() }
	run(func() { qpsS, _ = h.queryPromRange(ctx, qpsExpr, start, end, step) })
	run(func() { err5S, _ = h.queryPromRange(ctx, err5Expr, start, end, step) })
	run(func() { p50S, _ = h.queryPromRange(ctx, p50Expr, start, end, step) })
	run(func() { p95S, _ = h.queryPromRange(ctx, p95Expr, start, end, step) })
	run(func() { p99S, _ = h.queryPromRange(ctx, p99Expr, start, end, step) })
	wg.Wait()

	pick := func(list []Series, name, color string, dashed bool) Series {
		if len(list) == 0 {
			return Series{Name: name, Color: color, Dashed: dashed, Points: []Point{}}
		}
		s := list[0]
		s.Name = name
		s.Color = color
		s.Dashed = dashed
		return s
	}

	c.JSON(consts.StatusOK, map[string]any{
		"env":   "boe",
		"range": winMin,
		"step":  step,
		"qpsSeries": []Series{
			pick(qpsS, "总 QPS", "#1664FF", false),
			pick(err5S, "5xx 速率", "#F53F3F", true),
		},
		"latencySeries": []Series{
			pick(p99S, "P99", "#F53F3F", false),
			pick(p95S, "P95", "#F59E0B", false),
			pick(p50S, "P50", "#10B981", true),
		},
	})
}

func (h *Handler) proxyLoadgen(ctx context.Context, c *app.RequestContext, method, path string, body []byte) {
	var r io.Reader
	if len(body) > 0 {
		r = bytes.NewReader(body)
	}
	req, err := http.NewRequestWithContext(ctx, method, strings.TrimRight(h.opts.LoadgenURL, "/")+path, r)
	if err != nil {
		c.JSON(consts.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	if len(body) > 0 {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := h.httpClient.Do(req)
	if err != nil {
		c.JSON(consts.StatusBadGateway, map[string]string{"error": "连接 2 号机压测执行器失败: " + err.Error()})
		return
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	c.Data(resp.StatusCode, "application/json; charset=utf-8", data)
}
