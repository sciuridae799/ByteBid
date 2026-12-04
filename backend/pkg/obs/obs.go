package obs

import (
	"io"
	"log/slog"
	"os"
	"path/filepath"

	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promauto"
)

var (
	HTTPRequestsTotal = promauto.NewCounterVec(prometheus.CounterOpts{
		Namespace: "bytebid",
		Name:      "http_requests_total",
		Help:      "Total HTTP requests handled by ByteBid Hertz server.",
	}, []string{"method", "path", "status"})

	HTTPRequestDuration = promauto.NewHistogramVec(prometheus.HistogramOpts{
		Namespace: "bytebid",
		Name:      "http_request_duration_seconds",
		Help:      "HTTP request latency histogram in seconds.",
		Buckets:   []float64{0.002, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5},
	}, []string{"method", "path"})

	BidTotal = promauto.NewCounterVec(prometheus.CounterOpts{
		Namespace: "bytebid",
		Name:      "bid_total",
		Help:      "Total auction bid attempts partitioned by result.",
	}, []string{"result"}) // accepted | buyout | rejected_low | rejected_self | rejected_ended | rejected_idem | error

	BidLuaDuration = promauto.NewHistogram(prometheus.HistogramOpts{
		Namespace: "bytebid",
		Name:      "bid_lua_duration_seconds",
		Help:      "Execution time of the atomic Redis Lua bidding script.",
		Buckets:   []float64{0.0005, 0.001, 0.002, 0.005, 0.01, 0.025, 0.05, 0.1},
	})

	AntiSnipeExtendsTotal = promauto.NewCounter(prometheus.CounterOpts{
		Namespace: "bytebid",
		Name:      "anti_snipe_extends_total",
		Help:      "Total anti-sniping countdown extensions triggered.",
	})

	SettlementTotal = promauto.NewCounterVec(prometheus.CounterOpts{
		Namespace: "bytebid",
		Name:      "settlement_total",
		Help:      "Total settled auctions by outcome and reason.",
	}, []string{"outcome", "reason"})

	WSActiveConnections = promauto.NewGauge(prometheus.GaugeOpts{
		Namespace: "bytebid",
		Name:      "ws_active_connections",
		Help:      "Current active WebSocket connections in the live room hub.",
	})

	BidStreamLag = promauto.NewGauge(prometheus.GaugeOpts{
		Namespace: "bytebid",
		Name:      "bid_stream_pending",
		Help:      "Approximate pending messages in Redis bid_stream consumer group.",
	})

	ProxyBidActive = promauto.NewGauge(prometheus.GaugeOpts{
		Namespace: "bytebid",
		Name:      "proxy_bid_active",
		Help:      "Current active sky-lamp proxy bid subscriptions.",
	})

	AutoBidTotal = promauto.NewCounterVec(prometheus.CounterOpts{
		Namespace: "bytebid",
		Name:      "auto_bid_total",
		Help:      "Total sky-lamp auto-bid executions partitioned by outcome.",
	}, []string{"result"}) // normal | buyout | exhausted
)

func InitLogger(logFile string) (*os.File, error) {
	writers := []io.Writer{os.Stdout}
	var f *os.File
	if logFile != "" {
		if err := os.MkdirAll(filepath.Dir(logFile), 0o755); err == nil {
			opened, err := os.OpenFile(logFile, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644)
			if err == nil {
				f = opened
				writers = append(writers, opened)
			}
		}
	}

	handler := slog.NewJSONHandler(io.MultiWriter(writers...), &slog.HandlerOptions{
		Level: slog.LevelInfo,
	})
	slog.SetDefault(slog.New(handler).With("service", "bytebid-api"))
	return f, nil
}
