package ops

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/cloudwego/hertz/pkg/app/server"
	"github.com/cloudwego/hertz/pkg/protocol/consts"
)

const (
	appNodeInstance = "bytebid-app"
	obsNodeInstance = "bytebid-monitor"
)

type registeredEndpoint struct {
	Method string
	Path   string
}

var officialEndpoints = []registeredEndpoint{
	{Method: "GET", Path: "/api/v1/products"},
	{Method: "POST", Path: "/api/v1/products"},
	{Method: "PUT", Path: "/api/v1/products/:product_id"},
	{Method: "DELETE", Path: "/api/v1/products/:product_id"},
	{Method: "POST", Path: "/api/v1/uploads/image"},
	{Method: "GET", Path: "/api/v1/auctions"},
	{Method: "POST", Path: "/api/v1/auctions/launch"},
	{Method: "POST", Path: "/api/v1/auctions/:auction_id/bids"},
	{Method: "POST", Path: "/api/v1/auctions/:auction_id/explain"},
	{Method: "POST", Path: "/api/v1/auctions/:auction_id/force-end"},
	{Method: "GET", Path: "/api/v1/bids"},
	{Method: "GET", Path: "/api/v1/feed"},
	{Method: "GET", Path: "/api/v1/orders"},
	{Method: "POST", Path: "/api/v1/orders/:order_id/pay"},
	{Method: "GET", Path: "/api/v1/rule-templates"},
	{Method: "POST", Path: "/api/v1/rule-templates"},
	{Method: "PUT", Path: "/api/v1/rule-templates/:template_id"},
	{Method: "DELETE", Path: "/api/v1/rule-templates/:template_id"},
	{Method: "GET", Path: "/api/v1/auth/accounts"},
	{Method: "GET", Path: "/api/v1/auth/me"},
	{Method: "POST", Path: "/api/v1/auth/login"},
	{Method: "POST", Path: "/api/v1/auth/register"},
	{Method: "POST", Path: "/api/v1/auth/quick-login"},
	{Method: "POST", Path: "/api/v1/users"},
}

var officialPaths = func() []string {
	seen := make(map[string]struct{}, len(officialEndpoints))
	out := make([]string, 0, len(officialEndpoints))
	for _, ep := range officialEndpoints {
		if _, ok := seen[ep.Path]; !ok {
			seen[ep.Path] = struct{}{}
			out = append(out, ep.Path)
		}
	}
	sort.Strings(out)
	return out
}()

type Options struct {
	DefaultEnv      string
	PromURL         string
	AlertmanagerURL string
	LokiURL         string
	ApolloConfigURL string
	ApolloAdminURL  string
	ApolloPortalURL string
	LoadgenURL      string
}

type Handler struct {
	opts       Options
	httpClient *http.Client
}

func RegisterRoutes(h *server.Hertz, opts Options) {
	if opts.DefaultEnv == "" {
		opts.DefaultEnv = "boe"
	}
	if opts.PromURL == "" {
		opts.PromURL = "http://127.0.0.1:9090"
	}
	if opts.AlertmanagerURL == "" {
		opts.AlertmanagerURL = "http://127.0.0.1:9093"
	}
	if opts.LokiURL == "" {
		opts.LokiURL = "http://10.10.0.2:3100"
	}
	if opts.ApolloConfigURL == "" {
		opts.ApolloConfigURL = "http://10.10.0.1:8085/apollo-config"
	}
	if opts.ApolloAdminURL == "" {
		opts.ApolloAdminURL = "http://10.10.0.1:8085/apollo-admin"
	}
	if opts.ApolloPortalURL == "" {
		opts.ApolloPortalURL = "http://118.145.147.65:8070"
	}
	if opts.LoadgenURL == "" {
		opts.LoadgenURL = "http://10.10.0.2:9095"
	}

	hd := &Handler{
		opts:       opts,
		httpClient: &http.Client{Timeout: 8 * time.Second},
	}

	g := h.Group("/api/v1/ops")
	g.GET("/overview", hd.handleOverview)
	g.GET("/endpoints", hd.handleEndpoints)
	g.GET("/storage", hd.handleStorage)
	g.GET("/runtime", hd.handleRuntime)
	g.GET("/nodes", hd.handleNodes)
	g.GET("/config", hd.handleConfig)
	g.GET("/logs", hd.handleLogs)
	g.GET("/loadtest/status", hd.GetLoadtestStatus)
	g.POST("/loadtest/run", hd.RunLoadtest)
	g.POST("/loadtest/stop", hd.StopLoadtest)
	g.GET("/loadtest/metrics", hd.GetLoadtestMetrics)
	g.DELETE("/loadtest/history", hd.ClearLoadtestHistory)
}

// ---------- DTOs ----------

type Point struct {
	Ts  int64    `json:"ts"`
	Val *float64 `json:"val"`
}

type Series struct {
	Name    string  `json:"name"`
	Color   string  `json:"color,omitempty"`
	Dashed  bool    `json:"dashed,omitempty"`
	Current float64 `json:"current"`
	Avg     float64 `json:"avg"`
	Max     float64 `json:"max"`
	Min     float64 `json:"min"`
	Points  []Point `json:"points"`
}

type HighlightArea struct {
	StartMs int64  `json:"startMs"`
	EndMs   int64  `json:"endMs"`
	Label   string `json:"label,omitempty"`
}

type ChartData struct {
	Unit       string          `json:"unit"`
	SloLine    *float64        `json:"sloLine,omitempty"`
	Highlights []HighlightArea `json:"highlights,omitempty"`
	Series     []Series        `json:"series"`
}

type AnomalyItem struct {
	ID        string  `json:"id"`
	Severity  string  `json:"severity"`
	Category  string  `json:"category"`
	Title     string  `json:"title"`
	Summary   string  `json:"summary"`
	Metric    string  `json:"metric"`
	Value     float64 `json:"value"`
	Threshold float64 `json:"threshold"`
	StartMs   int64   `json:"startMs"`
	EndMs     int64   `json:"endMs"`
}

type SLIItem struct {
	Name    string `json:"name"`
	Target  string `json:"target"`
	Current string `json:"current"`
	Status  string `json:"status"`
	Detail  string `json:"detail"`
}

type OpsEvent struct {
	ID       string `json:"id"`
	Type     string `json:"type"`
	Tag      string `json:"tag"`
	Title    string `json:"title"`
	Desc     string `json:"desc"`
	Cluster  string `json:"cluster"`
	Operator string `json:"operator"`
	Ts       int64  `json:"ts"`
}

type AlertItem struct {
	Name     string            `json:"name"`
	Severity string            `json:"severity"`
	State    string            `json:"state"`
	Summary  string            `json:"summary"`
	StartsAt string            `json:"startsAt"`
	Labels   map[string]string `json:"labels"`
}

type EndpointRow struct {
	Method       string  `json:"method"`
	Path         string  `json:"path"`
	QPS          float64 `json:"qps"`
	Availability float64 `json:"availability"`
	P50Ms        float64 `json:"p50Ms"`
	P95Ms        float64 `json:"p95Ms"`
	P99Ms        float64 `json:"p99Ms"`
	Err4xxQPS    float64 `json:"err4xxQps"`
	Err5xxQPS    float64 `json:"err5xxQps"`
}

type NodeSummary struct {
	Instance    string   `json:"instance"`
	Name        string   `json:"name"`
	Role        string   `json:"role"`
	IP          string   `json:"ip"`
	Spec        string   `json:"spec"`
	Up          bool     `json:"up"`
	CpuPct      float64  `json:"cpuPct"`
	MemUsedGb   float64  `json:"memUsedGb"`
	MemTotalGb  float64  `json:"memTotalGb"`
	MemPct      float64  `json:"memPct"`
	DiskUsedPct float64  `json:"diskUsedPct"`
	Load1       float64  `json:"load1"`
	UptimeSec   int64    `json:"uptimeSec"`
	Components  []string `json:"components"`
}

type TargetRow struct {
	Job              string  `json:"job"`
	Instance         string  `json:"instance"`
	Env              string  `json:"env"`
	Health           string  `json:"health"`
	ScrapeDurationMs float64 `json:"scrapeDurationMs"`
	LastScrape       string  `json:"lastScrape"`
}

type LogEntry struct {
	Ts    int64  `json:"ts"`
	Job   string `json:"job"`
	Level string `json:"level"`
	Line  string `json:"line"`
	Env   string `json:"env,omitempty"`
}

// ---------- Helpers ----------

func (h *Handler) resolveEnvAndJob(c *app.RequestContext) (string, string) {
	env := strings.ToLower(strings.TrimSpace(string(c.Query("env"))))
	if env != "prod" && env != "boe" {
		env = h.opts.DefaultEnv
	}
	if env == "prod" {
		return "prod", "bytebid-api"
	}
	return "boe", "bytebid-api-boe"
}

func resolveWindow(rangeStr, stepStr string) (time.Time, time.Time, int) {
	now := time.Now().Truncate(time.Second)
	var dur time.Duration
	switch rangeStr {
	case "15m":
		dur = 15 * time.Minute
	case "30m":
		dur = 30 * time.Minute
	case "6h":
		dur = 6 * time.Hour
	case "24h":
		dur = 24 * time.Hour
	default:
		dur = 1 * time.Hour
	}
	start := now.Add(-dur)

	step := 0
	switch stepStr {
	case "5s":
		step = 5
	case "15s":
		step = 15
	case "30s":
		step = 30
	case "60s", "1m":
		step = 60
	case "300s", "5m":
		step = 300
	default:
		switch {
		case dur <= 15*time.Minute:
			step = 5
		case dur <= 1*time.Hour:
			step = 30
		case dur <= 6*time.Hour:
			step = 180
		default:
			step = 600
		}
	}
	// Guard against excessive points (>720) on long ranges like 6h/24h
	if minStep := int(dur.Seconds()) / 720; minStep > step {
		step = minStep
	}
	return start, now, step
}

func sanitizeLabelVal(s string) string {
	s = strings.ReplaceAll(s, `\`, ``)
	s = strings.ReplaceAll(s, `"`, ``)
	s = strings.ReplaceAll(s, "\n", "")
	return strings.TrimSpace(s)
}

func buildMatcher(job, methodFilter, statusFilter string) string {
	parts := []string{fmt.Sprintf(`job="%s"`, job)}
	if m := sanitizeLabelVal(methodFilter); m != "" && m != "all" {
		parts = append(parts, fmt.Sprintf(`path="%s"`, m))
	} else {
		parts = append(parts, `path=~"/api/v1/(products|auctions|bids|feed|orders|rule-templates|auth|uploads|users).*"`)
	}
	switch statusFilter {
	case "2xx":
		parts = append(parts, `status=~"2.."`)
	case "4xx":
		parts = append(parts, `status=~"4.."`)
	case "5xx":
		parts = append(parts, `status=~"5.."`)
	}
	return strings.Join(parts, ",")
}

func compareOffset(compare string) string {
	switch compare {
	case "1h":
		return " offset 1h"
	case "1d":
		return " offset 1d"
	default:
		return ""
	}
}

func compareLabel(compare string) string {
	switch compare {
	case "1h":
		return "环比 1h 前"
	case "1d":
		return "同比昨日"
	default:
		return ""
	}
}

// ---------- Upstream Clients ----------

type promRangeResp struct {
	Status string `json:"status"`
	Data   struct {
		Result []struct {
			Metric map[string]string `json:"metric"`
			Values [][]any           `json:"values"`
		} `json:"result"`
	} `json:"data"`
}

type promInstantResp struct {
	Status string `json:"status"`
	Data   struct {
		Result []struct {
			Metric map[string]string `json:"metric"`
			Value  []any             `json:"value"`
		} `json:"result"`
	} `json:"data"`
}

func (h *Handler) queryPromRange(ctx context.Context, expr string, start, end time.Time, step int) ([]Series, error) {
	u, _ := url.Parse(h.opts.PromURL + "/api/v1/query_range")
	q := u.Query()
	q.Set("query", expr)
	q.Set("start", strconv.FormatInt(start.Unix(), 10))
	q.Set("end", strconv.FormatInt(end.Unix(), 10))
	q.Set("step", strconv.Itoa(step))
	u.RawQuery = q.Encode()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, err
	}
	resp, err := h.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	var pr promRangeResp
	if err := json.NewDecoder(resp.Body).Decode(&pr); err != nil {
		return nil, err
	}
	out := make([]Series, 0, len(pr.Data.Result))
	for _, r := range pr.Data.Result {
		out = append(out, buildSeries(formatMetricLabel(r.Metric), r.Values))
	}
	return out, nil
}

func (h *Handler) queryPromInstant(ctx context.Context, expr string) ([]struct {
	Metric map[string]string
	Val    float64
}, error) {
	u, _ := url.Parse(h.opts.PromURL + "/api/v1/query")
	q := u.Query()
	q.Set("query", expr)
	u.RawQuery = q.Encode()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, err
	}
	resp, err := h.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	var pr promInstantResp
	if err := json.NewDecoder(resp.Body).Decode(&pr); err != nil {
		return nil, err
	}
	res := make([]struct {
		Metric map[string]string
		Val    float64
	}, 0, len(pr.Data.Result))
	for _, r := range pr.Data.Result {
		if len(r.Value) < 2 {
			continue
		}
		vStr, ok := r.Value[1].(string)
		if !ok {
			continue
		}
		v, err := strconv.ParseFloat(vStr, 64)
		if err != nil || math.IsNaN(v) || math.IsInf(v, 0) {
			v = 0
		}
		res = append(res, struct {
			Metric map[string]string
			Val    float64
		}{Metric: r.Metric, Val: v})
	}
	return res, nil
}

func (h *Handler) queryPromScalar(ctx context.Context, expr string) float64 {
	items, err := h.queryPromInstant(ctx, expr)
	if err != nil || len(items) == 0 {
		return 0
	}
	return items[0].Val
}

func (h *Handler) fetchPromTargets(ctx context.Context) []TargetRow {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, h.opts.PromURL+"/api/v1/targets", nil)
	if err != nil {
		return nil
	}
	resp, err := h.httpClient.Do(req)
	if err != nil {
		return nil
	}
	defer resp.Body.Close()
	var parsed struct {
		Data struct {
			ActiveTargets []struct {
				Labels             map[string]string `json:"labels"`
				Health             string            `json:"health"`
				LastScrape         string            `json:"lastScrape"`
				LastScrapeDuration float64           `json:"lastScrapeDuration"`
			} `json:"activeTargets"`
		} `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
		return nil
	}
	rows := make([]TargetRow, 0, len(parsed.Data.ActiveTargets))
	for _, t := range parsed.Data.ActiveTargets {
		rows = append(rows, TargetRow{
			Job:              t.Labels["job"],
			Instance:         t.Labels["instance"],
			Env:              t.Labels["env"],
			Health:           t.Health,
			ScrapeDurationMs: round2(t.LastScrapeDuration * 1000),
			LastScrape:       t.LastScrape,
		})
	}
	sort.Slice(rows, func(i, j int) bool {
		if rows[i].Job != rows[j].Job {
			return rows[i].Job < rows[j].Job
		}
		return rows[i].Instance < rows[j].Instance
	})
	return rows
}

func buildSeries(name string, rawVals [][]any) Series {
	pts := make([]Point, 0, len(rawVals))
	var sum, maxV, minV, last float64
	validCount := 0
	minV = math.MaxFloat64

	for _, pair := range rawVals {
		if len(pair) < 2 {
			continue
		}
		tsF, ok1 := pair[0].(float64)
		valStr, ok2 := pair[1].(string)
		if !ok1 || !ok2 {
			continue
		}
		tsMs := int64(tsF * 1000)
		v, err := strconv.ParseFloat(valStr, 64)
		if err != nil || math.IsNaN(v) || math.IsInf(v, 0) {
			pts = append(pts, Point{Ts: tsMs, Val: nil})
			continue
		}
		rv := round3(v)
		pts = append(pts, Point{Ts: tsMs, Val: &rv})
		sum += rv
		if rv > maxV {
			maxV = rv
		}
		if rv < minV {
			minV = rv
		}
		last = rv
		validCount++
	}

	avg := 0.0
	if validCount > 0 {
		avg = round3(sum / float64(validCount))
	} else {
		minV = 0
	}
	return Series{Name: name, Current: round3(last), Avg: avg, Max: round3(maxV), Min: round3(minV), Points: pts}
}

func emptySeries(name string, start, end time.Time, step int, fill float64) Series {
	pts := make([]Point, 0)
	for t := start.Unix(); t <= end.Unix(); t += int64(step) {
		v := fill
		pts = append(pts, Point{Ts: t * 1000, Val: &v})
	}
	return Series{Name: name, Current: fill, Avg: fill, Max: fill, Min: fill, Points: pts}
}

func formatMetricLabel(m map[string]string) string {
	if len(m) == 0 {
		return "value"
	}
	if path, ok := m["path"]; ok {
		if status, ok2 := m["status"]; ok2 {
			return fmt.Sprintf("%s [%s]", path, status)
		}
		if method, ok2 := m["method"]; ok2 {
			return fmt.Sprintf("%s %s", method, path)
		}
		return path
	}
	if inst, ok := m["instance"]; ok {
		return inst
	}
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	parts := make([]string, 0, len(keys))
	for _, k := range keys {
		parts = append(parts, fmt.Sprintf("%s=%s", k, m[k]))
	}
	return strings.Join(parts, ", ")
}

func round2(v float64) float64 {
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return 0
	}
	return math.Round(v*100) / 100
}

func round3(v float64) float64 {
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return 0
	}
	return math.Round(v*1000) / 1000
}

func (h *Handler) fetchAlerts(ctx context.Context) []AlertItem {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, h.opts.AlertmanagerURL+"/api/v2/alerts", nil)
	if err != nil {
		return nil
	}
	resp, err := h.httpClient.Do(req)
	if err != nil {
		return nil
	}
	defer resp.Body.Close()

	var raw []struct {
		Labels      map[string]string `json:"labels"`
		Annotations map[string]string `json:"annotations"`
		StartsAt    string            `json:"startsAt"`
		Status      struct {
			State string `json:"state"`
		} `json:"status"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&raw); err != nil {
		return nil
	}
	out := make([]AlertItem, 0, len(raw))
	for _, a := range raw {
		summary := a.Annotations["summary"]
		if summary == "" {
			summary = a.Annotations["description"]
		}
		sev := a.Labels["severity"]
		if sev == "" {
			sev = "warning"
		}
		out = append(out, AlertItem{
			Name:     a.Labels["alertname"],
			Severity: sev,
			State:    a.Status.State,
			Summary:  summary,
			StartsAt: a.StartsAt,
			Labels:   a.Labels,
		})
	}
	return out
}

func (h *Handler) queryLokiMetricRange(ctx context.Context, logql string, start, end time.Time, step int) Series {
	u, _ := url.Parse(h.opts.LokiURL + "/loki/api/v1/query_range")
	q := u.Query()
	q.Set("query", logql)
	q.Set("start", strconv.FormatInt(start.UnixNano(), 10))
	q.Set("end", strconv.FormatInt(end.UnixNano(), 10))
	q.Set("step", strconv.Itoa(step))
	u.RawQuery = q.Encode()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return emptySeries("loki-error-logs", start, end, step, 0)
	}
	resp, err := h.httpClient.Do(req)
	if err != nil {
		return emptySeries("loki-error-logs", start, end, step, 0)
	}
	defer resp.Body.Close()

	var parsed struct {
		Data struct {
			Result []struct {
				Values [][]any `json:"values"`
			} `json:"result"`
		} `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil || len(parsed.Data.Result) == 0 {
		return emptySeries("loki-error-logs", start, end, step, 0)
	}
	return buildSeries("loki-error-logs", parsed.Data.Result[0].Values)
}

func (h *Handler) queryLokiLogs(ctx context.Context, logql string, start, end time.Time, limit int) []LogEntry {
	u, _ := url.Parse(h.opts.LokiURL + "/loki/api/v1/query_range")
	q := u.Query()
	q.Set("query", logql)
	q.Set("start", strconv.FormatInt(start.UnixNano(), 10))
	q.Set("end", strconv.FormatInt(end.UnixNano(), 10))
	q.Set("limit", strconv.Itoa(limit))
	q.Set("direction", "BACKWARD")
	u.RawQuery = q.Encode()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil
	}
	resp, err := h.httpClient.Do(req)
	if err != nil {
		return nil
	}
	defer resp.Body.Close()

	var parsed struct {
		Data struct {
			Result []struct {
				Stream map[string]string `json:"stream"`
				Values [][]string        `json:"values"`
			} `json:"result"`
		} `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
		return nil
	}

	entries := make([]LogEntry, 0, limit)
	for _, stream := range parsed.Data.Result {
		job := stream.Stream["job"]
		env := stream.Stream["env"]
		for _, v := range stream.Values {
			if len(v) < 2 {
				continue
			}
			ns, _ := strconv.ParseInt(v[0], 10, 64)
			entries = append(entries, LogEntry{
				Ts:    ns / 1_000_000,
				Job:   job,
				Level: detectLogLevel(v[1]),
				Line:  v[1],
				Env:   env,
			})
		}
	}
	sort.Slice(entries, func(i, j int) bool { return entries[i].Ts > entries[j].Ts })
	if len(entries) > limit {
		entries = entries[:limit]
	}
	return entries
}

func detectLogLevel(line string) string {
	lower := strings.ToLower(line)
	switch {
	case strings.Contains(lower, `"level":"error"`) || strings.Contains(lower, "panic") || strings.Contains(lower, " 500 ") || strings.Contains(lower, " 502 ") || strings.Contains(lower, " 503 "):
		return "error"
	case strings.Contains(lower, `"level":"warn"`) || strings.Contains(lower, " 400 ") || strings.Contains(lower, " 401 ") || strings.Contains(lower, " 403 ") || strings.Contains(lower, " 404 "):
		return "warn"
	default:
		return "info"
	}
}

type apolloReleaseDTO struct {
	ID                    int64  `json:"id"`
	ReleaseKey            string `json:"releaseKey"`
	Name                  string `json:"name"`
	ClusterName           string `json:"clusterName"`
	NamespaceName         string `json:"namespaceName"`
	Comment               string `json:"comment"`
	Configurations        string `json:"configurations"`
	DataChangeCreatedBy   string `json:"dataChangeCreatedBy"`
	DataChangeCreatedTime string `json:"dataChangeCreatedTime"`
}

func maskSecretValue(k, v string) string {
	lk := strings.ToLower(k)
	if v == "" {
		return ""
	}
	if strings.Contains(lk, "key") || strings.Contains(lk, "secret") || strings.Contains(lk, "token") || strings.Contains(lk, "password") {
		if len(v) <= 10 {
			return "******"
		}
		return v[:6] + "..." + v[len(v)-4:]
	}
	return v
}

func (h *Handler) fetchApolloReleases(ctx context.Context, cluster, ns string, size int) []apolloReleaseDTO {
	endpoint := fmt.Sprintf("%s/apps/bytebid/clusters/%s/namespaces/%s/releases/all?page=0&size=%d", h.opts.ApolloAdminURL, cluster, ns, size)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil
	}
	resp, err := h.httpClient.Do(req)
	if err != nil {
		return nil
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil
	}
	var list []apolloReleaseDTO
	if err := json.NewDecoder(resp.Body).Decode(&list); err != nil {
		return nil
	}
	return list
}

func (h *Handler) fetchApolloConfigRaw(ctx context.Context, cluster, ns string) (map[string]string, string, error) {
	endpoint := fmt.Sprintf("%s/configs/bytebid/%s/%s", h.opts.ApolloConfigURL, cluster, ns)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, "", err
	}
	resp, err := h.httpClient.Do(req)
	if err != nil {
		return nil, "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, "", fmt.Errorf("apollo http %d", resp.StatusCode)
	}
	var parsed struct {
		ReleaseKey     string            `json:"releaseKey"`
		Configurations map[string]string `json:"configurations"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
		return nil, "", err
	}
	return parsed.Configurations, parsed.ReleaseKey, nil
}

func parseApolloTimeMs(s string) int64 {
	layouts := []string{
		"2006-01-02T15:04:05.000-0700",
		"2006-01-02T15:04:05.000+0800",
		time.RFC3339Nano,
		time.RFC3339,
		"2006-01-02 15:04:05",
	}
	for _, l := range layouts {
		if t, err := time.Parse(l, s); err == nil {
			return t.UnixMilli()
		}
	}
	return time.Now().UnixMilli()
}

// ---------- Endpoint 1: GET /api/v1/ops/overview ----------

func (h *Handler) handleOverview(ctx context.Context, c *app.RequestContext) {
	env, job := h.resolveEnvAndJob(c)
	rangeStr := string(c.Query("range"))
	stepStr := string(c.Query("step"))
	methodFilter := string(c.Query("method"))
	statusFilter := string(c.Query("status"))
	latencyMode := strings.ToLower(string(c.Query("latency")))
	if latencyMode != "p50" && latencyMode != "p95" && latencyMode != "p99" {
		latencyMode = "p99"
	}
	cpuMode := strings.ToLower(string(c.Query("cpuMode")))
	if cpuMode != "avg" && cpuMode != "max" && cpuMode != "process" {
		cpuMode = "avg"
	}
	compare := strings.ToLower(string(c.Query("compare")))
	offset := compareOffset(compare)
	cmpName := compareLabel(compare)

	start, end, step := resolveWindow(rangeStr, stepStr)
	rateSec := step * 2
	if step <= 15 {
		rateSec = maxInt(step*3, 20)
	}
	rateWin := fmt.Sprintf("%ds", rateSec)
	matcher := buildMatcher(job, methodFilter, statusFilter)
	errMatcher := buildMatcher(job, methodFilter, "5xx")
	latMatcher := buildMatcher(job, methodFilter, "")

	quantile := "0.99"
	if latencyMode == "p50" {
		quantile = "0.50"
	} else if latencyMode == "p95" {
		quantile = "0.95"
	}

	availExpr := fmt.Sprintf(`100 * (1 - ((sum(rate(bytebid_http_requests_total{%s}[%s])) or vector(0)) / clamp_min(sum(rate(bytebid_http_requests_total{%s}[%s])), 0.0001)))`, errMatcher, rateWin, matcher, rateWin)
	qpsExpr := fmt.Sprintf(`sum(rate(bytebid_http_requests_total{%s}[%s])) or vector(0)`, matcher, rateWin)
	latExpr := fmt.Sprintf(`1000 * histogram_quantile(%s, sum(rate(bytebid_http_request_duration_seconds_bucket{%s}[%s])) by (le))`, quantile, latMatcher, rateWin)
	failByPathExpr := fmt.Sprintf(`topk(5, sum by (path, status) (rate(bytebid_http_requests_total{job="%s",path=~"/api/v1/(products|auctions|bids|feed|orders|rule-templates|auth|uploads|users).*",status=~"4..|5.."}[%s])))`, job, rateWin)
	topRoutesExpr := fmt.Sprintf(`topk(5, sum by (path) (rate(bytebid_http_requests_total{job="%s",path=~"/api/v1/(products|auctions|bids|feed|orders|rule-templates|auth|uploads|users).*"}[%s])))`, job, rateWin)

	var appCpuExpr, obsCpuExpr string
	switch cpuMode {
	case "max":
		appCpuExpr = fmt.Sprintf(`100 * (1 - min(rate(node_cpu_seconds_total{instance="%s",mode="idle"}[%s])))`, appNodeInstance, rateWin)
		obsCpuExpr = fmt.Sprintf(`100 * (1 - min(rate(node_cpu_seconds_total{instance="%s",mode="idle"}[%s])))`, obsNodeInstance, rateWin)
	case "process":
		appCpuExpr = fmt.Sprintf(`100 * rate(process_cpu_seconds_total{job="%s"}[%s])`, job, rateWin)
	default:
		appCpuExpr = fmt.Sprintf(`100 * (1 - avg(rate(node_cpu_seconds_total{instance="%s",mode="idle"}[%s])))`, appNodeInstance, rateWin)
		obsCpuExpr = fmt.Sprintf(`100 * (1 - avg(rate(node_cpu_seconds_total{instance="%s",mode="idle"}[%s])))`, obsNodeInstance, rateWin)
	}
	appMemExpr := fmt.Sprintf(`100 * (1 - (node_memory_MemAvailable_bytes{instance="%s"} / node_memory_MemTotal_bytes{instance="%s"}))`, appNodeInstance, appNodeInstance)
	obsMemExpr := fmt.Sprintf(`100 * (1 - (node_memory_MemAvailable_bytes{instance="%s"} / node_memory_MemTotal_bytes{instance="%s"}))`, obsNodeInstance, obsNodeInstance)
	restartExpr := fmt.Sprintf(`changes(process_start_time_seconds{job="%s"}[%s]) + (sum(rate(bytebid_http_requests_total{job="%s",status=~"5.."}[%s])) or vector(0))`, job, rateWin, job, rateWin)

	var (
		wg             sync.WaitGroup
		availSeries    []Series
		availCmp       []Series
		qpsSeries      []Series
		qpsCmp         []Series
		latSeries      []Series
		latCmp         []Series
		failSeries     []Series
		topRouteSeries []Series
		appCpuSeries   []Series
		obsCpuSeries   []Series
		appMemSeries   []Series
		obsMemSeries   []Series
		restartSeries  []Series
		errLogSeries   Series
		alerts         []AlertItem
		apolloReleases []apolloReleaseDTO
		methods        []string
		targetsUp      float64
		targetsTotal   float64
		bidAcceptRate  float64
		streamPending  float64
		procStartSec   float64
	)

	run := func(fn func()) { wg.Add(1); go func() { defer wg.Done(); fn() }() }
	run(func() { availSeries, _ = h.queryPromRange(ctx, availExpr, start, end, step) })
	run(func() { qpsSeries, _ = h.queryPromRange(ctx, qpsExpr, start, end, step) })
	run(func() { latSeries, _ = h.queryPromRange(ctx, latExpr, start, end, step) })
	run(func() { failSeries, _ = h.queryPromRange(ctx, failByPathExpr, start, end, step) })
	run(func() { topRouteSeries, _ = h.queryPromRange(ctx, topRoutesExpr, start, end, step) })
	run(func() { appCpuSeries, _ = h.queryPromRange(ctx, appCpuExpr, start, end, step) })
	if obsCpuExpr != "" {
		run(func() { obsCpuSeries, _ = h.queryPromRange(ctx, obsCpuExpr, start, end, step) })
	}
	run(func() { appMemSeries, _ = h.queryPromRange(ctx, appMemExpr, start, end, step) })
	run(func() { obsMemSeries, _ = h.queryPromRange(ctx, obsMemExpr, start, end, step) })
	run(func() { restartSeries, _ = h.queryPromRange(ctx, restartExpr, start, end, step) })

	if offset != "" {
		availCmpExpr := fmt.Sprintf(`100 * (1 - ((sum(rate(bytebid_http_requests_total{%s}[%s]%s)) or vector(0)) / clamp_min(sum(rate(bytebid_http_requests_total{%s}[%s]%s)), 0.0001)))`, errMatcher, rateWin, offset, matcher, rateWin, offset)
		qpsCmpExpr := fmt.Sprintf(`sum(rate(bytebid_http_requests_total{%s}[%s]%s)) or vector(0)`, matcher, rateWin, offset)
		latCmpExpr := fmt.Sprintf(`1000 * histogram_quantile(%s, sum(rate(bytebid_http_request_duration_seconds_bucket{%s}[%s]%s)) by (le))`, quantile, latMatcher, rateWin, offset)
		run(func() { availCmp, _ = h.queryPromRange(ctx, availCmpExpr, start, end, step) })
		run(func() { qpsCmp, _ = h.queryPromRange(ctx, qpsCmpExpr, start, end, step) })
		run(func() { latCmp, _ = h.queryPromRange(ctx, latCmpExpr, start, end, step) })
	}

	run(func() {
		logql := fmt.Sprintf(`sum(count_over_time({job=~"auction-backend|nginx"} |~ "(?i)(error|panic|level\":\"ERROR|status\":5| 50[0234] )" [%s]))`, rateWin)
		errLogSeries = h.queryLokiMetricRange(ctx, logql, start, end, step)
	})
	run(func() { alerts = h.fetchAlerts(ctx) })
	run(func() {
		r1 := h.fetchApolloReleases(ctx, env, "ai.llm", 10)
		r2 := h.fetchApolloReleases(ctx, env, "application", 10)
		apolloReleases = append(r1, r2...)
		sort.Slice(apolloReleases, func(i, j int) bool { return apolloReleases[i].ID > apolloReleases[j].ID })
	})
	methods = officialPaths
	run(func() { targetsUp = h.queryPromScalar(ctx, `sum(up)`) })
	run(func() { targetsTotal = h.queryPromScalar(ctx, `count(up)`) })
	run(func() {
		q := fmt.Sprintf(`100 * (sum(increase(bytebid_bid_total{job="%s",result=~"accepted|buyout"}[1h])) / clamp_min(sum(increase(bytebid_bid_total{job="%s"}[1h])), 0.0001))`, job, job)
		bidAcceptRate = h.queryPromScalar(ctx, q)
	})
	run(func() { streamPending = h.queryPromScalar(ctx, fmt.Sprintf(`bytebid_bid_stream_pending{job="%s"}`, job)) })
	run(func() { procStartSec = h.queryPromScalar(ctx, fmt.Sprintf(`process_start_time_seconds{job="%s"}`, job)) })
	wg.Wait()

	availPrimary := firstOrDefault(availSeries, "sli-availability-success_rate", start, end, step, 100)
	availPrimary.Name, availPrimary.Color = "sli-availability-success_rate", "#1664FF"
	availList := []Series{availPrimary}
	if len(availCmp) > 0 {
		s := availCmp[0]
		s.Name, s.Color, s.Dashed = cmpName, "#94A3B8", true
		availList = append(availList, s)
	}

	qpsPrimary := firstOrDefault(qpsSeries, "sli-traffic-throughput", start, end, step, 0)
	qpsPrimary.Name, qpsPrimary.Color = "sli-traffic-throughput", "#1664FF"
	qpsList := []Series{qpsPrimary}
	if len(qpsCmp) > 0 {
		s := qpsCmp[0]
		s.Name, s.Color, s.Dashed = cmpName, "#94A3B8", true
		qpsList = append(qpsList, s)
	}

	latPrimary := firstOrDefault(latSeries, "sli-latency-"+latencyMode, start, end, step, 0)
	latPrimary.Name, latPrimary.Color = "sli-latency-"+latencyMode, "#1664FF"
	latList := []Series{latPrimary}
	if len(latCmp) > 0 {
		s := latCmp[0]
		s.Name, s.Color, s.Dashed = cmpName, "#94A3B8", true
		latList = append(latList, s)
	}

	palette := []string{"#1664FF", "#F97316", "#10B981", "#8B5CF6", "#EF4444"}
	errBreakdownMode := "errors"
	var breakdownSeries []Series
	hasNonZeroFail := false
	for _, s := range failSeries {
		if s.Max > 0 {
			hasNonZeroFail = true
			break
		}
	}
	if hasNonZeroFail {
		breakdownSeries = failSeries
	} else if len(topRouteSeries) > 0 {
		errBreakdownMode = "top_routes"
		breakdownSeries = topRouteSeries
	} else {
		breakdownSeries = []Series{emptySeries("无异常请求", start, end, step, 0)}
	}
	for i := range breakdownSeries {
		breakdownSeries[i].Color = palette[i%len(palette)]
	}

	// Dual-node CPU & Memory series in bottom compact charts
	appCpu := firstOrDefault(appCpuSeries, "1号·业务机", start, end, step, 0)
	appCpu.Name, appCpu.Color = ifElse(cpuMode == "process", "go-process-cpu", "1号·业务机"), "#1664FF"
	cpuList := []Series{appCpu}
	if obsCpuExpr != "" {
		obsCpu := firstOrDefault(obsCpuSeries, "2号·观测机", start, end, step, 0)
		obsCpu.Name, obsCpu.Color = "2号·观测机", "#10B981"
		cpuList = append(cpuList, obsCpu)
	}

	appMem := firstOrDefault(appMemSeries, "1号·业务机", start, end, step, 0)
	appMem.Name, appMem.Color = "1号·业务机", "#1664FF"
	obsMem := firstOrDefault(obsMemSeries, "2号·观测机", start, end, step, 0)
	obsMem.Name, obsMem.Color = "2号·观测机", "#10B981"
	memList := []Series{appMem, obsMem}

	restartPrimary := firstOrDefault(restartSeries, "panic-or-restart", start, end, step, 0)
	restartPrimary.Name, restartPrimary.Color = "panic-or-restart", "#1664FF"
	errLogSeries.Name, errLogSeries.Color = "loki-error-logs", "#1664FF"

	events := make([]OpsEvent, 0, len(apolloReleases)+len(alerts)+2)
	for _, rel := range apolloReleases {
		desc := rel.Comment
		if desc == "" {
			desc = fmt.Sprintf("命名空间 %s 发布新版本", rel.NamespaceName)
		}
		events = append(events, OpsEvent{
			ID:       fmt.Sprintf("apollo-%d", rel.ID),
			Type:     "apollo",
			Tag:      "Apollo配置",
			Title:    fmt.Sprintf("%s · %s", rel.NamespaceName, rel.Name),
			Desc:     desc,
			Cluster:  rel.ClusterName,
			Operator: rel.DataChangeCreatedBy,
			Ts:       parseApolloTimeMs(rel.DataChangeCreatedTime),
		})
	}
	restartCount := 0
	if procStartSec > 0 {
		startMs := int64(procStartSec * 1000)
		if startMs >= start.UnixMilli() && startMs <= end.UnixMilli() {
			restartCount = 1
			events = append(events, OpsEvent{
				ID:       fmt.Sprintf("proc-%d", startMs),
				Type:     "restart",
				Tag:      "服务重启",
				Title:    fmt.Sprintf("%s 进程启动", job),
				Desc:     "检测到业务进程在观测窗口内重启",
				Cluster:  env,
				Operator: "systemd",
				Ts:       startMs,
			})
		}
	}
	for i, al := range alerts {
		events = append(events, OpsEvent{
			ID:       fmt.Sprintf("alert-%d", i),
			Type:     "alert",
			Tag:      "触发告警",
			Title:    al.Name,
			Desc:     al.Summary,
			Cluster:  env,
			Operator: "alertmanager",
			Ts:       parseApolloTimeMs(al.StartsAt),
		})
	}
	sort.Slice(events, func(i, j int) bool { return events[i].Ts > events[j].Ts })

	anomalies, qpsHighlights := detectAnomalies(availPrimary, qpsPrimary, latPrimary, appCpu, appMem, errLogSeries, streamPending, targetsUp, targetsTotal)

	sloAvail := 99.9
	sliItems := []SLIItem{
		{
			Name:    "服务可用性 (Availability)",
			Target:  "≥ 99.90%",
			Current: fmt.Sprintf("%.2f%%", availPrimary.Avg),
			Status:  ifElse(availPrimary.Min < 99.9, "breach", "ok"),
			Detail:  fmt.Sprintf("窗口最低 %.2f%% · 均值 %.2f%%", availPrimary.Min, availPrimary.Avg),
		},
		{
			Name:    fmt.Sprintf("接口延迟 (%s)", strings.ToUpper(latencyMode)),
			Target:  "≤ 200 ms",
			Current: fmt.Sprintf("%.1f ms", latPrimary.Current),
			Status:  ifElse(latPrimary.Max > 200, "breach", "ok"),
			Detail:  fmt.Sprintf("峰值 %.1f ms · 均值 %.1f ms", latPrimary.Max, latPrimary.Avg),
		},
		{
			Name:    "双机采集目标健康度",
			Target:  "100% UP",
			Current: fmt.Sprintf("%.0f / %.0f UP", targetsUp, targetsTotal),
			Status:  ifElse(targetsTotal > 0 && targetsUp < targetsTotal, "alerting", "ok"),
			Detail:  "覆盖 1 号业务机 + 2 号观测机全量组件",
		},
		{
			Name:    "竞价写链路 (Redis Stream)",
			Target:  "积压 < 50",
			Current: fmt.Sprintf("%.0f 条", streamPending),
			Status:  ifElse(streamPending >= 50, "alerting", "ok"),
			Detail:  fmt.Sprintf("近 1h 出价接受率 %.1f%%", bidAcceptRate),
		},
	}

	budgetBreached := 0
	alertingCount := len(alerts)
	for _, it := range sliItems {
		if it.Status == "breach" {
			budgetBreached++
		} else if it.Status == "alerting" {
			alertingCount++
		}
	}

	c.JSON(consts.StatusOK, map[string]any{
		"meta": map[string]any{
			"env":           env,
			"job":           job,
			"fromMs":        start.UnixMilli(),
			"toMs":          end.UnixMilli(),
			"stepSec":       step,
			"methods":       methods,
			"targetsUp":     int(targetsUp),
			"targetsTotal":  int(targetsTotal),
			"breakdownMode": errBreakdownMode,
		},
		"alerts": map[string]any{
			"firingCount": len(alerts),
			"items":       alerts,
		},
		"slis": map[string]any{
			"budgetBreached": budgetBreached,
			"alerting":       alertingCount,
			"healthy":        len(sliItems) - budgetBreached,
			"items":          sliItems,
		},
		"events": map[string]any{
			"apolloCount":  len(apolloReleases),
			"restartCount": restartCount,
			"alertCount":   len(alerts),
			"total":        len(events),
			"items":        events,
		},
		"anomalies": anomalies,
		"golden": map[string]any{
			"availability":     ChartData{Unit: "%", SloLine: &sloAvail, Series: availList},
			"qps":              ChartData{Unit: "req/s", Highlights: qpsHighlights, Series: qpsList},
			"latency":          ChartData{Unit: "ms", Series: latList},
			"downstreamErrors": ChartData{Unit: "req/s", Series: breakdownSeries},
		},
		"system": map[string]any{
			"errorLogs":    ChartData{Unit: "c/m", Series: []Series{errLogSeries}},
			"cpu":          ChartData{Unit: "%", Series: cpuList},
			"memory":       ChartData{Unit: "%", Series: memList},
			"panicRestart": ChartData{Unit: "次", Series: []Series{restartPrimary}},
		},
	})
}

func detectAnomalies(avail, qps, lat, cpu, mem, errLogs Series, streamPending, targetsUp, targetsTotal float64) ([]AnomalyItem, []HighlightArea) {
	anomalies := make([]AnomalyItem, 0)
	highlights := make([]HighlightArea, 0)
	nowMs := time.Now().UnixMilli()

	if targetsTotal > 0 && targetsUp < targetsTotal {
		anomalies = append(anomalies, AnomalyItem{
			ID: "target-down", Severity: "critical", Category: "可用性异常",
			Title: "监控采集目标离线", Summary: fmt.Sprintf("当前仅 %.0f / %.0f 个监控目标在线", targetsUp, targetsTotal),
			Metric: "up", Value: targetsUp, Threshold: targetsTotal, StartMs: nowMs - 300_000, EndMs: nowMs,
		})
	}
	if avail.Min < 99.9 && avail.Min > 0 {
		anomalies = append(anomalies, AnomalyItem{
			ID: "avail-drop", Severity: "critical", Category: "可用性异常",
			Title: "服务可用性跌破 99.9% SLO", Summary: fmt.Sprintf("窗口最低 %.2f%%（目标 ≥ 99.90%%）", avail.Min),
			Metric: "availability", Value: avail.Min, Threshold: 99.9, StartMs: nowMs - 600_000, EndMs: nowMs,
		})
	}
	if lat.Max > 200 {
		anomalies = append(anomalies, AnomalyItem{
			ID: "latency-spike", Severity: "warning", Category: "延迟异常",
			Title: "接口尾延迟显著升高", Summary: fmt.Sprintf("峰值 %.1f ms（均值 %.1f ms，阈值 200 ms）", lat.Max, lat.Avg),
			Metric: "latency_ms", Value: lat.Max, Threshold: 200, StartMs: nowMs - 600_000, EndMs: nowMs,
		})
	}
	if qps.Max > 2 && qps.Avg > 0 && qps.Max > qps.Avg*2.2 {
		var spikeStart, spikeEnd int64
		for _, pt := range qps.Points {
			if pt.Val != nil && *pt.Val >= qps.Avg*1.8 {
				if spikeStart == 0 {
					spikeStart = pt.Ts
				}
				spikeEnd = pt.Ts
			}
		}
		if spikeStart > 0 && spikeEnd >= spikeStart {
			if spikeEnd == spikeStart {
				spikeEnd += 60_000
			}
			highlights = append(highlights, HighlightArea{StartMs: spikeStart, EndMs: spikeEnd, Label: "流量波动区间"})
			anomalies = append(anomalies, AnomalyItem{
				ID: "qps-fluctuation", Severity: "warning", Category: "流量异常",
				Title: "检测到服务 QPS 剧烈波动", Summary: fmt.Sprintf("峰值 %.2f req/s（均值 %.2f req/s）", qps.Max, qps.Avg),
				Metric: "qps", Value: qps.Max, Threshold: round2(qps.Avg * 2.2), StartMs: spikeStart, EndMs: spikeEnd,
			})
		}
	}
	if cpu.Current > 75 || cpu.Max > 85 {
		anomalies = append(anomalies, AnomalyItem{
			ID: "cpu-high", Severity: "warning", Category: "资源异常",
			Title: "业务节点 CPU 使用率偏高", Summary: fmt.Sprintf("当前 %.1f%%，峰值 %.1f%%", cpu.Current, cpu.Max),
			Metric: "cpu_pct", Value: cpu.Max, Threshold: 75, StartMs: nowMs - 600_000, EndMs: nowMs,
		})
	}
	if mem.Current > 82 {
		anomalies = append(anomalies, AnomalyItem{
			ID: "mem-high", Severity: "warning", Category: "资源异常",
			Title: "业务节点内存使用率偏高", Summary: fmt.Sprintf("当前 %.1f%%（警戒线 82%%）", mem.Current),
			Metric: "mem_pct", Value: mem.Current, Threshold: 82, StartMs: nowMs - 600_000, EndMs: nowMs,
		})
	}
	if errLogs.Max >= 10 {
		anomalies = append(anomalies, AnomalyItem{
			ID: "err-log-spike", Severity: "warning", Category: "日志异常",
			Title: "错误日志量上升", Summary: fmt.Sprintf("窗口内单周期峰值 %.0f 条", errLogs.Max),
			Metric: "error_logs", Value: errLogs.Max, Threshold: 10, StartMs: nowMs - 600_000, EndMs: nowMs,
		})
	}
	if streamPending >= 50 {
		anomalies = append(anomalies, AnomalyItem{
			ID: "stream-lag", Severity: "warning", Category: "中间件异常",
			Title: "Redis 竞价落库队列存在积压", Summary: fmt.Sprintf("当前待消费 %.0f 条", streamPending),
			Metric: "stream_pending", Value: streamPending, Threshold: 50, StartMs: nowMs - 300_000, EndMs: nowMs,
		})
	}
	return anomalies, highlights
}

// ---------- Endpoint 2: GET /api/v1/ops/endpoints ----------

func (h *Handler) handleEndpoints(ctx context.Context, c *app.RequestContext) {
	env, job := h.resolveEnvAndJob(c)
	win := "1h"
	switch string(c.Query("range")) {
	case "15m":
		win = "15m"
	case "6h":
		win = "6h"
	case "24h":
		win = "24h"
	}

	var (
		wg      sync.WaitGroup
		qpsRes  []struct{ Metric map[string]string; Val float64 }
		err4Res []struct{ Metric map[string]string; Val float64 }
		err5Res []struct{ Metric map[string]string; Val float64 }
		p50Res  []struct{ Metric map[string]string; Val float64 }
		p95Res  []struct{ Metric map[string]string; Val float64 }
		p99Res  []struct{ Metric map[string]string; Val float64 }
	)
	run := func(fn func()) { wg.Add(1); go func() { defer wg.Done(); fn() }() }
	run(func() { qpsRes, _ = h.queryPromInstant(ctx, fmt.Sprintf(`sum by (method, path) (rate(bytebid_http_requests_total{job="%s"}[%s]))`, job, win)) })
	run(func() { err4Res, _ = h.queryPromInstant(ctx, fmt.Sprintf(`sum by (method, path) (rate(bytebid_http_requests_total{job="%s",status=~"4.."}[%s]))`, job, win)) })
	run(func() { err5Res, _ = h.queryPromInstant(ctx, fmt.Sprintf(`sum by (method, path) (rate(bytebid_http_requests_total{job="%s",status=~"5.."}[%s]))`, job, win)) })
	run(func() { p50Res, _ = h.queryPromInstant(ctx, fmt.Sprintf(`1000 * histogram_quantile(0.50, sum by (method, path, le) (rate(bytebid_http_request_duration_seconds_bucket{job="%s"}[%s])))`, job, win)) })
	run(func() { p95Res, _ = h.queryPromInstant(ctx, fmt.Sprintf(`1000 * histogram_quantile(0.95, sum by (method, path, le) (rate(bytebid_http_request_duration_seconds_bucket{job="%s"}[%s])))`, job, win)) })
	run(func() { p99Res, _ = h.queryPromInstant(ctx, fmt.Sprintf(`1000 * histogram_quantile(0.99, sum by (method, path, le) (rate(bytebid_http_request_duration_seconds_bucket{job="%s"}[%s])))`, job, win)) })
	wg.Wait()

	rows := make(map[string]*EndpointRow, len(officialEndpoints))
	for _, ep := range officialEndpoints {
		k := ep.Method + " " + ep.Path
		rows[k] = &EndpointRow{Method: ep.Method, Path: ep.Path, Availability: 100}
	}
	findRow := func(m map[string]string) *EndpointRow {
		return rows[m["method"]+" "+m["path"]]
	}
	for _, it := range qpsRes { if r := findRow(it.Metric); r != nil { r.QPS = round3(it.Val) } }
	for _, it := range err4Res { if r := findRow(it.Metric); r != nil { r.Err4xxQPS = round3(it.Val) } }
	for _, it := range err5Res { if r := findRow(it.Metric); r != nil { r.Err5xxQPS = round3(it.Val) } }
	for _, it := range p50Res { if r := findRow(it.Metric); r != nil { r.P50Ms = round2(it.Val) } }
	for _, it := range p95Res { if r := findRow(it.Metric); r != nil { r.P95Ms = round2(it.Val) } }
	for _, it := range p99Res { if r := findRow(it.Metric); r != nil { r.P99Ms = round2(it.Val) } }

	list := make([]EndpointRow, 0, len(rows))
	for _, r := range rows {
		if r.QPS > 0 {
			r.Availability = math.Max(0, round2(100*(1-r.Err5xxQPS/r.QPS)))
		}
		list = append(list, *r)
	}
	sort.Slice(list, func(i, j int) bool {
		if list[i].QPS != list[j].QPS {
			return list[i].QPS > list[j].QPS
		}
		if list[i].Path != list[j].Path {
			return list[i].Path < list[j].Path
		}
		return list[i].Method < list[j].Method
	})
	c.JSON(consts.StatusOK, map[string]any{"env": env, "job": job, "items": list})
}

// ---------- Endpoint 3: GET /api/v1/ops/storage ----------

func (h *Handler) handleStorage(ctx context.Context, c *app.RequestContext) {
	env, job := h.resolveEnvAndJob(c)
	start, end, step := resolveWindow(string(c.Query("range")), string(c.Query("step")))
	rateWin := fmt.Sprintf("%ds", maxInt(step*2, 60))

	var (
		wg           sync.WaitGroup
		mysqlQps     []Series
		mysqlConns   []Series
		redisOps     []Series
		redisMem     []Series
		luaP99       []Series
		streamLag    []Series
		slowQueries  float64
		redisClients float64
	)
	run := func(fn func()) { wg.Add(1); go func() { defer wg.Done(); fn() }() }
	run(func() { mysqlQps, _ = h.queryPromRange(ctx, fmt.Sprintf(`rate(mysql_global_status_queries[%s])`, rateWin), start, end, step) })
	run(func() { mysqlConns, _ = h.queryPromRange(ctx, `mysql_global_status_threads_connected`, start, end, step) })
	run(func() { redisOps, _ = h.queryPromRange(ctx, fmt.Sprintf(`rate(redis_commands_processed_total[%s])`, rateWin), start, end, step) })
	run(func() { redisMem, _ = h.queryPromRange(ctx, `redis_memory_used_bytes / 1048576`, start, end, step) })
	run(func() { luaP99, _ = h.queryPromRange(ctx, fmt.Sprintf(`1000 * histogram_quantile(0.99, sum(rate(bytebid_bid_lua_duration_seconds_bucket{job="%s"}[%s])) by (le))`, job, rateWin), start, end, step) })
	run(func() { streamLag, _ = h.queryPromRange(ctx, fmt.Sprintf(`bytebid_bid_stream_pending{job="%s"}`, job), start, end, step) })
	run(func() { slowQueries = h.queryPromScalar(ctx, `mysql_global_status_slow_queries`) })
	run(func() { redisClients = h.queryPromScalar(ctx, `redis_connected_clients`) })
	wg.Wait()

	mq := firstOrDefault(mysqlQps, "mysql-qps", start, end, step, 0); mq.Name, mq.Color = "mysql-qps", "#1664FF"
	mc := firstOrDefault(mysqlConns, "mysql-threads", start, end, step, 0); mc.Name, mc.Color = "mysql-threads", "#10B981"
	ro := firstOrDefault(redisOps, "redis-ops", start, end, step, 0); ro.Name, ro.Color = "redis-ops", "#1664FF"
	rm := firstOrDefault(redisMem, "redis-memory-mb", start, end, step, 0); rm.Name, rm.Color = "redis-memory-mb", "#F97316"
	lp := firstOrDefault(luaP99, "bid-lua-p99-ms", start, end, step, 0); lp.Name, lp.Color = "bid-lua-p99-ms", "#8B5CF6"
	sl := firstOrDefault(streamLag, "bid-stream-pending", start, end, step, 0); sl.Name, sl.Color = "bid-stream-pending", "#EF4444"

	c.JSON(consts.StatusOK, map[string]any{
		"env": env,
		"summary": map[string]any{
			"mysqlQps": mq.Current, "mysqlConns": mc.Current, "slowQueries": slowQueries,
			"redisOps": ro.Current, "redisMemMb": rm.Current, "redisClients": redisClients,
			"luaP99Ms": lp.Current, "streamPending": sl.Current,
		},
		"charts": map[string]any{
			"mysqlQps":   ChartData{Unit: "qps", Series: []Series{mq}},
			"mysqlConns": ChartData{Unit: "个", Series: []Series{mc}},
			"redisOps":   ChartData{Unit: "ops/s", Series: []Series{ro}},
			"redisMem":   ChartData{Unit: "MB", Series: []Series{rm}},
			"luaP99":     ChartData{Unit: "ms", Series: []Series{lp}},
			"streamLag":  ChartData{Unit: "条", Series: []Series{sl}},
		},
	})
}

// ---------- Endpoint 4: GET /api/v1/ops/runtime ----------

func (h *Handler) handleRuntime(ctx context.Context, c *app.RequestContext) {
	env, job := h.resolveEnvAndJob(c)
	start, end, step := resolveWindow(string(c.Query("range")), string(c.Query("step")))

	var (
		wg         sync.WaitGroup
		goroutines []Series
		heapMb     []Series
		gcMs       []Series
		wsConns    []Series
		openFds    []Series
		procMemMb  []Series
		startSec   float64
	)
	run := func(fn func()) { wg.Add(1); go func() { defer wg.Done(); fn() }() }
	run(func() { goroutines, _ = h.queryPromRange(ctx, fmt.Sprintf(`go_goroutines{job="%s"}`, job), start, end, step) })
	run(func() { heapMb, _ = h.queryPromRange(ctx, fmt.Sprintf(`go_memstats_alloc_bytes{job="%s"} / 1048576`, job), start, end, step) })
	run(func() { gcMs, _ = h.queryPromRange(ctx, fmt.Sprintf(`1000 * go_gc_duration_seconds{job="%s",quantile="0.75"}`, job), start, end, step) })
	run(func() { wsConns, _ = h.queryPromRange(ctx, fmt.Sprintf(`bytebid_ws_active_connections{job="%s"}`, job), start, end, step) })
	run(func() { openFds, _ = h.queryPromRange(ctx, fmt.Sprintf(`process_open_fds{job="%s"}`, job), start, end, step) })
	run(func() { procMemMb, _ = h.queryPromRange(ctx, fmt.Sprintf(`process_resident_memory_bytes{job="%s"} / 1048576`, job), start, end, step) })
	run(func() { startSec = h.queryPromScalar(ctx, fmt.Sprintf(`process_start_time_seconds{job="%s"}`, job)) })
	wg.Wait()

	g := firstOrDefault(goroutines, "go-goroutines", start, end, step, 0); g.Name, g.Color = "go-goroutines", "#1664FF"
	hp := firstOrDefault(heapMb, "go-heap-alloc-mb", start, end, step, 0); hp.Name, hp.Color = "go-heap-alloc-mb", "#8B5CF6"
	gc := firstOrDefault(gcMs, "go-gc-p75-ms", start, end, step, 0); gc.Name, gc.Color = "go-gc-p75-ms", "#F97316"
	ws := firstOrDefault(wsConns, "ws-active-conns", start, end, step, 0); ws.Name, ws.Color = "ws-active-conns", "#10B981"
	fd := firstOrDefault(openFds, "open-fds", start, end, step, 0); fd.Name, fd.Color = "open-fds", "#0EA5E9"
	pm := firstOrDefault(procMemMb, "process-rss-mb", start, end, step, 0); pm.Name, pm.Color = "process-rss-mb", "#1664FF"

	uptimeSec := int64(0)
	if startSec > 0 {
		uptimeSec = time.Now().Unix() - int64(startSec)
	}
	c.JSON(consts.StatusOK, map[string]any{
		"env": env, "job": job,
		"summary": map[string]any{
			"goroutines": g.Current, "heapMb": hp.Current, "rssMb": pm.Current,
			"gcMs": gc.Current, "wsConns": ws.Current, "openFds": fd.Current, "uptimeSec": uptimeSec,
		},
		"charts": map[string]any{
			"goroutines": ChartData{Unit: "个", Series: []Series{g}},
			"heapMb":     ChartData{Unit: "MB", Series: []Series{hp}},
			"gcMs":       ChartData{Unit: "ms", Series: []Series{gc}},
			"wsConns":    ChartData{Unit: "连接", Series: []Series{ws}},
			"rssMb":      ChartData{Unit: "MB", Series: []Series{pm}},
			"openFds":    ChartData{Unit: "FD", Series: []Series{fd}},
		},
	})
}

// ---------- Endpoint 5: GET /api/v1/ops/nodes (Dual-Server Host Telemetry) ----------

func (h *Handler) handleNodes(ctx context.Context, c *app.RequestContext) {
	start, end, step := resolveWindow(string(c.Query("range")), string(c.Query("step")))
	rateWin := fmt.Sprintf("%ds", maxInt(step*2, 60))

	fetchNodeCard := func(inst, name, role, ip, spec string, comps []string) NodeSummary {
		var wg sync.WaitGroup
		var up, cpu, memTotal, memAvail, diskPct, load1, bootSec float64
		run := func(fn func()) { wg.Add(1); go func() { defer wg.Done(); fn() }() }
		run(func() { up = h.queryPromScalar(ctx, fmt.Sprintf(`up{job="node",instance="%s"}`, inst)) })
		run(func() { cpu = h.queryPromScalar(ctx, fmt.Sprintf(`100 * (1 - avg(rate(node_cpu_seconds_total{instance="%s",mode="idle"}[2m])))`, inst)) })
		run(func() { memTotal = h.queryPromScalar(ctx, fmt.Sprintf(`node_memory_MemTotal_bytes{instance="%s"}`, inst)) })
		run(func() { memAvail = h.queryPromScalar(ctx, fmt.Sprintf(`node_memory_MemAvailable_bytes{instance="%s"}`, inst)) })
		run(func() { diskPct = h.queryPromScalar(ctx, fmt.Sprintf(`100 * (1 - node_filesystem_avail_bytes{instance="%s",mountpoint="/"} / node_filesystem_size_bytes{instance="%s",mountpoint="/"})`, inst, inst)) })
		run(func() { load1 = h.queryPromScalar(ctx, fmt.Sprintf(`node_load1{instance="%s"}`, inst)) })
		run(func() { bootSec = h.queryPromScalar(ctx, fmt.Sprintf(`node_boot_time_seconds{instance="%s"}`, inst)) })
		wg.Wait()

		totalGb := round2(memTotal / (1024 * 1024 * 1024))
		usedGb := round2((memTotal - memAvail) / (1024 * 1024 * 1024))
		memPct := 0.0
		if memTotal > 0 {
			memPct = round2(100 * (1 - memAvail/memTotal))
		}
		uptime := int64(0)
		if bootSec > 0 {
			uptime = time.Now().Unix() - int64(bootSec)
		}
		return NodeSummary{
			Instance: inst, Name: name, Role: role, IP: ip, Spec: spec,
			Up: up >= 1, CpuPct: round2(cpu), MemUsedGb: usedGb, MemTotalGb: totalGb,
			MemPct: memPct, DiskUsedPct: round2(diskPct), Load1: round2(load1),
			UptimeSec: uptime, Components: comps,
		}
	}

	var (
		wg         sync.WaitGroup
		appNode    NodeSummary
		obsNode    NodeSummary
		appCpu     []Series
		obsCpu     []Series
		appMem     []Series
		obsMem     []Series
		appLoad    []Series
		obsLoad    []Series
		appNetRx   []Series
		appNetTx   []Series
		obsNetRx   []Series
		obsNetTx   []Series
		targets    []TargetRow
	)
	run := func(fn func()) { wg.Add(1); go func() { defer wg.Done(); fn() }() }
	run(func() {
		appNode = fetchNodeCard(appNodeInstance, "1 号机 · 业务与 AI 节点", "App + Data + AI", "118.145.147.65", "4C / 8G · Ubuntu 24.04", []string{"Nginx (CN/BOE)", "Go Hertz API", "MySQL 8.4", "Redis 8", "Apollo 2.4", "Alloy"})
	})
	run(func() {
		obsNode = fetchNodeCard(obsNodeInstance, "2 号机 · 观测控制节点", "Observability Plane", "43.139.223.137", "4C / 4G · Ubuntu", []string{"Prometheus", "Alertmanager", "Loki", "Grafana", "bytebid-ops"})
	})
	run(func() { appCpu, _ = h.queryPromRange(ctx, fmt.Sprintf(`100 * (1 - avg(rate(node_cpu_seconds_total{instance="%s",mode="idle"}[%s])))`, appNodeInstance, rateWin), start, end, step) })
	run(func() { obsCpu, _ = h.queryPromRange(ctx, fmt.Sprintf(`100 * (1 - avg(rate(node_cpu_seconds_total{instance="%s",mode="idle"}[%s])))`, obsNodeInstance, rateWin), start, end, step) })
	run(func() { appMem, _ = h.queryPromRange(ctx, fmt.Sprintf(`100 * (1 - node_memory_MemAvailable_bytes{instance="%s"} / node_memory_MemTotal_bytes{instance="%s"})`, appNodeInstance, appNodeInstance), start, end, step) })
	run(func() { obsMem, _ = h.queryPromRange(ctx, fmt.Sprintf(`100 * (1 - node_memory_MemAvailable_bytes{instance="%s"} / node_memory_MemTotal_bytes{instance="%s"})`, obsNodeInstance, obsNodeInstance), start, end, step) })
	run(func() { appLoad, _ = h.queryPromRange(ctx, fmt.Sprintf(`node_load1{instance="%s"}`, appNodeInstance), start, end, step) })
	run(func() { obsLoad, _ = h.queryPromRange(ctx, fmt.Sprintf(`node_load1{instance="%s"}`, obsNodeInstance), start, end, step) })
	run(func() { appNetRx, _ = h.queryPromRange(ctx, fmt.Sprintf(`sum(rate(node_network_receive_bytes_total{instance="%s",device!~"lo|wg0"}[%s])) / 1024`, appNodeInstance, rateWin), start, end, step) })
	run(func() { appNetTx, _ = h.queryPromRange(ctx, fmt.Sprintf(`sum(rate(node_network_transmit_bytes_total{instance="%s",device!~"lo|wg0"}[%s])) / 1024`, appNodeInstance, rateWin), start, end, step) })
	run(func() { obsNetRx, _ = h.queryPromRange(ctx, fmt.Sprintf(`sum(rate(node_network_receive_bytes_total{instance="%s",device!~"lo|wg0"}[%s])) / 1024`, obsNodeInstance, rateWin), start, end, step) })
	run(func() { obsNetTx, _ = h.queryPromRange(ctx, fmt.Sprintf(`sum(rate(node_network_transmit_bytes_total{instance="%s",device!~"lo|wg0"}[%s])) / 1024`, obsNodeInstance, rateWin), start, end, step) })
	run(func() { targets = h.fetchPromTargets(ctx) })
	wg.Wait()

	sAppCpu := firstOrDefault(appCpu, "1号·业务机", start, end, step, 0); sAppCpu.Name, sAppCpu.Color = "1号·业务机 (118.145.147.65)", "#1664FF"
	sObsCpu := firstOrDefault(obsCpu, "2号·观测机", start, end, step, 0); sObsCpu.Name, sObsCpu.Color = "2号·观测机 (43.139.223.137)", "#10B981"
	sAppMem := firstOrDefault(appMem, "1号·业务机", start, end, step, 0); sAppMem.Name, sAppMem.Color = "1号·业务机 (118.145.147.65)", "#1664FF"
	sObsMem := firstOrDefault(obsMem, "2号·观测机", start, end, step, 0); sObsMem.Name, sObsMem.Color = "2号·观测机 (43.139.223.137)", "#10B981"
	sAppLoad := firstOrDefault(appLoad, "1号·业务机", start, end, step, 0); sAppLoad.Name, sAppLoad.Color = "1号·业务机 Load1", "#1664FF"
	sObsLoad := firstOrDefault(obsLoad, "2号·观测机", start, end, step, 0); sObsLoad.Name, sObsLoad.Color = "2号·观测机 Load1", "#10B981"
	sAppRx := firstOrDefault(appNetRx, "1号机·入", start, end, step, 0); sAppRx.Name, sAppRx.Color = "1号机·入", "#1664FF"
	sAppTx := firstOrDefault(appNetTx, "1号机·出", start, end, step, 0); sAppTx.Name, sAppTx.Color, sAppTx.Dashed = "1号机·出", "#60A5FA", true
	sObsRx := firstOrDefault(obsNetRx, "2号机·入", start, end, step, 0); sObsRx.Name, sObsRx.Color = "2号机·入", "#10B981"
	sObsTx := firstOrDefault(obsNetTx, "2号机·出", start, end, step, 0); sObsTx.Name, sObsTx.Color, sObsTx.Dashed = "2号机·出", "#34D399", true

	c.JSON(consts.StatusOK, map[string]any{
		"nodes": []NodeSummary{appNode, obsNode},
		"charts": map[string]any{
			"cpu":     ChartData{Unit: "%", Series: []Series{sAppCpu, sObsCpu}},
			"memory":  ChartData{Unit: "%", Series: []Series{sAppMem, sObsMem}},
			"load1":   ChartData{Unit: "", Series: []Series{sAppLoad, sObsLoad}},
			"network": ChartData{Unit: "KB/s", Series: []Series{sAppRx, sAppTx, sObsRx, sObsTx}},
		},
		"targets": targets,
	})
}

// ---------- Endpoint 6: GET /api/v1/ops/config ----------

func (h *Handler) handleConfig(ctx context.Context, c *app.RequestContext) {
	env, _ := h.resolveEnvAndJob(c)
	namespaces := []string{"ai.llm", "application"}
	nsItems := make([]map[string]any, 0, len(namespaces))
	allReleases := make([]map[string]any, 0)

	for _, ns := range namespaces {
		cfgMap, relKey, err := h.fetchApolloConfigRaw(ctx, env, ns)
		maskedList := make([]map[string]string, 0)
		if err == nil && cfgMap != nil {
			keys := make([]string, 0, len(cfgMap))
			for k := range cfgMap {
				keys = append(keys, k)
			}
			sort.Strings(keys)
			for _, k := range keys {
				maskedList = append(maskedList, map[string]string{
					"key":   k,
					"value": maskSecretValue(k, cfgMap[k]),
				})
			}
		}
		nsItems = append(nsItems, map[string]any{
			"namespace": ns, "releaseKey": relKey, "itemCount": len(maskedList), "items": maskedList,
		})

		rels := h.fetchApolloReleases(ctx, env, ns, 15)
		for _, r := range rels {
			var parsed map[string]string
			_ = json.Unmarshal([]byte(r.Configurations), &parsed)
			keys := make([]string, 0, len(parsed))
			for k := range parsed {
				keys = append(keys, k)
			}
			sort.Strings(keys)
			allReleases = append(allReleases, map[string]any{
				"id": r.ID, "namespace": r.NamespaceName, "cluster": r.ClusterName,
				"name": r.Name, "comment": r.Comment, "operator": r.DataChangeCreatedBy,
				"ts": parseApolloTimeMs(r.DataChangeCreatedTime), "keys": keys,
			})
		}
	}
	sort.Slice(allReleases, func(i, j int) bool { return allReleases[i]["id"].(int64) > allReleases[j]["id"].(int64) })

	c.JSON(consts.StatusOK, map[string]any{
		"env": env, "appId": "bytebid", "portalUrl": h.opts.ApolloPortalURL,
		"namespaces": nsItems, "releases": allReleases,
	})
}

// ---------- Endpoint 7: GET /api/v1/ops/logs ----------

func (h *Handler) handleLogs(ctx context.Context, c *app.RequestContext) {
	env, _ := h.resolveEnvAndJob(c)
	jobFilter := sanitizeLabelVal(string(c.Query("job")))
	levelFilter := strings.ToLower(string(c.Query("level")))
	keyword := sanitizeLabelVal(string(c.Query("q")))
	rangeStr := string(c.Query("range"))
	limit, _ := strconv.Atoi(string(c.Query("limit")))
	if limit <= 0 || limit > 200 {
		limit = 80
	}
	start, end, _ := resolveWindow(rangeStr, "auto")

	selector := `{job=~"auction-backend|nginx"}`
	if jobFilter == "auction-backend" || jobFilter == "nginx" {
		selector = fmt.Sprintf(`{job="%s"}`, jobFilter)
	}
	var pipes []string
	switch levelFilter {
	case "error":
		pipes = append(pipes, `|~ "(?i)(error|panic|level\":\"ERROR|status\":5| 50[0234] )"`)
	case "warn":
		pipes = append(pipes, `|~ "(?i)(warn|error|panic|status\":4|status\":5)"`)
	}
	if keyword != "" {
		pipes = append(pipes, fmt.Sprintf(`|= "%s"`, keyword))
	}
	logql := selector
	if len(pipes) > 0 {
		logql += " " + strings.Join(pipes, " ")
	}
	c.JSON(consts.StatusOK, map[string]any{
		"env": env, "query": logql, "items": h.queryLokiLogs(ctx, logql, start, end, limit),
	})
}

func firstOrDefault(list []Series, name string, start, end time.Time, step int, fill float64) Series {
	if len(list) > 0 {
		return list[0]
	}
	return emptySeries(name, start, end, step, fill)
}

func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
}

func ifElse(cond bool, a, b string) string {
	if cond {
		return a
	}
	return b
}
