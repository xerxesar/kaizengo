package shell

import (
	"fmt"
	"strings"
	"testing"

	"github.com/graphql-go/graphql/gqlerrors"
	"github.com/jackc/pgx/v5/pgconn"
)

func TestPublicGraphQLErrorSanitizesRawPostgresErrors(t *testing.T) {
	pgErr := &pgconn.PgError{Code: "23503", Message: `insert or update on table "sample_batch_ids_rel" violates foreign key constraint "fk_x"`}
	formatted := gqlerrors.FormatError(pgErr)
	got := publicGraphQLErrorMessage(formatted)
	if strings.Contains(got, "SQLSTATE") || strings.Contains(got, "sample_batch_ids_rel") {
		t.Fatalf("raw postgres details leaked: %s", got)
	}
	if got != "a related record does not exist or is no longer active" {
		t.Fatalf("unexpected message: %s", got)
	}
	if msg := publicGraphQLErrorMessage(gqlerrors.FormatError(errString("domain validation failed"))); msg != "domain validation failed" {
		t.Fatalf("resolver message should pass through: %s", msg)
	}
	wrapped := fmt.Errorf("change 2 (mines.createSample) failed; batch rolled back with no changes applied: %w", &friendlyPGError{})
	if msg := publicGraphQLErrorMessage(gqlerrors.FormatError(wrapped)); msg != wrapped.Error() {
		t.Fatalf("already-friendly error was replaced: %s", msg)
	}
}

type friendlyPGError struct{}

func (e *friendlyPGError) Error() string { return "Sample: field has an invalid value." }
func (e *friendlyPGError) Unwrap() error { return &pgconn.PgError{Code: "23503"} }

type errString string

func (e errString) Error() string { return string(e) }
