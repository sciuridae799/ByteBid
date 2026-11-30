package ops

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"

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
