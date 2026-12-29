package storage

import (
	pstorage "kaizengo/internal/platform/storage"
	"kaizengo/internal/platform/storage/s3"
)

// ReloadConfig re-reads the persisted/environment storage settings and swaps
// the S3 backend in place. Used by Settings → Storage for live updates.
func (s *Service) ReloadConfig() error {
	cfg := pstorage.LoadConfig()
	var backend pstorage.Backend
	if cfg.Configured() {
		client, err := s3.New(cfg)
		if err != nil {
			return err
		}
		backend = client
	}
	s.cfgMu.Lock()
	s.cfg = cfg
	s.backend = backend
	s.cfgMu.Unlock()

	s.bucketMu.Lock()
	s.buckets = map[string]bool{}
	s.bucketMu.Unlock()
	return nil
}
