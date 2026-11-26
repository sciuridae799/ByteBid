package mw

import (
	"context"
	"strings"

	"bytebid/backend/pkg/jwt"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/cloudwego/hertz/pkg/protocol/consts"
)

const ctxClaimsKey = "bytebid_auth_claims"

var jwtManager *jwt.Manager

func InitAuth(mgr *jwt.Manager) {
	jwtManager = mgr
}

func RequireAuth() app.HandlerFunc {
	return func(ctx context.Context, c *app.RequestContext) {
		if jwtManager == nil {
			c.String(consts.StatusInternalServerError, "auth not initialized")
			c.Abort()
			return
		}
		authHeader := strings.TrimSpace(string(c.GetHeader("Authorization")))
		if !strings.HasPrefix(strings.ToLower(authHeader), "bearer ") {
			c.String(consts.StatusUnauthorized, "请先登录后再操作")
			c.Abort()
			return
		}
		tokenStr := strings.TrimSpace(authHeader[7:])
		if tokenStr == "" {
			c.String(consts.StatusUnauthorized, "请先登录后再操作")
			c.Abort()
			return
		}
		claims, err := jwtManager.Parse(tokenStr)
		if err != nil {
			c.String(consts.StatusUnauthorized, "登录态已失效，请重新登录")
			c.Abort()
			return
		}
		c.Set(ctxClaimsKey, claims)
		c.Next(ctx)
	}
}

func RequireRole(role string) app.HandlerFunc {
	return func(ctx context.Context, c *app.RequestContext) {
		claims := GetClaims(c)
		if claims == nil {
			c.String(consts.StatusUnauthorized, "请先登录后再操作")
			c.Abort()
			return
		}
		if claims.Role != role {
			c.String(consts.StatusForbidden, "权限不足：仅商家/中控账号可执行此操作")
			c.Abort()
			return
		}
		c.Next(ctx)
	}
}

func GetClaims(c *app.RequestContext) *jwt.Claims {
	v, exists := c.Get(ctxClaimsKey)
	if !exists {
		return nil
	}
	claims, _ := v.(*jwt.Claims)
	return claims
}
