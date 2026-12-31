package shell

import (
	"strings"
	"testing"
)

func TestLineNeedsApproval(t *testing.T) {
	cases := []struct {
		line string
		want bool
	}{
		{"", false},
		{"help", false},
		{"apps", false},
		{"whoami", false},
		{"ls crm", false},
		{"describe crm.leads", false},
		{"query crm.leads q=acme", false},
		{"export crm.leads", false},
		{"open crm.leads id=1", false},
		{"plugins", false},
		{"man query", false},
		{"run crm.updateLead id=1 stage=won", true},
		{`batch '[{"field":"procure.submitRequest"}]'`, true},
		{"gql query { me { email } }", false},
		{"gql { me { email } }", false},
		{`gql "query Leads { leads { id } }"`, false},
		{"gql mutation { crmUpdateLead(id: \"1\") { id } }", true},
		{"app", false},
		{"app list", false},
		{"app install mines", true},
		{"app upgrade mines", true},
		{"workflow", false},
		{"workflow runs", false},
		{"workflow show run-1", false},
		{"workflow notifications", false},
		{"workflow approve run-1 approved", true},
		{"workflow dismiss run-1", true},
		{"job", false},
		{"job runs", false},
		{"job show run-1", false},
		{"job run mines.sync", true},
		{"domain", false},
		{"domain list", false},
		{"domain show crm", false},
		{"domain summary crm", false},
		{"domain show-view crm leads", false},
		{"domain show-component crm card", false},
		{"domain show-components crm", false},
		{"domain history crm", false},
		{"domain diff crm", false},
		{"domain export crm", false},
		{"domain apply --dry-run <<EOF\nname: mines\nEOF", false},
		{"domain add-component crm card --dry-run", false},
		{"domain apply crm <<EOF", true},
		{"domain set-view crm x", true},
		{"domain add-component crm card <<EOF", true},
		{"domain revert crm 2", true},
		{"domain import <<EOF", true},
		{"domain unknown crm", true},
		{"unknown-command foo", true},
		{`query demo.a q="unterminated`, true},
	}

	for _, tc := range cases {
		if got := LineNeedsApproval(tc.line); got != tc.want {
			t.Errorf("LineNeedsApproval(%q) = %v, want %v", tc.line, got, tc.want)
		}
	}
}

func TestCheckLineSuggestsKnownCommands(t *testing.T) {
	if err := CheckLine("query demo.items"); err != nil {
		t.Fatalf("known command errored: %v", err)
	}
	err := CheckLine("qurey demo.items")
	if err == nil {
		t.Fatal("typo should fail")
	}
	if !strings.Contains(err.Error(), `did you mean "query"`) || !strings.Contains(err.Error(), "knowledge_search") {
		t.Fatalf("error missing suggestion or tool hint: %v", err)
	}
	err = CheckLine("knowledge_placeholder")
	if err == nil || !strings.Contains(err.Error(), "knowledge_search") {
		t.Fatalf("unknown route hint missing: %v", err)
	}
	if _, err := split("query demo q=\"unterminated"); err == nil {
		t.Fatal("expected quote parse failure")
	}
	if err := CheckLine("query demo q=\"unterminated"); err == nil {
		t.Fatal("malformed quote line should fail validation")
	}
}
