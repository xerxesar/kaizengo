package engine

import (
	"context"
	"fmt"
	"strings"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/platform/sequence"
)

func (s *modelService) assignCodeFields(ctx context.Context, orgID string, in map[string]any) error {
	for _, f := range s.model.Fields {
		if f.CanonicalType() != appspec.TypeCode {
			continue
		}
		if v, ok := in[f.Name]; ok {
			if s := strings.TrimSpace(fmt.Sprint(v)); s != "" && s != "<nil>" {
				continue
			}
		}
		key := strings.TrimSpace(f.Sequence)
		if key == "" {
			key = s.spec.Name + "." + s.model.Name
			if f.Name != "code" {
				key += "." + f.Name
			}
		}
		padding := f.Padding
		code, err := sequence.Next(ctx, s.pool, orgID, key, f.Prefix, padding)
		if err != nil {
			return err
		}
		in[f.Name] = code
	}
	return nil
}