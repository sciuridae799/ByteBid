package main

import (
	"context"
	"flag"
	"log/slog"
	"os"

	"bytebid/backend/biz/mw"
	"bytebid/backend/biz/ops"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/cloudwego/hertz/pkg/app/server"
	"github.com/cloudwego/hertz/pkg/common/utils"
	"github.com/cloudwego/hertz/pkg/protocol/consts"
)

func main() {
	addr := flag.String("addr", "127.0.0.1:9098", "listen address")
	flag.Parse()

	h := server.Default(server.WithHostPorts(*addr))
	h.Use(mw.CORS())

	ops.RegisterRoutes(h, ops.Options{
		DefaultEnv:      envOr("OPS_DEFAULT_ENV", "boe"),
		PromURL:         envOr("OPS_PROM_URL", "http://127.0.0.1:9090"),
		AlertmanagerURL: envOr("OPS_AM_URL", "http://127.0.0.1:9093"),
		LokiURL:         envOr("OPS_LOKI_URL", "http://10.10.0.2:3100"),
		ApolloConfigURL: envOr("OPS_APOLLO_CONFIG_URL", "http://10.10.0.1:8085/apollo-config"),
		ApolloAdminURL:  envOr("OPS_APOLLO_ADMIN_URL", "http://10.10.0.1:8085/apollo-admin"),
		ApolloPortalURL: envOr("OPS_APOLLO_PORTAL_URL", "http://118.145.147.65:8070"),
		LoadgenURL:      envOr("OPS_LOADGEN_URL", "http://10.10.0.2:9095"),
	})

	h.GET("/healthz", func(ctx context.Context, c *app.RequestContext) {
		c.JSON(consts.StatusOK, utils.H{"status": "ok", "service": "bytebid-ops"})
	})

	slog.Info("bytebid-ops starting", "addr", *addr)
	h.Spin()
}

func envOr(k, fallback string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return fallback
}
