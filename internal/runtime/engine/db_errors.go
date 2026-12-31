package engine

import (
	"errors"
	"fmt"
	"log/slog"
	"strings"

	"kaizengo/internal/domain/appspec"

	"github.com/jackc/pgx/v5/pgconn"
)

// dbUserError keeps the original driver error available through errors.As/Unwrap
// while presenting a short, user-facing message to GraphQL clients.
type dbUserError struct {
	message string
	err     error
}

func (e *dbUserError) Error() string { return e.message }
func (e *dbUserError) Unwrap() error { return e.err }

// friendlyDBError translates common Postgres errors into messages suitable for
// API/UI display, using the field names and labels of the current model.
func friendlyDBError(err error, model appspec.ModelSpec, values map[string]any) error {
	if err == nil {
		return nil
	}
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) {
		return err
	}
	modelName := humanizeIdentifier(model.Name)
	var message string
	switch pgErr.Code {
	case "23505": // unique_violation
		message = uniqueErrorMessage(modelName, model, pgErr, values)
	case "23503": // foreign_key_violation
		if field, ok := fieldForColumn(model, pgErr.ColumnName); ok {
			message = fmt.Sprintf("%s: related record for %s does not exist or is still in use.", modelName, fieldLabel(field.Name))
		} else if field, ok := junctionFieldForConstraint(model, pgErr.ConstraintName); ok {
			message = fmt.Sprintf("%s: %s references a record that does not exist or is inactive.", modelName, fieldLabel(field.Name))
		} else {
			message = fmt.Sprintf("%s: a related record does not exist or is still in use.", modelName)
		}
	case "23502": // not_null_violation
		if field, ok := fieldForColumn(model, pgErr.ColumnName); ok {
			message = fmt.Sprintf("%s: %s is required.", modelName, fieldLabel(field.Name))
		} else {
			message = fmt.Sprintf("%s: a required value is missing.", modelName)
		}
	case "23514": // check_violation
		if field, ok := fieldForColumn(model, pgErr.ColumnName); ok {
			message = fmt.Sprintf("%s: %s has an invalid value.", modelName, fieldLabel(field.Name))
		} else {
			message = fmt.Sprintf("%s: an invalid value was rejected.", modelName)
		}
	case "22P02", "22003": // invalid_text_representation, numeric_value_out_of_range
		if field, ok := fieldForColumn(model, pgErr.ColumnName); ok {
			message = fmt.Sprintf("%s: %s has an invalid value.", modelName, fieldLabel(field.Name))
		} else {
			message = fmt.Sprintf("%s: one of the values has an invalid format.", modelName)
		}
	case "22001": // string_data_right_truncation
		if field, ok := fieldForColumn(model, pgErr.ColumnName); ok {
			message = fmt.Sprintf("%s: %s is too long.", modelName, fieldLabel(field.Name))
		} else {
			message = fmt.Sprintf("%s: one of the values is too long.", modelName)
		}
	case "40001", "40P01": // serialization_failure, deadlock_detected
		message = fmt.Sprintf("%s: the record was changed by another request; please try again.", modelName)
	case "42501": // insufficient_privilege
		message = fmt.Sprintf("%s: you do not have permission to make this change.", modelName)
	default:
		message = fmt.Sprintf("%s: the database rejected the change.", modelName)
		slog.Error("database rejected write",
			"model", model.Name, "code", pgErr.Code, "table", pgErr.TableName,
			"column", pgErr.ColumnName, "constraint", pgErr.ConstraintName,
			"message", pgErr.Message)
	}
	return &dbUserError{message: message, err: err}
}

func uniqueErrorMessage(modelName string, model appspec.ModelSpec, pgErr *pgconn.PgError, values map[string]any) string {
	fields := uniqueConflictFields(model, pgErr.ConstraintName)
	if len(fields) == 0 {
		if strings.TrimSpace(pgErr.ConstraintName) != "" {
			return fmt.Sprintf("%s: unique constraint %s rejected the record; it does not match a current model field.", modelName, pgErr.ConstraintName)
		}
		return fmt.Sprintf("%s: a record with these values already exists.", modelName)
	}
	labels := make([]string, len(fields))
	for i, field := range fields {
		labels[i] = fieldLabel(field)
	}
	if len(fields) == 1 {
		if value, ok := valueForField(values, fields[0]); ok {
			return fmt.Sprintf("%s: %s %q is already in use.", modelName, labels[0], value)
		}
		return fmt.Sprintf("%s: a record with this %s already exists.", modelName, labels[0])
	}
	if values, ok := valuesForFields(values, fields); ok {
		return fmt.Sprintf("%s: %s (%s) are already in use together.", modelName, strings.Join(labels, " + "), values)
	}
	return fmt.Sprintf("%s: a record with the same %s already exists.", modelName, strings.Join(labels, " + "))
}

// uniqueConflictFields maps an index/constraint name back to model field names.
func uniqueConflictFields(model appspec.ModelSpec, constraint string) []string {
	name := strings.TrimSpace(constraint)
	if name == "" {
		return nil
	}
	table := modelTable(model)
	for _, field := range model.Fields {
		if !field.Unique || !field.Column() {
			continue
		}
		col := colName(field.Name)
		if name == trimIdent("uidx_"+table+"_"+col) {
			return []string{field.Name}
		}
	}
	for _, index := range model.Indexes {
		if !index.Unique || (index.Name != "" && index.Name != name) {
			continue
		}
		if index.Name == "" {
			generated := trimIdent("idx_" + model.Name + "_" + strings.Join(index.Fields, "_"))
			if generated != name {
				continue
			}
		}
		if len(index.Fields) > 0 {
			return append([]string(nil), index.Fields...)
		}
	}
	// Fall back to the engine's naming convention only when the column still
	// exists in the current model. Stale columns must remain visible as legacy
	// constraint errors rather than being presented as active business fields.
	trimmed := strings.TrimPrefix(name, "uidx_")
	trimmed = strings.TrimPrefix(trimmed, table+"_")
	if trimmed == "" || trimmed == name {
		return nil
	}
	if field, ok := fieldForColumn(model, trimmed); ok {
		return []string{field.Name}
	}
	return nil
}

// junctionFieldForConstraint maps a many2many junction foreign key back to its
// many2many field (constraints are named fk_<junction>_left_id/right_id).
func junctionFieldForConstraint(model appspec.ModelSpec, constraint string) (appspec.FieldSpec, bool) {
	name := strings.TrimSpace(constraint)
	if name == "" {
		return appspec.FieldSpec{}, false
	}
	for _, field := range model.Fields {
		if field.CanonicalType() != appspec.TypeMany2Many {
			continue
		}
		jt := junctionTable(model.Name, field.Name)
		if name == trimIdent("fk_"+jt+"_right_id") || name == trimIdent("fk_"+jt+"_left_id") {
			return field, true
		}
	}
	return appspec.FieldSpec{}, false
}

func fieldForColumn(model appspec.ModelSpec, column string) (appspec.FieldSpec, bool) {
	column = strings.TrimSpace(column)
	if column == "" {
		return appspec.FieldSpec{}, false
	}
	for _, field := range model.Fields {
		if colName(field.Name) == column || field.Name == column {
			return field, true
		}
	}
	return appspec.FieldSpec{}, false
}

func valueForField(values map[string]any, field string) (string, bool) {
	if len(values) == 0 || field == "" {
		return "", false
	}
	raw, ok := values[field]
	if !ok {
		raw, ok = values[colName(field)]
	}
	if !ok {
		return "", false
	}
	return displayValue(raw)
}

func valuesForFields(values map[string]any, fields []string) (string, bool) {
	parts := make([]string, 0, len(fields))
	for _, field := range fields {
		value, ok := valueForField(values, field)
		if !ok {
			return "", false
		}
		parts = append(parts, value)
	}
	return strings.Join(parts, ", "), len(parts) > 0
}

func displayValue(raw any) (string, bool) {
	switch v := raw.(type) {
	case nil:
		return "", false
	case string:
		value := strings.TrimSpace(v)
		return value, value != ""
	case []string:
		if len(v) == 0 {
			return "", false
		}
		return strings.Join(v, ", "), true
	case []any:
		parts := make([]string, 0, len(v))
		for _, item := range v {
			if s, ok := displayValue(item); ok {
				parts = append(parts, s)
			}
		}
		if len(parts) == 0 {
			return "", false
		}
		return strings.Join(parts, ", "), true
	default:
		value := strings.TrimSpace(fmt.Sprint(v))
		if value == "" || value == "<nil>" {
			return "", false
		}
		return value, true
	}
}

func humanizeIdentifier(name string) string {
	words := strings.Fields(strings.ReplaceAll(strings.TrimSpace(name), "_", " "))
	if len(words) == 0 {
		return "Record"
	}
	joined := strings.Join(words, " ")
	return strings.ToUpper(joined[:1]) + joined[1:]
}

func fieldLabel(name string) string {
	var b strings.Builder
	for i, r := range strings.TrimSpace(name) {
		if r == '_' {
			if b.Len() > 0 {
				b.WriteByte(' ')
			}
			continue
		}
		if r >= 'A' && r <= 'Z' {
			if i > 0 && b.Len() > 0 && !strings.HasSuffix(b.String(), " ") {
				b.WriteByte(' ')
			}
			b.WriteRune(r + ('a' - 'A'))
			continue
		}
		b.WriteRune(r)
	}
	label := strings.Join(strings.Fields(b.String()), " ")
	if label == "" {
		return "value"
	}
	return label
}
