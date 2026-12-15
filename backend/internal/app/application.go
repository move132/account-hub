package app

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"account-hub/internal/apikey"
	"account-hub/internal/audit"
	"account-hub/internal/auth"
	"account-hub/internal/dreamina"
	"account-hub/internal/idempotency"
	"account-hub/internal/job"
	"account-hub/internal/notify"
	"account-hub/internal/overview"
	"account-hub/internal/runtimelog"
	"account-hub/internal/scheduler"
	"account-hub/internal/settings"
	"account-hub/internal/storage"
	"account-hub/internal/token"
	"account-hub/pkg/chatgpt"
	dreaminasdk "account-hub/pkg/dreamina"
	"account-hub/pkg/httpserver"
	"account-hub/pkg/logging"
	"account-hub/pkg/upstream"
)

type Application struct {
	config        Config
	logger        *slog.Logger
	runtimeLogs   *logging.Buffer
	db            *sql.DB
	server        *http.Server
	cancel        context.CancelFunc
	notifications *notify.Dispatcher
	jobs          *job.Manager
	scheduler     *scheduler.Scheduler
	workers       sync.WaitGroup
	upstreams     []*upstream.Client
	maintenance   func(context.Context) error
	lifecycleMu   sync.Mutex
	started       bool
	stopping      bool
	backgroundErr error
	runErrors     chan error
	shutdownOnce  sync.Once
	shutdownDone  chan struct{}
	shutdownErr   error
}

func New(ctx context.Context, config Config, logger *slog.Logger) (*Application, error) {
	runtimeLogs := logging.NewBuffer()
	logger = logging.WithBuffer(logger, runtimeLogs)
	db, err := storage.Open(ctx, config.DatabasePath)
	if err != nil {
		return nil, err
	}
	settingRepository := settings.NewRepository(db)
	if err := settingRepository.EnsureDefaults(ctx); err != nil {
		db.Close()
		return nil, err
	}
	auditRepository := audit.NewRepository(db).WithLogger(logger.With("component", "audit"))
	apiKeyService := apikey.NewService(apikey.NewRepository(db).WithAudit(auditRepository))
	authRepository := auth.NewRepository(db).WithLogger(logger.With("component", "auth")).WithAudit(auditRepository)
	initialAdminPassword, err := auth.Bootstrap(ctx, authRepository, config.AdminUsername)
	if err != nil {
		db.Close()
		return nil, err
	}
	if initialAdminPassword != "" {
		logger.Info("generated initial admin password", "username", config.AdminUsername, "password", initialAdminPassword)
	}
	authService := auth.NewService(authRepository, config.AdminSessionTTL)
	authHandler, err := auth.NewHandler(authService, auditRepository).WithTrustedProxies(config.TrustedProxies)
	if err != nil {
		db.Close()
		return nil, err
	}
	apiKeyMiddleware := apikey.NewMiddleware(apiKeyService)

	upstreamClient := upstream.NewClient(settingRepository, config.UpstreamRequestTimeout, config.UpstreamRetryCount).WithLogger(logger.With("component", "upstream"))
	tokenUpstreamClient := upstream.NewBrowserClient(settingRepository, config.UpstreamRequestTimeout, config.UpstreamRetryCount).WithLogger(logger.With("component", "token_upstream"))
	tokenRepository := token.NewRepository(db)
	tokenClient := chatgpt.NewClient(tokenUpstreamClient)
	tokenService := token.NewService(tokenRepository, tokenClient, settingRepository).WithLogger(logger.With("component", "token_service"))
	tokenContentService := token.NewContentService(tokenRepository, tokenClient)
	tokenContentHandler := token.NewContentHandlerWithService(tokenContentService, auditRepository)
	dreaminaRepository := dreamina.NewRepository(db)
	dreaminaService := dreamina.NewService(dreaminaRepository, dreaminasdk.NewClient(upstreamClient, config.DisplayTimezone), settingRepository).WithLogger(logger.With("component", "dreamina_service"))

	notifyLogger := logger.With("component", "notify")
	wecomNotifier := notify.NewWeComClient(15*time.Second, config.DisplayTimezone, notifyLogger)
	notifications := setupFailureNotifications(wecomNotifier, settingRepository, tokenService, dreaminaService, notifyLogger)
	jobManager := job.NewManager(db, logger)
	registerExecutors(jobManager, settingRepository, tokenService, dreaminaService)
	tokenHandler := token.NewHandler(tokenService, auditRepository, jobManager)
	dreaminaHandler := dreamina.NewHandler(dreaminaService, auditRepository, jobManager)
	jobHandler := job.NewHandler(jobManager, auditRepository).
		WithTargetResolver("token", func(ctx context.Context, ids []string) ([]job.Target, error) {
			labels, err := tokenService.TargetLabels(ctx, ids)
			if err != nil {
				return nil, err
			}
			return targetsFromLabels(ids, labels)
		}).
		WithTargetResolver("dreamina", func(ctx context.Context, ids []string) ([]job.Target, error) {
			labels, err := dreaminaService.TargetLabels(ctx, ids)
			if err != nil {
				return nil, err
			}
			return targetsFromLabels(ids, labels)
		})
	jobScheduler := scheduler.New(jobManager, logger,
		scheduler.Schedule{TargetKind: "token", Source: tokenService, Policy: func(ctx context.Context) (bool, int, error) {
			snapshot, err := settingRepository.Snapshot(ctx)
			return snapshot.Token.Enabled, snapshot.Token.BatchSize, err
		}},
		scheduler.Schedule{TargetKind: "dreamina", Source: dreaminaService, Policy: func(ctx context.Context) (bool, int, error) {
			snapshot, err := settingRepository.Snapshot(ctx)
			return snapshot.Dreamina.Enabled, snapshot.Dreamina.BatchSize, err
		}},
	)
	proxyProber := upstream.NewProxyProber(10*time.Second, logger.With("component", "proxy_probe"))
	settingService := settings.NewService(settingRepository, refreshScheduleEffect(tokenRepository, dreaminaRepository)).WithAudit(auditRepository)
	settingHandler := settings.NewHandler(settingService, settings.NewMaintenance(db).WithAudit(auditRepository)).
		WithAPIKeys(apiKeyService).
		WithWeComTester(wecomNotifier, auditRepository).
		WithProxyTester(proxyProber, auditRepository)
	auditHandler := audit.NewHandler(auditRepository)
	runtimeLogHandler := runtimelog.NewHandler(runtimeLogs, authRepository)
	idempotencyStore := idempotency.NewStore(db)

	application := &Application{
		config: config, logger: logger, runtimeLogs: runtimeLogs,
		db: db, jobs: jobManager, scheduler: jobScheduler,
		notifications: notifications,
		upstreams:     []*upstream.Client{upstreamClient, tokenUpstreamClient},
		runErrors:     make(chan error, 1), shutdownDone: make(chan struct{}),
		maintenance: func(ctx context.Context) error {
			sessionErr := authRepository.DeleteExpiredSessions(ctx)
			deleted, keyErr := idempotencyStore.PruneExpired(ctx)
			if deleted > 0 {
				logger.Info("expired idempotency records removed", "count", deleted)
			}
			return errors.Join(sessionErr, keyErr)
		},
	}
	handlers := routeHandlers{
		auth: authHandler, apiKeys: apiKeyMiddleware, idempotency: idempotency.New(db),
		tokens: tokenHandler, tokenContent: tokenContentHandler, dreamina: dreaminaHandler,
		jobs: jobHandler, overview: overview.NewHandler(db), settings: settingHandler,
		audit: auditHandler, runtimeLogs: runtimeLogHandler,
	}

	application.server = &http.Server{
		Addr: config.ListenAddress, Handler: httpserver.Middleware(logger, handlers.mux(application.ready)),
		ReadHeaderTimeout: 10 * time.Second, ReadTimeout: 35 * time.Second, WriteTimeout: 90 * time.Second, IdleTimeout: 60 * time.Second,
	}
	return application, nil
}

func refreshScheduleEffect(tokenRepository *token.Repository, dreaminaRepository *dreamina.Repository) settings.ChangeEffect {
	return func(ctx context.Context, db storage.DBTX, change settings.Change) error {
		if change.After.Token.Enabled && (change.Keys["token_refresh_interval_hours"] || change.Keys["token_auto_refresh_enabled"]) {
			if err := tokenRepository.Reschedule(ctx, db, change.After.Token.Interval.Milliseconds()); err != nil {
				return err
			}
		}
		if change.After.Dreamina.Enabled && (change.Keys["dreamina_refresh_interval_days"] || change.Keys["dreamina_auto_refresh_enabled"]) {
			if err := dreaminaRepository.Reschedule(ctx, db, change.After.Dreamina.Interval.Milliseconds()); err != nil {
				return err
			}
		}
		return nil
	}
}
