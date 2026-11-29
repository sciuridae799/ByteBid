package config

import (
	"fmt"
	"os"
	"strconv"
	"strings"

	"gopkg.in/yaml.v3"
)

type Config struct {
	Env           string `yaml:"env"`             // prod | boe
	AutoSeed      bool   `yaml:"auto_seed"`       // true for boe, false for prod
	LabTargetBase string `yaml:"lab_target_base"` // e.g. http://118.145.147.65 or http://118.145.147.65:8000

	Server struct {
		Host        string `yaml:"host"`
		Port        int    `yaml:"port"`
		ExitWaitSec int    `yaml:"exit_wait_sec"`
	} `yaml:"server"`

	Log struct {
		File  string `yaml:"file"`
		Level string `yaml:"level"`
	} `yaml:"log"`

	JWT struct {
		Secret      string `yaml:"secret"`
		ExpireHours int    `yaml:"expire_hours"`
	} `yaml:"jwt"`

	MySQL struct {
		Host               string `yaml:"host"`
		Port               int    `yaml:"port"`
		Database           string `yaml:"database"`
		User               string `yaml:"user"`
		Password           string `yaml:"password"`
		MaxOpenConns       int    `yaml:"max_open_conns"`
		MaxIdleConns       int    `yaml:"max_idle_conns"`
		ConnMaxLifetimeMin int    `yaml:"conn_max_lifetime_min"`
	} `yaml:"mysql"`

	Redis struct {
		Host      string `yaml:"host"`
		Port      int    `yaml:"port"`
		Password  string `yaml:"password"`
		DB        int    `yaml:"db"`
		PoolSize  int    `yaml:"pool_size"`
		KeyPrefix string `yaml:"key_prefix"`
	} `yaml:"redis"`
}

func Load(path string) (*Config, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("read config %s: %w", path, err)
	}
	var cfg Config
	if err := yaml.Unmarshal(raw, &cfg); err != nil {
		return nil, fmt.Errorf("parse config yaml: %w", err)
	}

	if cfg.Env == "" {
		cfg.Env = "prod"
	}
	if cfg.JWT.ExpireHours <= 0 {
		cfg.JWT.ExpireHours = 24
	}
	if cfg.LabTargetBase == "" {
		if cfg.Env == "boe" {
			cfg.LabTargetBase = "http://118.145.147.65:8000"
		} else {
			cfg.LabTargetBase = "http://118.145.147.65"
		}
	}

	// Environment variable overrides
	overrideStr(&cfg.Env, "BYTEBID_ENV")
	overrideStr(&cfg.MySQL.Host, "MYSQL_HOST")
	overrideInt(&cfg.MySQL.Port, "MYSQL_PORT")
	overrideStr(&cfg.MySQL.Database, "MYSQL_DATABASE")
	overrideStr(&cfg.MySQL.User, "MYSQL_USER")
	overrideStr(&cfg.MySQL.Password, "MYSQL_PASSWORD")

	overrideStr(&cfg.Redis.Host, "REDIS_HOST")
	overrideInt(&cfg.Redis.Port, "REDIS_PORT")
	overrideStr(&cfg.Redis.Password, "REDIS_PASSWORD")
	overrideInt(&cfg.Redis.DB, "REDIS_DB")
	overrideStr(&cfg.Redis.KeyPrefix, "REDIS_KEY_PREFIX")

	overrideStr(&cfg.JWT.Secret, "JWT_SECRET")
	overrideStr(&cfg.Log.File, "BYTEBID_LOG_FILE")

	if cfg.Redis.KeyPrefix == "" {
		cfg.Redis.KeyPrefix = strings.ToLower(cfg.Env) + ":"
	}
	return &cfg, nil
}

func (c *Config) ListenAddr() string {
	return fmt.Sprintf("%s:%d", c.Server.Host, c.Server.Port)
}

func (c *Config) MySQLDSN() string {
	return fmt.Sprintf(
		"%s:%s@tcp(%s:%d)/%s?charset=utf8mb4&parseTime=True&loc=Local&timeout=5s",
		c.MySQL.User, c.MySQL.Password, c.MySQL.Host, c.MySQL.Port, c.MySQL.Database,
	)
}

func (c *Config) RedisAddr() string {
	return fmt.Sprintf("%s:%d", c.Redis.Host, c.Redis.Port)
}

func overrideStr(dst *string, key string) {
	if v := os.Getenv(key); v != "" {
		*dst = v
	}
}

func overrideInt(dst *int, key string) {
	if v := os.Getenv(key); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			*dst = n
		}
	}
}
