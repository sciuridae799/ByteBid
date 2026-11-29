package lab

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"time"

	apipb "bytebid/backend/biz/model/bytebid/api"
	"bytebid/backend/biz/service"
	"bytebid/backend/pkg/config"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/cloudwego/hertz/pkg/app/server"
	"github.com/cloudwego/hertz/pkg/common/utils"
	"github.com/cloudwego/hertz/pkg/protocol/consts"
)

const loadgenBaseURL = "http://10.10.0.2:9095"

var proxyClient = &http.Client{Timeout: 8 * time.Second}

func RegisterRoutes(h *server.Hertz, svc *service.AuctionService, cfg *config.Config) {
	g := h.Group("/api/v1/lab")

	// Cross-node k6 LoadGen & Prometheus aggregator via WireGuard (env-aware)
	g.GET("/status", func(ctx context.Context, c *app.RequestContext) {
		proxyRequest(ctx, c, http.MethodGet, loadgenBaseURL+"/status?env="+url.QueryEscape(cfg.Env), nil)
	})
	g.POST("/run", func(ctx context.Context, c *app.RequestContext) {
		var payload map[string]any
		_ = json.Unmarshal(c.Request.Body(), &payload)
		if payload == nil {
			payload = map[string]any{}
		}
		payload["env"] = cfg.Env
		payload["targetBase"] = cfg.LabTargetBase
		b, _ := json.Marshal(payload)
		proxyRequest(ctx, c, http.MethodPost, loadgenBaseURL+"/run", b)
	})
	g.POST("/stop", func(ctx context.Context, c *app.RequestContext) {
		proxyRequest(ctx, c, http.MethodPost, loadgenBaseURL+"/stop", c.Request.Body())
	})
	g.GET("/metrics", func(ctx context.Context, c *app.RequestContext) {
		proxyRequest(ctx, c, http.MethodGet, loadgenBaseURL+"/metrics-summary?env="+url.QueryEscape(cfg.Env), nil)
	})

	// Real loadtest virtual account pool lifecycle
	g.GET("/accounts/stats", func(ctx context.Context, c *app.RequestContext) {
		stats, err := svc.GetAccountStats(ctx)
		if err != nil {
			c.JSON(consts.StatusInternalServerError, utils.H{"error": err.Error()})
			return
		}
		c.JSON(consts.StatusOK, stats)
	})
	g.POST("/accounts/seed", func(ctx context.Context, c *app.RequestContext) {
		var body struct {
			Count int `json:"count"`
		}
		_ = json.Unmarshal(c.Request.Body(), &body)
		accounts, err := svc.SeedLoadTestAccounts(ctx, body.Count)
		if err != nil {
			c.JSON(consts.StatusInternalServerError, utils.H{"error": err.Error()})
			return
		}
		c.JSON(consts.StatusOK, utils.H{
			"count":    len(accounts),
			"accounts": accounts,
		})
	})
	cleanupHandler := func(ctx context.Context, c *app.RequestContext) {
		res, err := svc.CleanupLoadTestAccounts(ctx)
		if err != nil {
			c.JSON(consts.StatusInternalServerError, utils.H{"error": err.Error()})
			return
		}
		c.JSON(consts.StatusOK, res)
	}
	g.DELETE("/accounts", cleanupHandler)
	g.POST("/accounts/cleanup", cleanupHandler)

	// Open sandbox controls for /lab
	g.GET("/bot/status", func(ctx context.Context, c *app.RequestContext) {
		c.JSON(consts.StatusOK, svc.GetBotStatus())
	})
	g.POST("/bot/start", func(ctx context.Context, c *app.RequestContext) {
		var req apipb.StartBotReq
		_ = c.BindAndValidate(&req)
		resp, err := svc.StartBot(ctx, &req)
		if err != nil {
			c.JSON(consts.StatusBadRequest, utils.H{"error": err.Error()})
			return
		}
		c.JSON(consts.StatusOK, resp)
	})
	g.POST("/bot/stop", func(ctx context.Context, c *app.RequestContext) {
		c.JSON(consts.StatusOK, svc.StopBot())
	})
	g.POST("/demo/reset", func(ctx context.Context, c *app.RequestContext) {
		snap, err := svc.ResetDemo(ctx)
		if err != nil {
			c.JSON(consts.StatusInternalServerError, utils.H{"error": err.Error()})
			return
		}
		c.JSON(consts.StatusOK, snap)
	})
}

func proxyRequest(ctx context.Context, c *app.RequestContext, method, targetURL string, overrideBody []byte) {
	var bodyReader io.Reader
	if method == http.MethodPost {
		if overrideBody != nil {
			bodyReader = bytes.NewReader(overrideBody)
		} else {
			bodyReader = bytes.NewReader(c.Request.Body())
		}
	}
	req, err := http.NewRequestWithContext(ctx, method, targetURL, bodyReader)
	if err != nil {
		c.JSON(consts.StatusInternalServerError, utils.H{"error": err.Error()})
		return
	}
	if method == http.MethodPost {
		req.Header.Set("Content-Type", "application/json")
	}

	resp, err := proxyClient.Do(req)
	if err != nil {
		c.JSON(consts.StatusBadGateway, utils.H{"error": "无法连接观测压测节点(10.10.0.2:9095): " + err.Error()})
		return
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		c.JSON(consts.StatusBadGateway, utils.H{"error": err.Error()})
		return
	}
	c.Data(resp.StatusCode, "application/json; charset=utf-8", raw)
}
