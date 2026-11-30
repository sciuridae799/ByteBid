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
	PollInterval  time.Duration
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

	mu          sync.Mutex
	seenCI      map[string]time.Time
	seenRelease map[string]time.Time
	history     []*Job
	activeJob   *Job
}

func loadConfig() Config {
	pollSec := 20
	if v := strings.TrimSpace(os.Getenv("CI_POLL_INTERVAL_SEC")); v != "" {
		if n, err := time.ParseDuration(v + "s"); err == nil && n >= 10*time.Second {
			pollSec = int(n.Seconds())
		}
	}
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
		PollInterval:  time.Duration(pollSec) * time.Second,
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
		cfg:         cfg,
		httpClient:  &http.Client{Timeout: 12 * time.Second},
		queue:       make(chan *Job, 32),
		seenCI:      make(map[string]time.Time),
		seenRelease: make(map[string]time.Time),
	}

	go r.workerLoop()
	go r.pollLoop()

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

	slog.Info("bytebid-ci starting",
		"addr", cfg.ListenAddr,
		"repo", cfg.GitHubRepo,
		"work_dir", cfg.WorkDir,
		"poll_interval", cfg.PollInterval.String(),
	)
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
			if r.markReleaseSeen(p.After) {
				w.WriteHeader(http.StatusOK)
				_, _ = w.Write([]byte(`{"status":"deduplicated_release"}`))
				return
			}
			r.enqueue(&Job{
				ID:      fmt.Sprintf("rel-%d-%s", time.Now().Unix(), shortSHA(p.After)),
				Kind:    JobRelease,
				Event:   "push",
				Ref:     p.Ref,
				SHA:     p.After,
				Actor:   p.Pusher.Name,
				Status:  "queued",
				Summary: "Queued for BOE -> CN release",
			})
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
		if r.markCISeen(sha) {
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"status":"deduplicated_ci"}`))
			return
		}
		r.enqueue(&Job{
			ID:       fmt.Sprintf("pr%d-%d-%s", p.Number, time.Now().Unix(), shortSHA(sha)),
			Kind:     JobCI,
			Event:    "pull_request",
			Ref:      p.PullRequest.Head.Ref,
			SHA:      sha,
			PRNumber: p.Number,
			Actor:    p.PullRequest.User.Login,
			Status:   "queued",
			Summary:  fmt.Sprintf("Queued CI for PR #%d", p.Number),
		})
		w.WriteHeader(http.StatusAccepted)
		_, _ = w.Write([]byte(`{"status":"queued_pr_ci"}`))
		return
	}

	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(`{"status":"ignored"}`))
}

// pollLoop complements GitHub Webhooks with lightweight ETag polling against api.github.com.
// If a cross-border webhook packet drops, pollLoop picks up new main commits or open PRs within PollInterval.
func (r *Runner) pollLoop() {
	var mainETag, prETag string

	// Seed baseline on startup so service restarts never re-run already-processed commits.
	if sha, etag, err := r.fetchMainHead(""); err == nil && sha != "" {
		mainETag = etag
		r.markReleaseSeen(sha)
		slog.Info("poller baseline seeded", "main_sha", shortSHA(sha))
	} else if err != nil {
		slog.Warn("poller baseline main fetch failed", "err", err)
	}
	if prs, etag, err := r.fetchOpenMainPRs(""); err == nil {
		prETag = etag
		for _, pr := range prs {
			if r.hasCompletedCI(pr.Head.SHA) {
				r.markCISeen(pr.Head.SHA)
			}
		}
		slog.Info("poller open PRs scanned", "count", len(prs))
	}

	ticker := time.NewTicker(r.cfg.PollInterval)
	defer ticker.Stop()

	for range ticker.C {
		// 1. Poll main branch head
		if sha, etag, err := r.fetchMainHead(mainETag); err == nil {
			if etag != "" {
				mainETag = etag
			}
			if sha != "" && !r.markReleaseSeen(sha) {
				slog.Info("poller detected new main commit (webhook fallback)", "sha", shortSHA(sha))
				r.enqueue(&Job{
					ID:      fmt.Sprintf("rel-%d-%s", time.Now().Unix(), shortSHA(sha)),
					Kind:    JobRelease,
					Event:   "poll_main",
					Ref:     "refs/heads/main",
					SHA:     sha,
					Actor:   "poller",
					Status:  "queued",
					Summary: "Queued for BOE -> CN release (poller fallback)",
				})
			}
		}

		// 2. Poll open PRs targeting main
		if prs, etag, err := r.fetchOpenMainPRs(prETag); err == nil {
			if etag != "" {
				prETag = etag
			}
			for _, pr := range prs {
				if pr.Head.SHA == "" {
					continue
				}
				if !r.markCISeen(pr.Head.SHA) {
					slog.Info("poller detected unchecked PR head (webhook fallback)", "pr", pr.Number, "sha", shortSHA(pr.Head.SHA))
					r.enqueue(&Job{
						ID:       fmt.Sprintf("pr%d-%d-%s", pr.Number, time.Now().Unix(), shortSHA(pr.Head.SHA)),
						Kind:     JobCI,
						Event:    "poll_pr",
						Ref:      pr.Head.Ref,
						SHA:      pr.Head.SHA,
						PRNumber: pr.Number,
						Actor:    pr.User.Login,
						Status:   "queued",
						Summary:  fmt.Sprintf("Queued CI for PR #%d (poller fallback)", pr.Number),
					})
				}
			}
		}
	}
}

type ghPR struct {
	Number int `json:"number"`
	Head   struct {
		SHA string `json:"sha"`
		Ref string `json:"ref"`
	} `json:"head"`
	User struct {
		Login string `json:"login"`
	} `json:"user"`
}

func (r *Runner) githubGet(path, etag string) ([]byte, string, int, error) {
	url := "https://api.github.com" + path
	req, err := http.NewRequest(http.MethodGet, url, nil)
	if err != nil {
		return nil, "", 0, err
	}
	req.Header.Set("Authorization", "Bearer "+r.cfg.GitHubToken)
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("X-GitHub-Api-Version", "2022-11-28")
	if etag != "" {
		req.Header.Set("If-None-Match", etag)
	}
	resp, err := r.httpClient.Do(req)
	if err != nil {
		return nil, "", 0, err
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusNotModified {
		return nil, etag, http.StatusNotModified, nil
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	if err != nil {
		return nil, "", resp.StatusCode, err
	}
	if resp.StatusCode >= 300 {
		return nil, "", resp.StatusCode, fmt.Errorf("github api %s: http %d", path, resp.StatusCode)
	}
	return body, resp.Header.Get("ETag"), resp.StatusCode, nil
}

func (r *Runner) fetchMainHead(etag string) (string, string, error) {
	body, newETag, code, err := r.githubGet(fmt.Sprintf("/repos/%s/commits/main", r.cfg.GitHubRepo), etag)
	if err != nil || code == http.StatusNotModified {
		return "", newETag, err
	}
	var c struct {
		SHA string `json:"sha"`
	}
	if err := json.Unmarshal(body, &c); err != nil {
		return "", newETag, err
	}
	return c.SHA, newETag, nil
}

func (r *Runner) fetchOpenMainPRs(etag string) ([]ghPR, string, error) {
	body, newETag, code, err := r.githubGet(fmt.Sprintf("/repos/%s/pulls?state=open&base=main", r.cfg.GitHubRepo), etag)
	if err != nil || code == http.StatusNotModified {
		return nil, newETag, err
	}
	var prs []ghPR
	if err := json.Unmarshal(body, &prs); err != nil {
		return nil, newETag, err
	}
	return prs, newETag, nil
}

func (r *Runner) hasCompletedCI(sha string) bool {
	body, _, code, err := r.githubGet(fmt.Sprintf("/repos/%s/commits/%s/status", r.cfg.GitHubRepo, sha), "")
	if err != nil || code != http.StatusOK {
		return false
	}
	var st struct {
		Statuses []struct {
			Context string `json:"context"`
			State   string `json:"state"`
		} `json:"statuses"`
	}
	if err := json.Unmarshal(body, &st); err != nil {
		return false
	}
	seen := make(map[string]string)
	for _, s := range st.Statuses {
		if _, ok := seen[s.Context]; !ok {
			seen[s.Context] = s.State
		}
	}
	for _, reqCtx := range []string{"Secret Guard", "Backend (go vet & build)", "Frontend (typecheck & build)"} {
		state := seen[reqCtx]
		if state != "success" && state != "failure" {
			return false
		}
	}
	return true
}

func (r *Runner) markCISeen(sha string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, ok := r.seenCI[sha]; ok {
		return true
	}
	r.seenCI[sha] = time.Now()
	return false
}

func (r *Runner) markReleaseSeen(sha string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, ok := r.seenRelease[sha]; ok {
		return true
	}
	r.seenRelease[sha] = time.Now()
	return false
}

func (r *Runner) enqueue(job *Job) {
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

	// Post initial pending statuses from the worker (non-blocking for HTTP webhook handler, ordered strictly before results).
	if job.Kind == JobCI {
		r.setStatus(job.SHA, "Secret Guard", "pending", "Running on bytebid-ci")
		r.setStatus(job.SHA, "Backend (go vet & build)", "pending", "Running on bytebid-ci")
		r.setStatus(job.SHA, "Frontend (typecheck & build)", "pending", "Running on bytebid-ci")
	} else {
		r.setStatus(job.SHA, "Release (BOE -> CN)", "pending", "Stage 1/3: Building artifacts on Node 2")
	}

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
	// Ordered by measured latency & reliability on Node 2: fast domestic mirror first, official origin fallback.
	remotes := []string{
		fmt.Sprintf("https://ghfast.top/https://github.com/%s.git", r.cfg.GitHubRepo),
		fmt.Sprintf("https://gh-proxy.com/https://github.com/%s.git", r.cfg.GitHubRepo),
		"origin",
	}
	refSpecs := []string{"+refs/heads/*:refs/remotes/origin/*"}
	if job.PRNumber > 0 {
		refSpecs = append(refSpecs, fmt.Sprintf("+refs/pull/%d/head:refs/remotes/origin/pr-%d", job.PRNumber, job.PRNumber))
	}

	var fetchErr error
	for _, remote := range remotes {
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
FORBIDDEN=$(git ls-files | grep -E '(^|/)(服务账号与密码\.md|.*\.pem|.*\.key|\.env(\..*)?)$' | grep -vE '\.env\.(example|production|development)$' || true)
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

	// Stage 2: Deploy BOE (Node 2 bytebid-ops + single WireGuard upload to Node 1 reused by BOE & CN)
	logf("Stage 2/3: Deploying BOE (Node 2 bytebid-ops + Node 1 :8000)")
	r.setStatus(job.SHA, "Release (BOE -> CN)", "pending", "Stage 2/3: Deploying BOE & verifying health")

	deployOpsScript := fmt.Sprintf(`set -euo pipefail
if [ -f /opt/bytebid-ops/bytebid-ops ]; then
  cp -f /opt/bytebid-ops/bytebid-ops /opt/bytebid-ops/bytebid-ops.bak
fi
cp -f %q/bytebid-ops /opt/bytebid-ops/bytebid-ops.new
chmod +x /opt/bytebid-ops/bytebid-ops.new
mv -f /opt/bytebid-ops/bytebid-ops.new /opt/bytebid-ops/bytebid-ops
mkdir -p /opt/bytebid-loadgen/scripts && cp -f /opt/bytebid-ci/repo/loadtest/scripts/*.js /opt/bytebid-loadgen/scripts/ 2>/dev/null || true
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
	remoteTmpBin := fmt.Sprintf("/tmp/bytebid-api-%s", shortSHA(job.SHA))
	defer func() {
		cleanCtx, cleanCancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cleanCancel()
		_ = r.runCmd(cleanCtx, "/tmp", io.Discard, "ssh", append(append([]string{}, sshOpts...), target,
			fmt.Sprintf("rm -f %q /tmp/dist-boe.tar.gz /tmp/dist-prod.tar.gz", remoteTmpBin))...)
	}()

	// Upload bytebid-api ONCE over WireGuard, then reuse locally on Node 1 for BOE and CN.
	if err := r.runCmd(ctx, stageDir, logBuf, "scp", append(append([]string{}, sshOpts...),
		filepath.Join(stageDir, "bytebid-api"), target+":"+remoteTmpBin)...); err != nil {
		return failRelease("scp-api", err)
	}
	if err := r.runCmd(ctx, stageDir, logBuf, "scp", append(append([]string{}, sshOpts...),
		filepath.Join(stageDir, "dist-boe.tar.gz"), target+":/tmp/dist-boe.tar.gz")...); err != nil {
		return failRelease("scp-boe-web", err)
	}

	remoteBOE := fmt.Sprintf(`set -euo pipefail
if [ -f /opt/bytebid/boe/bytebid-api ]; then
  cp -f /opt/bytebid/boe/bytebid-api /opt/bytebid/boe/bytebid-api.bak
fi
cp -f %q /opt/bytebid/boe/bytebid-api.new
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
OPS_CODE=$(curl -s -o /dev/null -w "%%{http_code}" http://127.0.0.1:8000/api/v1/ops/nodes)
echo "BOE_OPS_HTTP=$OPS_CODE"
[ "$OPS_CODE" = "200" ]
`, remoteTmpBin)
	if err := r.runCmd(ctx, stageDir, logBuf, "ssh", append(append([]string{}, sshOpts...), target, remoteBOE)...); err != nil {
		return failRelease("deploy-boe-app", err)
	}

	// Pluggable pre-CN release gate (reserved for future LLM Canary Judge via Prometheus/Loki + Apollo ai.llm)
	if err := r.runPreCNReleaseGate(ctx, job, logf); err != nil {
		return failRelease("pre-cn-gate", err)
	}

	// Stage 3: Deploy CN Prod (:80) reusing the already-uploaded binary on Node 1
	logf("Stage 3/3: Deploying CN Prod (Node 1 :80)")
	r.setStatus(job.SHA, "Release (BOE -> CN)", "pending", "Stage 3/3: Deploying CN Prod & verifying isolation")

	if err := r.runCmd(ctx, stageDir, logBuf, "scp", append(append([]string{}, sshOpts...),
		filepath.Join(stageDir, "dist-prod.tar.gz"), target+":/tmp/dist-prod.tar.gz")...); err != nil {
		return failRelease("scp-cn-web", err)
	}

	remoteCN := fmt.Sprintf(`set -euo pipefail
if [ -f /opt/bytebid/prod/bytebid-api ]; then
  cp -f /opt/bytebid/prod/bytebid-api /opt/bytebid/prod/bytebid-api.bak
fi
cp -f %q /opt/bytebid/prod/bytebid-api.new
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
CN_OPS_CODE=$(curl -s -o /dev/null -w "%%{http_code}" http://127.0.0.1:80/api/v1/ops/nodes)
echo "CN_OPS_HTTP=$CN_OPS_CODE"
[ "$CN_OPS_CODE" = "404" ]
`, remoteTmpBin)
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

// runPreCNReleaseGate is the extension point for future LLM canary judgment between BOE and CN.
func (r *Runner) runPreCNReleaseGate(_ context.Context, _ *Job, _ func(string, ...any)) error {
	return nil
}

func (r *Runner) runCmd(ctx context.Context, dir string, out io.Writer, name string, args ...string) error {
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.Dir = dir
	cmd.Stdout = out
	cmd.Stderr = out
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
