package engine

import (
	"errors"
	"strings"
	"testing"

	"kaizengo/internal/domain/appspec"

	"github.com/jackc/pgx/v5/pgconn"
)

func TestFriendlyDBErrorUniqueFieldValue(t *testing.T) {
	model := appspec.ModelSpec{
		Name: "borehole",
		Fields: []appspec.FieldSpec{
			{Name: "holeNumber", Type: "string", Unique: true},
		},
	}
	err := friendlyDBError(&pgconn.PgError{
		Code:           "23505",
		ConstraintName: "uidx_boreholes_hole_number",
	}, model, map[string]any{"holeNumber": "BH-001"})
	if err == nil {
		t.Fatal("expected error")
	}
	got := err.Error()
	if got != `Borehole: hole number "BH-001" is already in use.` {
		t.Fatalf("unexpected message: %s", got)
	}
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "23505" {
		t.Fatalf("original postgres error should stay discoverable: %v", err)
	}
}

func TestFriendlyDBErrorUniqueStaleColumn(t *testing.T) {
	model := appspec.ModelSpec{
		Name: "borehole",
		Fields: []appspec.FieldSpec{
			{Name: "name", Type: "code", Unique: true},
		},
	}
	err := friendlyDBError(&pgconn.PgError{
		Code:           "23505",
		ConstraintName: "uidx_boreholes_code",
	}, model, map[string]any{"name": "BH0002"})
	if err == nil {
		t.Fatal("expected error")
	}
	got := err.Error()
	want := "Borehole: unique constraint uidx_boreholes_code rejected the record; it does not match a current model field."
	if got != want {
		t.Fatalf("unexpected message: %s", got)
	}
	if strings.Contains(got, "SQLSTATE") || strings.Contains(got, "violates") {
		t.Fatalf("message should not expose raw SQL: %s", got)
	}
}

func TestFriendlyDBErrorLegacyHoleNumberDoesNotLookLikeCurrentField(t *testing.T) {
	model := appspec.ModelSpec{
		Name: "borehole",
		Fields: []appspec.FieldSpec{
			{Name: "code", Type: "code", Unique: true},
			{Name: "name", Type: "code", Unique: true},
		},
	}
	err := friendlyDBError(&pgconn.PgError{
		Code:           "23505",
		ConstraintName: "uidx_boreholes_hole_number",
	}, model, nil)
	if err == nil {
		t.Fatal("expected error")
	}
	got := err.Error()
	if !strings.Contains(got, "uidx_boreholes_hole_number") || strings.Contains(got, "this hole number") {
		t.Fatalf("legacy constraint was misidentified: %s", got)
	}
}

func TestFriendlyDBErrorForeignKeyAndNotNull(t *testing.T) {
	model := appspec.ModelSpec{
		Name: "borehole",
		Fields: []appspec.FieldSpec{
			{Name: "surveyId", Type: "many2one", Relation: "survey"},
			{Name: "holeNumber", Type: "string", Required: true},
		},
	}
	err := friendlyDBError(&pgconn.PgError{Code: "23503", ColumnName: "survey_id"}, model, nil)
	if err == nil || err.Error() != "Borehole: related record for survey id does not exist or is still in use." {
		t.Fatalf("unexpected foreign key message: %v", err)
	}
	err = friendlyDBError(&pgconn.PgError{Code: "23502", ColumnName: "hole_number"}, model, nil)
	if err == nil || err.Error() != "Borehole: hole number is required." {
		t.Fatalf("unexpected not-null message: %v", err)
	}
}

func TestFriendlyDBErrorJunctionForeignKey(t *testing.T) {
	model := appspec.ModelSpec{
		Name: "log",
		Fields: []appspec.FieldSpec{
			{Name: "alterationIds", Type: "many2many", Relation: "alteration"},
		},
	}
	err := friendlyDBError(&pgconn.PgError{
		Code:           "23503",
		ConstraintName: "fk_log_alteration_ids_rel_right_id",
	}, model, nil)
	if err == nil {
		t.Fatal("expected error")
	}
	got := err.Error()
	if got != "Log: alteration ids references a record that does not exist or is inactive." {
		t.Fatalf("unexpected message: %s", got)
	}
	if strings.Contains(got, "SQLSTATE") || strings.Contains(got, "violates") {
		t.Fatalf("message should not expose raw SQL: %s", got)
	}
}

func TestFriendlyDBErrorUnknownCodeDoesNotLeakSQL(t *testing.T) {
	model := appspec.ModelSpec{Name: "borehole"}
	err := friendlyDBError(&pgconn.PgError{Code: "XX000", Message: "raw detail"}, model, nil)
	if err == nil {
		t.Fatal("expected error")
	}
	if got := err.Error(); strings.Contains(got, "raw detail") || strings.Contains(got, "database rejected the change:") {
		t.Fatalf("message should not leak raw database error: %s", got)
	}
}
