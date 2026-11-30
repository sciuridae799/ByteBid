package mw

import (
	"context"
	"log/slog"
	"strconv"
	"strings"
	"time"

	"bytebid/backend/pkg/obs"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/cloudwego/hertz/pkg/protocol/consts"
)

func MetricsAndAccessLog() app.HandlerFunc {
	return func(ctx context.Context, c *app.RequestContext) {
		start := time.Now()
		c.Next(ctx)

		dur := time.Since(start)
		method := string(c.Method())
		path := c.FullPath()
		if path == "" {
			path = string(c.Path())
		}
		status := c.Response.StatusCode()

		// Avoid polluting business metrics with Prometheus self-scrapes
		if path != "/metrics" && path != "/healthz" && !strings.HasPrefix(path, "/api/v1/lab/") && !strings.HasPrefix(path, "/api/v1/ops/") {
			obs.HTTPRequestsTotal.WithLabelValues(method, path, strconv.Itoa(status)).Inc()
			obs.HTTPRequestDuration.WithLabelValues(method, path).Observe(dur.Seconds())

			slog.Info("http_request",
				"method", method,
				"path", path,
				"status", status,
				"latency_ms", float64(dur.Microseconds())/1000.0,
				"client_ip", c.ClientIP(),
			)
		}
	}
}

func CORS() app.HandlerFunc {
	return func(ctx context.Context, c *app.RequestContext) {
		c.Header("Access-Control-Allow-Origin", "*")
		c.Header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		c.Header("Access-Control-Allow-Headers", "Origin, Content-Type, Authorization, Idempotency-Key")
		if string(c.Method()) == consts.MethodOptions {
			c.AbortWithStatus(consts.StatusNoContent)
			return
		}
		c.Next(ctx)
	}
}
