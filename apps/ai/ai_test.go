package ai

import (
	"encoding/json"
	"fmt"
	"testing"

	"kaizengo/internal/domain/acl"
	"kaizengo/internal/domain/appspec"
)

func loadSessionSpec(t *testing.T) appspec.AppSpec {
	t.Helper()
	spec, err := appspec.LoadFile("app.yaml")
	if err != nil {
		t.Fatal(err)
	}
	return spec
}

func TestSessionAppSpec(t *testing.T) {
	spec := loadSessionSpec(t)
	if spec.Name != "ai" || !spec.AutoInstall || spec.EnableSPA {
		t.Fatalf("app manifest = name:%q autoInstall:%v spa:%v", spec.Name, spec.AutoInstall, spec.EnableSPA)
	}
	if len(spec.Models) != 2 {
		t.Fatalf("models = %#v", spec.Models)
	}
	modelBy := map[string]appspec.ModelSpec{}
	for _, model := range spec.Models {
		modelBy[model.Name] = model
	}
	model, ok := modelBy["session"]
	if !ok {
		t.Fatalf("missing session model: %#v", spec.Models)
	}
	fields := map[string]bool{}
	for _, f := range model.Fields {
		fields[f.Name] = true
	}
	for _, want := range []string{"title", "messages", "messageCount"} {
		if !fields[want] {
			t.Fatalf("missing field %q", want)
		}
	}
	if len(model.Context.Disable) != 3 {
		t.Fatalf("expected placement context disabled: %#v", model.Context.Disable)
	}
	memory, ok := modelBy["memory"]
	if !ok {
		t.Fatalf("missing memory model: %#v", spec.Models)
	}
	memoryFields := map[string]bool{}
	for _, f := range memory.Fields {
		memoryFields[f.Name] = true
	}
	for _, want := range []string{"key", "value"} {
		if !memoryFields[want] {
			t.Fatalf("missing memory field %q", want)
		}
	}
	if len(spec.Queries) != 4 || len(spec.Commands) != 6 {
		t.Fatalf("queries=%d commands=%d", len(spec.Queries), len(spec.Commands))
	}
	if spec.Security.Empty() {
		t.Fatal("expected session ACL rules")
	}
}

func TestSessionSecurityACL(t *testing.T) {
	spec := loadSessionSpec(t)
	entries := make([]acl.Entry, 0, len(spec.Security.Entries))
	for i, e := range spec.Security.Entries {
		domainJSON := "[]"
		if e.Domain != nil {
			b, err := json.Marshal(e.Domain)
			if err != nil {
				t.Fatal(err)
			}
			domainJSON = string(b)
		}
		domain, err := acl.ParseDomain(domainJSON)
		if err != nil {
			t.Fatalf("entry %s domain: %v", e.Name, err)
		}
		var fields []string
		if !e.Fields.All {
			fields = e.Fields.Names
		}
		effect := e.Effect
		if effect == "" {
			effect = acl.EffectAllow
		}
		entries = append(entries, acl.Entry{
			ID:       fmt.Sprint(i + 1),
			Effect:   effect,
			Resource: e.Resource,
			Actions:  e.Actions,
			Fields:   fields,
			Domain:   domain,
			Priority: e.Priority,
			Active:   true,
		})
	}

	p := acl.PrincipalContext{UserID: "user-1"}
	const resource = "ai.session"

	read := acl.Evaluate(entries, acl.Check{Resource: resource, Action: acl.ActRead}, p)
	if !read.Allowed {
		t.Fatal("member should be able to list their sessions")
	}
	filter := acl.BuildListFilter(entries, resource, acl.ActRead, p)
	if filter.DenyAll || filter.Unrestricted || len(filter.Allow) != 1 {
		t.Fatalf("expected per-user list filter, got %+v", filter)
	}

	ownRead := acl.Evaluate(entries, acl.Check{
		Resource: resource, Action: acl.ActRead,
		Record: map[string]any{"authorId": "user-1"},
	}, p)
	if !ownRead.Allowed {
		t.Fatal("own session should be readable")
	}
	otherRead := acl.Evaluate(entries, acl.Check{
		Resource: resource, Action: acl.ActRead,
		Record: map[string]any{"authorId": "user-2"},
	}, p)
	if otherRead.Allowed {
		t.Fatal("another user's session must not be readable")
	}
	ownUpdate := acl.Evaluate(entries, acl.Check{
		Resource: resource, Action: acl.ActUpdate,
		Record: map[string]any{"authorId": "user-1"},
	}, p)
	if !ownUpdate.Allowed {
		t.Fatal("own session should be updatable")
	}
	otherUpdate := acl.Evaluate(entries, acl.Check{
		Resource: resource, Action: acl.ActUpdate,
		Record: map[string]any{"authorId": "user-2"},
	}, p)
	if otherUpdate.Allowed {
		t.Fatal("another user's session must not be updatable")
	}
	for _, res := range []string{
		"ai.query.aiSessions",
		"ai.query.aiSession",
		"ai.command.aiCreateSession",
		"ai.command.aiUpdateSession",
		"ai.command.aiDeleteSession",
	} {
		if d := acl.Evaluate(entries, acl.Check{Resource: res, Action: acl.ActRead}, p); !d.Allowed {
			t.Fatalf("%s should be allowed for member", res)
		}
	}
}
