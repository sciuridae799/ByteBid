package main

import (
	"context"
	"flag"
	"log/slog"
	"os"
	"time"

	"bytebid/backend/biz/dal/mysql"
	rdal "bytebid/backend/biz/dal/redis"
	apihandler "bytebid/backend/biz/handler/bytebid/api"
	"bytebid/backend/biz/mw"
	"bytebid/backend/biz/router"
	"bytebid/backend/biz/service"
	"bytebid/backend/biz/upload"
	"bytebid/backend/biz/worker"
	"bytebid/backend/biz/ws"
	"bytebid/backend/pkg/config"
	"bytebid/backend/pkg/jwt"
	"bytebid/backend/pkg/obs"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/cloudwego/hertz/pkg/app/server"
	"github.com/cloudwego/hertz/pkg/common/adaptor"
	"github.com/cloudwego/hertz/pkg/common/utils"
	"github.com/cloudwego/hertz/pkg/protocol/consts"
	"github.com/prometheus/client_golang/prometheus/promhttp"
)

func main() {
	cfgPath := flag.String("config", "configs/config.boe.yaml", "path to config yaml")
	flag.Parse()

	cfg, err := config.Load(*cfgPath)
	if err != nil {
		panic(err)
	}

	logFile, err := obs.InitLogger(cfg.Log.File)
	if err != nil {
		panic(err)
	}
	if logFile != nil {
		defer logFile.Close()
	}

	repo, err := mysql.NewRepo(cfg)
	if err != nil {
		slog.Error("mysql init failed", "err", err)
		os.Exit(1)
	}
	defer repo.Close()

	redisClient, err := rdal.NewClient(cfg)
	if err != nil {
		slog.Error("redis init failed", "err", err)
		os.Exit(1)
	}
	defer redisClient.Close()

	jwtMgr := jwt.NewManager(cfg.JWT.Secret, time.Duration(cfg.JWT.ExpireHours)*time.Hour)
	mw.InitAuth(jwtMgr)

	slog.SetDefault(slog.Default().With("env", cfg.Env))
	aucSvc := service.NewAuctionService(repo, redisClient, jwtMgr, cfg.AutoSeed)
	if err := aucSvc.Bootstrap(context.Background()); err != nil {
		slog.Error("auction bootstrap failed", "err", err)
		os.Exit(1)
	}
	apihandler.Init(aucSvc)

	bgCtx, bgCancel := context.WithCancel(context.Background())
	wsHub := ws.NewHub(redisClient)
	go wsHub.RunPubSubBridge(bgCtx)

	runner := worker.NewRunner(repo, redisClient, aucSvc)
	runner.Start(bgCtx)

	h := server.Default(
		server.WithHostPorts(cfg.ListenAddr()),
		server.WithExitWaitTime(time.Duration(cfg.Server.ExitWaitSec)*time.Second),
	)
	h.Use(mw.CORS(), mw.MetricsAndAccessLog())

	// Register Thrift-generated HTTP routes
	router.GeneratedRegister(h)
	upload.RegisterRoutes(h)

	// Custom infrastructure routes: WebSocket, Prometheus /metrics, Health check
	h.GET("/ws", adaptor.HertzHandler(wsHub))
	h.GET("/metrics", adaptor.HertzHandler(promhttp.Handler()))
	h.GET("/api/v1/demo/reconcile", func(ctx context.Context, c *app.RequestContext) {
		report, err := aucSvc.ReconcileBOE(ctx)
		if err != nil {
			c.JSON(consts.StatusForbidden, utils.H{"error": err.Error()})
			return
		}
		c.JSON(consts.StatusOK, report)
	})
	h.GET("/healthz", func(ctx context.Context, c *app.RequestContext) {
		c.JSON(consts.StatusOK, utils.H{"status": "ok", "service": "bytebid-api", "env": cfg.Env})
	})

	h.OnShutdown = append(h.OnShutdown, func(ctx context.Context) {
		slog.Info("bytebid-api shutting down background workers")
		aucSvc.StopBot()
		bgCancel()
		runner.Wait()
	})

	slog.Info("bytebid-api starting", "addr", cfg.ListenAddr())
	h.Spin()
}
