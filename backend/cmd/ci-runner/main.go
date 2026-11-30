package main

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"
)

type Config struct {
	ListenAddr    string
	WorkDir       string
	LogDir        string
	GitHubRepo    string
	GitHubToken   string
	WebhookSecret string
	AppHost       string
	SSHUser       string
	SSHKey        string
}

type JobKind string

const (
	JobCI      JobKind = "ci"
	JobRelease JobKind = "release"
)

type Job struct {
	ID         string    `json:"id"`
	Kind       JobKind   `json:"kind"`
	Event      string    `json:"event"`
	Ref        string    `json:"ref"`
	SHA        string    `json:"sha"`
	PRNumber   int       `json:"pr_number,omitempty"`
	Actor      string    `json:"actor,omitempty"`
	Status     string    `json:"status"`
	Summary    string    `json:"summary"`
	StartedAt  time.Time `json:"started_at"`
	FinishedAt time.Time `json:"finished_at,omitempty"`
	DurationMs int64     `json:"duration_ms,omitempty"`
	LogTail    string    `json:"log_tail,omitempty"`
}

type Runner struct {
	cfg        Config
	httpClient *http.Client
	queue      chan *Job

	mu        sync.Mutex
	seenCI    map[string]time.Time
	history   []*Job
	activeJob *Job
}

func loadConfig() Config {
	return Config{
		ListenAddr:    envOr("CI_LISTEN_ADDR", "10.10.0.2:9099"),
		WorkDir:       envOr("CI_WORK_DIR", "/opt/bytebid-ci/repo"),
		LogDir:        envOr("CI_LOG_DIR", "/var/log/bytebid-ci"),
		GitHubRepo:    envOr("GITHUB_REPO", "sciuridae799/ByteBid"),
		GitHubToken:   os.Getenv("GITHUB_TOKEN"),
		WebhookSecret: os.Getenv("GITHUB_WEBHOOK_SECRET"),
		AppHost:       envOr("APP_HOST", "10.10.0.1"),
		SSHUser:       envOr("SSH_USER", "ubuntu"),
		SSHKey:        envOr("SSH_KEY", "/opt/bytebid-ci/deploy_key"),
	}
}

func envOr(k, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(k)); v != "" {
		return v
	}
	return fallback
}

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	slog.SetDefault(logger)

	cfg := loadConfig()
	if cfg.GitHubToken == "" || cfg.WebhookSecret == "" {
		slog.Error("missing required GITHUB_TOKEN or GITHUB_WEBHOOK_SECRET")
		os.Exit(1)
	}
	if err := os.MkdirAll(cfg.LogDir, 0o755); err != nil {
		slog.Error("create log dir failed", "err", err)
		os.Exit(1)
	}

	r := &Runner{
		cfg:        cfg,
		httpClient: &http.Client{Timeout: 15 * time.Second},
		queue:      make(chan *Job, 32),
		seenCI:     make(map[string]time.Time),
	}

	go r.workerLoop()

	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, req *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"ok","service":"bytebid-ci"}`))
	})
	mux.HandleFunc("POST /_ci/github-webhook", r.handleWebhook)
	mux.HandleFunc("GET /_ci/runs", r.handleRuns)

	srv := &http.Server{
		Addr:              cfg.ListenAddr,
		Handler:           mux,
		ReadHeaderTimeout: 10 * time.Second,
	}

	slog.Info("bytebid-ci starting", "addr", cfg.ListenAddr, "repo", cfg.GitHubRepo, "work_dir", cfg.WorkDir)
	if err := srv.ListenAndServe(); err != nil {
		slog.Error("server exited", "err", err)
		os.Exit(1)
	}
}

func (r *Runner) handleRuns(w http.ResponseWriter, req *http.Request) {
	r.mu.Lock()
	defer r.mu.Unlock()
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{
		"active":  r.activeJob,
		"history": r.history,
	})
}

func (r *Runner) handleWebhook(w http.ResponseWriter, req *http.Request) {
	body, err := io.ReadAll(io.LimitReader(req.Body, 5<<20))
	if err != nil {
		http.Error(w, "read body failed", http.StatusBadRequest)
		return
	}
	sig := req.Header.Get("X-Hub-Signature-256")
	if !verifySignature(r.cfg.WebhookSecret, body, sig) {
		slog.Warn("invalid webhook signature", "remote", req.RemoteAddr)
		http.Error(w, "invalid signature", http.StatusUnauthorized)
		return
	}

	event := req.Header.Get("X-GitHub-Event")
	delivery := req.Header.Get("X-GitHub-Delivery")
	slog.Info("webhook received", "event", event, "delivery", delivery)

	switch event {
	case "ping":
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"status":"pong"}`))
		return

	case "push":
		var p struct {
			Ref     string `json:"ref"`
			After   string `json:"after"`
			Deleted bool   `json:"deleted"`
			Pusher  struct {
				Name string `json:"name"`
			} `json:"pusher"`
		}
		if err := json.Unmarshal(body, &p); err != nil {
			http.Error(w, "invalid json", http.StatusBadRequest)
			return
		}
		if p.Deleted || p.After == "" || strings.Trim(p.After, "0") == "" {
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"status":"ignored_delete"}`))
			return
		}
		if p.Ref == "refs/heads/main" {
			job := &Job{
				ID:      fmt.Sprintf("rel-%d-%s", time.Now().Unix(), shortSHA(p.After)),
				Kind:    JobRelease,
				Event:   "push",
				Ref:     p.Ref,
				SHA:     p.After,
				Actor:   p.Pusher.Name,
				Status:  "queued",
				Summary: "Queued for BOE -> CN release",
			}
			r.enqueue(job)
			w.WriteHeader(http.StatusAccepted)
			_, _ = w.Write([]byte(`{"status":"queued_release"}`))
			return
		}
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"status":"ignored_non_main_push"}`))
		return

	case "pull_request":
		var p struct {
			Action      string `json:"action"`
			Number      int    `json:"number"`
			PullRequest struct {
				Head struct {
					SHA string `json:"sha"`
					Ref string `json:"ref"`
				} `json:"head"`
				Base struct {
					Ref string `json:"ref"`
				} `json:"base"`
				User struct {
					Login string `json:"login"`
				} `json:"user"`
			} `json:"pull_request"`
		}
		if err := json.Unmarshal(body, &p); err != nil {
			http.Error(w, "invalid json", http.StatusBadRequest)
			return
		}
		if p.Action != "opened" && p.Action != "synchronize" && p.Action != "reopened" {
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"status":"ignored_pr_action"}`))
			return
		}
		if p.PullRequest.Base.Ref != "main" {
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"status":"ignored_non_main_pr"}`))
			return
		}
		sha := p.PullRequest.Head.SHA
		if sha == "" {
			http.Error(w, "missing head sha", http.StatusBadRequest)
			return
		}
		if r.isDuplicateCI(sha) {
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"status":"deduplicated"}`))
			return
		}
		job := &Job{
			ID:       fmt.Sprintf("pr%d-%d-%s", p.Number, time.Now().Unix(), shortSHA(sha)),
			Kind:     JobCI,
			Event:    "pull_request",
			Ref:      p.PullRequest.Head.Ref,
			SHA:      sha,
			PRNumber: p.Number,
			Actor:    p.PullRequest.User.Login,
			Status:   "queued",
			Summary:  fmt.Sprintf("Queued CI for PR #%d", p.Number),
		}
		r.enqueue(job)
		w.WriteHeader(http.StatusAccepted)
		_, _ = w.Write([]byte(`{"status":"queued_pr_ci"}`))
		return
	}

	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(`{"status":"ignored"}`))
}

func (r *Runner) isDuplicateCI(sha string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	if t, ok := r.seenCI[sha]; ok && time.Since(t) < 2*time.Minute {
		return true
	}
	r.seenCI[sha] = time.Now()
	return false
}

func (r *Runner) enqueue(job *Job) {
	if job.Kind == JobCI {
		r.setStatus(job.SHA, "Secret Guard", "pending", "Queued on bytebid-ci")
		r.setStatus(job.SHA, "Backend (go vet & build)", "pending", "Queued on bytebid-ci")
		r.setStatus(job.SHA, "Frontend (typecheck & build)", "pending", "Queued on bytebid-ci")
	} else {
		r.setStatus(job.SHA, "Release (BOE -> CN)", "pending", "Queued for main release (BOE -> CN)")
	}
	r.queue <- job
}

func (r *Runner) workerLoop() {
	for job := range r.queue {
		r.runJob(job)
	}
}

func (r *Runner) runJob(job *Job) {
	job.StartedAt = time.Now()
	job.Status = "running"

	r.mu.Lock()
	r.activeJob = job
	r.mu.Unlock()

	var logBuf bytes.Buffer
	logf := func(format string, args ...any) {
		line := fmt.Sprintf("[%s] %s\n", time.Now().Format("15:04:05"), fmt.Sprintf(format, args...))
		logBuf.WriteString(line)
		slog.Info("job", "id", job.ID, "kind", job.Kind, "sha", shortSHA(job.SHA), "msg", strings.TrimSpace(fmt.Sprintf(format, args...)))
	}

	var err error
	if job.Kind == JobCI {
		err = r.executeCI(job, logf, &logBuf)
	} else {
		err = r.executeRelease(job, logf, &logBuf)
	}

	job.FinishedAt = time.Now()
	job.DurationMs = job.FinishedAt.Sub(job.StartedAt).Milliseconds()
	if err != nil {
		job.Status = "failure"
		job.Summary = err.Error()
		logf("FAILED: %v", err)
	} else {
		job.Status = "success"
		if job.Summary == "" || strings.HasPrefix(job.Summary, "Queued") {
			job.Summary = fmt.Sprintf("Succeeded in %.1fs", float64(job.DurationMs)/1000.0)
		}
		logf("SUCCEEDED in %.1fs", float64(job.DurationMs)/1000.0)
	}

	fullLog := logBuf.String()
	_ = os.WriteFile(filepath.Join(r.cfg.LogDir, job.ID+".log"), []byte(fullLog), 0o644)
	if len(fullLog) > 4000 {
		job.LogTail = fullLog[len(fullLog)-4000:]
	} else {
		job.LogTail = fullLog
	}

	r.mu.Lock()
	r.activeJob = nil
	r.history = append([]*Job{job}, r.history...)
	if len(r.history) > 30 {
		r.history = r.history[:30]
	}
	r.mu.Unlock()
}

func (r *Runner) checkoutSHA(ctx context.Context, job *Job, logBuf *bytes.Buffer) error {
	remotes := []string{
		"origin",
		fmt.Sprintf("https://gh-proxy.com/https://github.com/%s.git", r.cfg.GitHubRepo),
	}
	refSpecs := []string{"+refs/heads/*:refs/remotes/origin/*"}
	if job.PRNumber > 0 {
		refSpecs = append(refSpecs, fmt.Sprintf("+refs/pull/%d/head:refs/remotes/origin/pr-%d", job.PRNumber, job.PRNumber))
	}

	var fetchErr error
	for _, remote := range remotes {
		for attempt := 1; attempt <= 2; attempt++ {
			fctx, cancel := context.WithTimeout(ctx, 15*time.Second)
			args := append([]string{
				"-c", "http.lowSpeedLimit=1000",
				"-c", "http.lowSpeedTime=10",
				"fetch", "--prune", remote,
			}, refSpecs...)
			fetchErr = r.runCmd(fctx, r.cfg.WorkDir, logBuf, "git", args...)
			cancel()
			if fetchErr == nil {
				break
			}
			time.Sleep(1 * time.Second)
		}
		if fetchErr == nil {
			break
		}
	}
	if fetchErr != nil {
		return fmt.Errorf("git fetch failed: %w", fetchErr)
	}
	if err := r.runCmd(ctx, r.cfg.WorkDir, logBuf, "git", "checkout", "--detach", "--force", job.SHA); err != nil {
		return fmt.Errorf("git checkout %s failed: %w", shortSHA(job.SHA), err)
	}
	if err := r.runCmd(ctx, r.cfg.WorkDir, logBuf, "git", "clean", "-fdx"); err != nil {
		return fmt.Errorf("git clean failed: %w", err)
	}
	return nil
}

func (r *Runner) runSecretGuard(ctx context.Context, logBuf *bytes.Buffer) error {
	script := `set -euo pipefail
FORBIDDEN=$(git ls-files | grep -E '(^|/)(AGENTS\.md|.*\.pem|.*\.key|\.env(\..*)?)$' | grep -vE '\.env\.(example|production|development)$' || true)
if [ -n "$FORBIDDEN" ]; then
  echo "FORBIDDEN FILE: $FORBIDDEN"
  exit 1
fi
LEAKS=$(git grep -n -I -E '(sk-[A-Za-z0-9]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|AKIA[0-9A-Z]{16})' -- . ':!backend/cmd/ci-runner/' || true)
if [ -n "$LEAKS" ]; then
  echo "POTENTIAL SECRET: $LEAKS"
  exit 1
fi
echo "SECRET_GUARD_OK"
`
	return r.runCmd(ctx, r.cfg.WorkDir, logBuf, "bash", "-c", script)
}

func (r *Runner) executeCI(job *Job, logf func(string, ...any), logBuf *bytes.Buffer) error {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
	defer cancel()

	logf("Starting CI for %s (%s)", shortSHA(job.SHA), job.Ref)
	if err := r.checkoutSHA(ctx, job, logBuf); err != nil {
		r.setStatus(job.SHA, "Secret Guard", "failure", "Checkout failed")
		r.setStatus(job.SHA, "Backend (go vet & build)", "failure", "Checkout failed")
		r.setStatus(job.SHA, "Frontend (typecheck & build)", "failure", "Checkout failed")
		return err
	}

	var firstErr error

	// 1. Secret Guard
	t0 := time.Now()
	if err := r.runSecretGuard(ctx, logBuf); err != nil {
		r.setStatus(job.SHA, "Secret Guard", "failure", "Forbidden file or leaked secret detected")
		if firstErr == nil {
			firstErr = fmt.Errorf("secret guard failed: %w", err)
		}
	} else {
		r.setStatus(job.SHA, "Secret Guard", "success", fmt.Sprintf("Clean (%.1fs)", time.Since(t0).Seconds()))
	}

	// 2. Backend (go vet & build)
	t0 = time.Now()
	backendDir := filepath.Join(r.cfg.WorkDir, "backend")
	backendScript := `set -euo pipefail
export GOMAXPROCS=2
go vet ./...
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -o /tmp/ci-bytebid-api ./cmd/server
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -o /tmp/ci-bytebid-ops ./cmd/ops-server
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -o /tmp/ci-bytebid-ci ./cmd/ci-runner
go test ./...
rm -f /tmp/ci-bytebid-api /tmp/ci-bytebid-ops /tmp/ci-bytebid-ci
`
	if err := r.runCmd(ctx, backendDir, logBuf, "bash", "-c", backendScript); err != nil {
		r.setStatus(job.SHA, "Backend (go vet & build)", "failure", "go vet/build/test failed")
		if firstErr == nil {
			firstErr = fmt.Errorf("backend check failed: %w", err)
		}
	} else {
		r.setStatus(job.SHA, "Backend (go vet & build)", "success", fmt.Sprintf("go vet + 3 binaries OK (%.1fs)", time.Since(t0).Seconds()))
	}

	// 3. Frontend (typecheck & build)
	t0 = time.Now()
	frontendDir := filepath.Join(r.cfg.WorkDir, "frontend")
	frontendScript := `set -euo pipefail
pnpm install --frozen-lockfile --prefer-offline
pnpm typecheck
VITE_DATA_MODE=live VITE_APP_ENV=boe pnpm build
VITE_DATA_MODE=live VITE_APP_ENV=prod pnpm build
`
	if err := r.runCmd(ctx, frontendDir, logBuf, "bash", "-c", frontendScript); err != nil {
		r.setStatus(job.SHA, "Frontend (typecheck & build)", "failure", "typecheck or BOE/Prod build failed")
		if firstErr == nil {
			firstErr = fmt.Errorf("frontend check failed: %w", err)
		}
	} else {
		r.setStatus(job.SHA, "Frontend (typecheck & build)", "success", fmt.Sprintf("typecheck + BOE & Prod OK (%.1fs)", time.Since(t0).Seconds()))
	}

	// Pluggable post-CI hook (reserved for future LLM PR Code Review via Apollo ai.llm)
	if firstErr == nil {
		if err := r.runPostCIHook(ctx, job, logf); err != nil {
			return err
		}
	}
	return firstErr
}

func (r *Runner) executeRelease(job *Job, logf func(string, ...any), logBuf *bytes.Buffer) error {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Minute)
	defer cancel()

	failRelease := func(stage string, err error) error {
		r.setStatus(job.SHA, "Release (BOE -> CN)", "failure", fmt.Sprintf("Failed at %s: %v", stage, err))
		return fmt.Errorf("%s: %w", stage, err)
	}

	logf("Starting Release (BOE -> CN) for main@%s", shortSHA(job.SHA))
	r.setStatus(job.SHA, "Release (BOE -> CN)", "pending", "Stage 1/3: Building artifacts on Node 2")

	if err := r.checkoutSHA(ctx, job, logBuf); err != nil {
		return failRelease("checkout", err)
	}
	if err := r.runSecretGuard(ctx, logBuf); err != nil {
		return failRelease("secret-guard", err)
	}

	stageDir := filepath.Join("/tmp", "bytebid-release-"+shortSHA(job.SHA))
	_ = os.RemoveAll(stageDir)
	if err := os.MkdirAll(stageDir, 0o755); err != nil {
		return failRelease("stage-dir", err)
	}
	defer os.RemoveAll(stageDir)

	// Stage 1: Build once
	buildScript := fmt.Sprintf(`set -euo pipefail
export GOMAXPROCS=2
cd %q/backend
go vet ./...
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags="-s -w" -o %q/bytebid-api ./cmd/server
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags="-s -w" -o %q/bytebid-ops ./cmd/ops-server

cd %q/frontend
pnpm install --frozen-lockfile --prefer-offline
pnpm typecheck
VITE_DATA_MODE=live VITE_APP_ENV=boe pnpm build
tar -czf %q/dist-boe.tar.gz -C dist .
VITE_DATA_MODE=live VITE_APP_ENV=prod pnpm build
tar -czf %q/dist-prod.tar.gz -C dist .
`, r.cfg.WorkDir, stageDir, stageDir, r.cfg.WorkDir, stageDir, stageDir)

	if err := r.runCmd(ctx, r.cfg.WorkDir, logBuf, "bash", "-c", buildScript); err != nil {
		return failRelease("build", err)
	}

	// Stage 2: Deploy BOE (Local Node 2 bytebid-ops + WireGuard Node 1 BOE)
	logf("Stage 2/3: Deploying BOE (Node 2 bytebid-ops + Node 1 :8000)")
	r.setStatus(job.SHA, "Release (BOE -> CN)", "pending", "Stage 2/3: Deploying BOE & verifying health")

	deployOpsScript := fmt.Sprintf(`set -euo pipefail
if [ -f /opt/bytebid-ops/bytebid-ops ]; then
  cp -f /opt/bytebid-ops/bytebid-ops /opt/bytebid-ops/bytebid-ops.bak
fi
cp -f %q/bytebid-ops /opt/bytebid-ops/bytebid-ops.new
chmod +x /opt/bytebid-ops/bytebid-ops.new
mv -f /opt/bytebid-ops/bytebid-ops.new /opt/bytebid-ops/bytebid-ops
sudo systemctl restart bytebid-ops
for i in $(seq 1 15); do
  if systemctl is-active --quiet bytebid-ops && curl -fsS http://10.10.0.2:9098/healthz >/dev/null; then
    echo "NODE2_OPS_HEALTHY"
    exit 0
  fi
  sleep 1
done
echo "NODE2_OPS_UNHEALTHY"
exit 1
`, stageDir)
	if err := r.runCmd(ctx, stageDir, logBuf, "bash", "-c", deployOpsScript); err != nil {
		return failRelease("deploy-boe-ops", err)
	}

	sshOpts := []string{
		"-i", r.cfg.SSHKey,
		"-o", "IdentitiesOnly=yes",
		"-o", "StrictHostKeyChecking=accept-new",
		"-o", "BatchMode=yes",
	}
	target := fmt.Sprintf("%s@%s", r.cfg.SSHUser, r.cfg.AppHost)

	if err := r.runCmd(ctx, stageDir, logBuf, "scp", append(append([]string{}, sshOpts...),
		filepath.Join(stageDir, "bytebid-api"), target+":/opt/bytebid/boe/bytebid-api.new")...); err != nil {
		return failRelease("scp-boe-api", err)
	}
	if err := r.runCmd(ctx, stageDir, logBuf, "scp", append(append([]string{}, sshOpts...),
		filepath.Join(stageDir, "dist-boe.tar.gz"), target+":/tmp/dist-boe.tar.gz")...); err != nil {
		return failRelease("scp-boe-web", err)
	}

	remoteBOE := `set -euo pipefail
if [ -f /opt/bytebid/boe/bytebid-api ]; then
  cp -f /opt/bytebid/boe/bytebid-api /opt/bytebid/boe/bytebid-api.bak
fi
chmod +x /opt/bytebid/boe/bytebid-api.new
mv -f /opt/bytebid/boe/bytebid-api.new /opt/bytebid/boe/bytebid-api
rm -rf /tmp/dist-boe-staging && mkdir -p /tmp/dist-boe-staging
tar -xzf /tmp/dist-boe.tar.gz -C /tmp/dist-boe-staging
rsync -a --delete /tmp/dist-boe-staging/ /var/www/auction-boe/
rm -rf /tmp/dist-boe-staging /tmp/dist-boe.tar.gz
sudo systemctl restart bytebid-api-boe
for i in $(seq 1 15); do
  if systemctl is-active --quiet bytebid-api-boe && curl -fsS http://127.0.0.1:18080/healthz >/dev/null; then
    break
  fi
  sleep 1
done
curl -fsS http://127.0.0.1:18080/healthz >/dev/null
OPS_CODE=$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:8000/api/v1/ops/nodes)
echo "BOE_OPS_HTTP=$OPS_CODE"
[ "$OPS_CODE" = "200" ]
`
	if err := r.runCmd(ctx, stageDir, logBuf, "ssh", append(append([]string{}, sshOpts...), target, remoteBOE)...); err != nil {
		return failRelease("deploy-boe-app", err)
	}

	// Pluggable pre-CN release gate (reserved for future LLM Canary Judge via Prometheus/Loki + Apollo ai.llm)
	if err := r.runPreCNReleaseGate(ctx, job, logf); err != nil {
		return failRelease("pre-cn-gate", err)
	}

	// Stage 3: Deploy CN Prod (:80)
	logf("Stage 3/3: Deploying CN Prod (Node 1 :80)")
	r.setStatus(job.SHA, "Release (BOE -> CN)", "pending", "Stage 3/3: Deploying CN Prod & verifying isolation")

	if err := r.runCmd(ctx, stageDir, logBuf, "scp", append(append([]string{}, sshOpts...),
		filepath.Join(stageDir, "bytebid-api"), target+":/opt/bytebid/prod/bytebid-api.new")...); err != nil {
		return failRelease("scp-cn-api", err)
	}
	if err := r.runCmd(ctx, stageDir, logBuf, "scp", append(append([]string{}, sshOpts...),
		filepath.Join(stageDir, "dist-prod.tar.gz"), target+":/tmp/dist-prod.tar.gz")...); err != nil {
		return failRelease("scp-cn-web", err)
	}

	remoteCN := `set -euo pipefail
if [ -f /opt/bytebid/prod/bytebid-api ]; then
  cp -f /opt/bytebid/prod/bytebid-api /opt/bytebid/prod/bytebid-api.bak
fi
chmod +x /opt/bytebid/prod/bytebid-api.new
mv -f /opt/bytebid/prod/bytebid-api.new /opt/bytebid/prod/bytebid-api
rm -rf /tmp/dist-prod-staging && mkdir -p /tmp/dist-prod-staging
tar -xzf /tmp/dist-prod.tar.gz -C /tmp/dist-prod-staging
rsync -a --delete /tmp/dist-prod-staging/ /var/www/auction-prod/
rm -rf /tmp/dist-prod-staging /tmp/dist-prod.tar.gz
sudo systemctl restart bytebid-api
for i in $(seq 1 15); do
  if systemctl is-active --quiet bytebid-api && curl -fsS http://127.0.0.1:8080/healthz >/dev/null; then
    break
  fi
  sleep 1
done
curl -fsS http://127.0.0.1:8080/healthz >/dev/null
CN_OPS_CODE=$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:80/api/v1/ops/nodes)
echo "CN_OPS_HTTP=$CN_OPS_CODE"
[ "$CN_OPS_CODE" = "404" ]
`
	if err := r.runCmd(ctx, stageDir, logBuf, "ssh", append(append([]string{}, sshOpts...), target, remoteCN)...); err != nil {
		return failRelease("deploy-cn-app", err)
	}

	elapsed := time.Since(job.StartedAt).Seconds()
	msg := fmt.Sprintf("BOE & CN deployed and verified in %.1fs", elapsed)
	job.Summary = msg
	r.setStatus(job.SHA, "Release (BOE -> CN)", "success", msg)
	return nil
}

// runPostCIHook is the extension point for future LLM-assisted PR checks (e.g. DeepSeek code review).
func (r *Runner) runPostCIHook(_ context.Context, _ *Job, _ func(string, ...any)) error {
	return nil
}

// runPreCNReleaseGate is the extension point for future LLM canary judgment between BOE and CN
// (e.g. querying local Prometheus/Loki metrics & logs + Apollo ai.llm before promoting to CN).
func (r *Runner) runPreCNReleaseGate(_ context.Context, _ *Job, _ func(string, ...any)) error {
	return nil
}

func (r *Runner) runCmd(ctx context.Context, dir string, logBuf *bytes.Buffer, name string, args ...string) error {
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.Dir = dir
	cmd.Stdout = logBuf
	cmd.Stderr = logBuf
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Cancel = func() error {
		if cmd.Process != nil {
			return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
		}
		return nil
	}
	cmd.WaitDelay = 2 * time.Second
	return cmd.Run()
}

func (r *Runner) setStatus(sha, contextName, state, desc string) {
	if len(desc) > 135 {
		desc = desc[:132] + "..."
	}
	payload, _ := json.Marshal(map[string]string{
		"state":       state,
		"context":     contextName,
		"description": desc,
	})
	url := fmt.Sprintf("https://api.github.com/repos/%s/statuses/%s", r.cfg.GitHubRepo, sha)
	req, err := http.NewRequest(http.MethodPost, url, bytes.NewReader(payload))
	if err != nil {
		slog.Error("build status request failed", "err", err)
		return
	}
	req.Header.Set("Authorization", "Bearer "+r.cfg.GitHubToken)
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-GitHub-Api-Version", "2022-11-28")

	resp, err := r.httpClient.Do(req)
	if err != nil {
		slog.Error("post github status failed", "context", contextName, "state", state, "err", err)
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		slog.Error("github status rejected", "code", resp.StatusCode, "context", contextName, "body", string(b))
	}
}

func verifySignature(secret string, body []byte, sigHeader string) bool {
	if !strings.HasPrefix(sigHeader, "sha256=") {
		return false
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	expected := "sha256=" + hex.EncodeToString(mac.Sum(nil))
	return hmac.Equal([]byte(expected), []byte(sigHeader))
}

func shortSHA(sha string) string {
	if len(sha) > 7 {
		return sha[:7]
	}
	return sha
}
