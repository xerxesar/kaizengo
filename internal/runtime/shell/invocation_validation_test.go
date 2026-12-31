package shell

import (
	"context"
	"strings"
	"testing"
)

type validationExecutor struct {
	t       *testing.T
	queries int
}

func (e *validationExecutor) Exec(_ context.Context, query string, _ map[string]any) (map[string]any, error) {
	if strings.HasPrefix(strings.TrimSpace(query), "mutation") {
		e.t.Fatal("validation executed a mutation")
	}
	e.queries++
	return map[string]any{"platformCatalog": []operation{addLead}}, nil
}

func TestValidateInvocationChecksArgumentsWithoutExecuting(t *testing.T) {
	ex := &validationExecutor{t: t}
	err := ValidateInvocation(context.Background(), ex, "run crm.addLead title=Test projectId=1")
	if err == nil || !strings.Contains(err.Error(), `unknown arg "projectId"`) {
		t.Fatalf("validation error = %v", err)
	}

	if err := ValidateInvocation(context.Background(), ex, "run crm.addLead title=Test"); err != nil {
		t.Fatalf("valid invocation rejected: %v", err)
	}
	if ex.queries != 2 {
		t.Fatalf("catalog queries = %d, want 2", ex.queries)
	}
}
