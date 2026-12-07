package app

import (
	"os"
	"strings"
	"time"
)

const (
	ListenAddress            = "0.0.0.0:8500"
	DatabasePath             = "./data/account-hub.db"
	AdminUsername            = "admin"
	DisplayTimezone          = "Asia/Shanghai"
	AdminSessionTTL          = 24 * time.Hour
	UpstreamRequestTimeout   = 30 * time.Second
	UpstreamRetryCount       = 2
	RefreshWorkerConcurrency = 1
	JobScanInterval          = 5 * time.Second
)

type Config struct {
	ListenAddress            string
	DatabasePath             string
	AdminUsername            string
	DisplayTimezone          string
	AdminSessionTTL          time.Duration
	UpstreamRequestTimeout   time.Duration
	UpstreamRetryCount       int
	RefreshWorkerConcurrency int
	JobScanInterval          time.Duration
	TrustedProxies           []string
}

func LoadConfig() Config {
	return Config{
		ListenAddress:            ListenAddress,
		DatabasePath:             DatabasePath,
		AdminUsername:            AdminUsername,
		DisplayTimezone:          DisplayTimezone,
		AdminSessionTTL:          AdminSessionTTL,
		UpstreamRequestTimeout:   UpstreamRequestTimeout,
		UpstreamRetryCount:       UpstreamRetryCount,
		RefreshWorkerConcurrency: RefreshWorkerConcurrency,
		JobScanInterval:          JobScanInterval,
		TrustedProxies:           parseCSVEnv("TRUSTED_PROXIES"),
	}
}

func parseCSVEnv(name string) []string {
	raw := strings.TrimSpace(os.Getenv(name))
	if raw == "" {
		return nil
	}
	var values []string
	for _, part := range strings.Split(raw, ",") {
		if trimmed := strings.TrimSpace(part); trimmed != "" {
			values = append(values, trimmed)
		}
	}
	return values
}
