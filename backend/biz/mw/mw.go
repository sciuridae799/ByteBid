package mw

import (
	"context"
	"log/slog"
	"strconv"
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
		matchedPath := c.FullPath()
		status := c.Response.StatusCode()

		// Record business HTTP metrics strictly for matched non-infra, non-WS routes
		if matchedPath != "" && matchedPath != "/metrics" && matchedPath != "/healthz" && matchedPath != "/ws" {
			obs.HTTPRequestsTotal.WithLabelValues(method, matchedPath, strconv.Itoa(status)).Inc()
			obs.HTTPRequestDuration.WithLabelValues(method, matchedPath).Observe(dur.Seconds())

			slog.Info("http_request",
				"method", method,
				"path", matchedPath,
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
