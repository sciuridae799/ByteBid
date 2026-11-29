package upload

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"bytebid/backend/biz/mw"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/cloudwego/hertz/pkg/app/server"
	"github.com/cloudwego/hertz/pkg/common/utils"
	"github.com/cloudwego/hertz/pkg/protocol/consts"
)

const (
	uploadDir     = "/var/www/uploads"
	maxUploadSize = 5 << 20 // 5 MB
)

var allowedMimeExt = map[string]string{
	"image/jpeg": ".jpg",
	"image/png":  ".png",
	"image/webp": ".webp",
	"image/gif":  ".gif",
}

func RegisterRoutes(h *server.Hertz) {
	h.POST("/api/v1/uploads/image", mw.RequireAuth(), mw.RequireRole("MERCHANT"), handleUploadImage)
}

func handleUploadImage(ctx context.Context, c *app.RequestContext) {
	fh, err := c.FormFile("file")
	if err != nil {
		c.JSON(consts.StatusBadRequest, utils.H{"error": "请选择要上传的图片文件"})
		return
	}
	if fh.Size > maxUploadSize {
		c.JSON(consts.StatusBadRequest, utils.H{"error": "图片大小不能超过 5MB"})
		return
	}

	src, err := fh.Open()
	if err != nil {
		c.JSON(consts.StatusBadRequest, utils.H{"error": "读取图片失败"})
		return
	}
	defer src.Close()

	data, err := io.ReadAll(io.LimitReader(src, maxUploadSize+1))
	if err != nil {
		c.JSON(consts.StatusInternalServerError, utils.H{"error": "读取图片数据失败"})
		return
	}
	if len(data) == 0 || len(data) > maxUploadSize {
		c.JSON(consts.StatusBadRequest, utils.H{"error": "图片无效或超过 5MB 限制"})
		return
	}

	mimeType := http.DetectContentType(data)
	ext, ok := allowedMimeExt[mimeType]
	if !ok {
		c.JSON(consts.StatusBadRequest, utils.H{"error": "仅支持 JPG / PNG / WebP / GIF 格式图片"})
		return
	}

	if err := os.MkdirAll(uploadDir, 0o755); err != nil {
		c.JSON(consts.StatusInternalServerError, utils.H{"error": "创建上传目录失败"})
		return
	}

	rnd := make([]byte, 4)
	_, _ = rand.Read(rnd)
	filename := fmt.Sprintf("prod_%d_%s%s", time.Now().UnixMilli(), hex.EncodeToString(rnd), ext)
	dstPath := filepath.Join(uploadDir, filename)

	if err := os.WriteFile(dstPath, data, 0o644); err != nil {
		c.JSON(consts.StatusInternalServerError, utils.H{"error": "保存图片失败: " + err.Error()})
		return
	}

	urlPath := "/uploads/" + strings.TrimPrefix(filename, "/")
	c.JSON(consts.StatusOK, utils.H{"url": urlPath})
}
