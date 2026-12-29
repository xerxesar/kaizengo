package shell

import (
	"fmt"
	"sort"
	"strings"
)

// ManualPage is one exported CLI manual entry for documentation/search indexing.
type ManualPage struct {
	Topic string
	Body  string
}

// ManualPages returns all manual entries sorted by topic.
func ManualPages() []ManualPage {
	topics := make([]string, 0, len(manPages))
	for topic := range manPages {
		topics = append(topics, topic)
	}
	sort.Strings(topics)
	out := make([]ManualPage, 0, len(topics))
	for _, topic := range topics {
		out = append(out, ManualPage{Topic: topic, Body: manPages[topic]})
	}
	return out
}

func cmdMan(_ *session, args []string) (string, any, error) {
	if len(args) == 0 {
		return "", nil, fmt.Errorf("usage: man <command> [sub]\nTry: man help | man domain | man domain set-view")
	}
	topic := strings.Join(args, " ")
	if page, ok := manPages[topic]; ok {
		return page, nil, nil
	}
	if page, ok := manPages[args[0]]; ok && len(args) == 1 {
		return page, nil, nil
	}
	if c, ok := commands[args[0]]; ok && len(args) == 1 {
		return fmt.Sprintf("SYNOPSIS\n  %s\n\nDESCRIPTION\n  %s\n\nSee also: man %s (if documented), help %s", c.usage, c.summary, args[0], args[0]), nil, nil
	}
	return "", nil, fmt.Errorf("no manual entry for %q (try man help)", topic)
}

var manPages = map[string]string{
	"help": `SYNOPSIS
  help [command]

DESCRIPTION
  Lists runtime CLI commands in groups, or prints one command's usage line.
  For longer docs use man <command>.

EXAMPLES
  help
  help domain
  man domain set-view`,

	"job": `SYNOPSIS
  job runs
  job show <id>
  job run <app.name>

DESCRIPTION
  Lists job occurrences, shows one, or runs a job now as the signed-in user.
  A manual run does not move the schedule. A missed schedule is a failed run
  whose error is: job failed to start on time, you can run it manually now.

EXAMPLES
  job runs
  job show 6f0e
  job run procure.nudgePending`,

	"workflow": `SYNOPSIS
  workflow runs
  workflow show <id>
  workflow notifications
  workflow approve <runId> <approved|rejected>
  workflow dismiss <runId>

DESCRIPTION
  Inspects durable workflow runs and acks a waiting approval.
  A failed step stays failed, notifies, and does not run later steps.
  Submit a purchase request with run procure.submitRequest, then approve the run here.

EXAMPLES
  workflow runs
  workflow show 6f0e
  workflow approve 6f0e approved`,

	"man": `SYNOPSIS
  man <command> [domain-sub]

DESCRIPTION
  Prints a short manual page for a shell command or domain subcommand.

EXAMPLES
  man domain
  man domain set-view
  man query`,

	"batch": `SYNOPSIS
  batch <changes-json>
  batch <<EOF … EOF

DESCRIPTION
  Runs command mutations atomically in one PostgreSQL transaction, like an
  atomic form save in the web UI. The payload is a JSON array of changes:
    {"key": "optional result key", "field": "app.command", "args": {...}}
  field names are the app.command operations from ls/describe. args is an
  object or JSON string; omit it for {}. Reference an earlier change's result
  with {"$ref":"key.id"} so parent and child records commit together.
  Any failure rolls back the whole batch. All changes require ACL approval.

EXAMPLES
  batch '[{"key":"parent","field":"procure.submitRequest","args":{"title":"Pumps","amount":1200}},
          {"field":"procure.createPurchaseRequestLine","args":{"requestId":{"$ref":"parent.id"},"catalogItemId":"c1","quantity":2}}]'
  batch <<EOF
  [{"key":"parent","field":"crm.createLead","args":{"title":"Acme"}},
   {"field":"crm.createTask","args":{"leadId":{"$ref":"parent.id"},"title":"Call"}}]
  EOF`,

	"domain": `SYNOPSIS
  domain <subcommand> …

DESCRIPTION
  Inspect and change app domain tips (git-like revisions). Most mutators append
  a new tip snapshot and hot-mount the app. Data-touching field changes may
  require a migrate (the app page in App Manager, or --migrate-pre / --migrate / --no-migrate).

SUBCOMMANDS
  list, show, show-view, show-menu, show-query, show-command, show-model, show-policy
  history, conflicts, rebase, diff, apply
  add|set|remove -field|-index|-view|-menu|-query|-command
  revert, delete, export, import

FLAGS (common)
  --dry-run          Validate without committing
  --force            Destructive drops / take-code on rebase
  -ted, --ted        Open the web terminal vim editor with the current YAML seed
  --migrate-pre=SQL  Run before additive DDL (e.g. RENAME)
  --migrate=SQL      Post-phase SQL (alias --migrate-post)
  --migrate-go name  Compiled Go post migration
  --no-migrate       Accept empty/zero new columns without SQL

EXAMPLES
  domain show hellospec
  domain show-view hellospec GreetingList
  domain set-view hellospec GreetingList -ted
  domain add-field hellospec.greeting scratch string --no-migrate

See also: man domain set-view, man domain show-view, App Manager.`,

	"domain show": `SYNOPSIS
  domain show <app> [--rev N]

DESCRIPTION
  Print the tip domain YAML (or a stored revision).`,

	"domain show-view": `SYNOPSIS
  domain show-view <app> <name>

DESCRIPTION
  Print one view mapping from the tip as YAML.

EXAMPLES
  domain show-view hellospec GreetingList`,

	"domain show-menu": `SYNOPSIS
  domain show-menu <app> <id>

DESCRIPTION
  Print one menu entry from the tip.`,

	"domain show-query": `SYNOPSIS
  domain show-query <app> <name>

DESCRIPTION
  Print one query definition from the tip.`,

	"domain show-command": `SYNOPSIS
  domain show-command <app> <name>

DESCRIPTION
  Print one command definition from the tip.`,

	"domain show-model": `SYNOPSIS
  domain show-model <app> <name>

DESCRIPTION
  Print one model (fields, indexes) from the tip.`,

	"domain show-policy": `SYNOPSIS
  domain show-policy <app> <name>

DESCRIPTION
  Print one security.entries policy by name.`,

	"domain set-view": `SYNOPSIS
  domain set-view <app> <name> [-ted | <<EOF … EOF]

DESCRIPTION
  Replace or create a view in the tip. With -ted (web terminal), opens a vim
  YAML editor seeded with the current view (or a stub). Save submits a heredoc apply.

EXAMPLES
  domain set-view hellospec GreetingList -ted
  domain set-view hellospec GreetingList <<EOF
  layout: column
  components:
    - id: list
      kind: collection
      model: greeting
      defaultView: table
  EOF`,

	"domain set-menu": `SYNOPSIS
  domain set-menu <app> <id> [-ted | flags | <<EOF … EOF]

DESCRIPTION
  Replace a menu. -ted opens the web terminal editor with the current menu YAML.`,

	"domain set-query": `SYNOPSIS
  domain set-query <app> <name> [-ted | <<EOF … EOF]

DESCRIPTION
  Replace a query definition. -ted opens the vim editor with the current seed.`,

	"domain set-command": `SYNOPSIS
  domain set-command <app> <name> [-ted | <<EOF … EOF]

DESCRIPTION
  Replace a command definition. -ted opens the vim editor with the current seed.`,

	"domain apply": `SYNOPSIS
  domain apply [--dry-run] [--force] [migrate flags] <<EOF … EOF
  domain apply <app> -ted

DESCRIPTION
  Validate and commit a full tip document. -ted seeds the editor from <app>'s tip.

FLAGS
  See man domain for migrate flags.`,

	"query": `SYNOPSIS
  query <app.list> [key=value …] [--fields a,b] [--all] [--json]
  query <app.list> q=… searchIn=… domain=… groupBy=… orderBy=… page=… pageSize=…

DESCRIPTION
  Run a GraphQL query from the live platform catalog.
  Arguments use key=value; only --fields, --all, --json are flags.
  --fields accepts comma-separated (a,b) or space-separated (a b) fields.
  Run "describe <app.op>" to see return fields, arg descriptions, enum values,
  and defaults for that operation.

SEARCH / FILTER / GROUP / SORT (list queries)
  q=text              Quick search: case-insensitive substring match across
                      searchIn fields (default: text/code/enum fields).
  searchIn=a,b        Restrict q to these fields.
  domain='JSON'       Odoo-style filter domain. A JSON array of leaves
                      [field, op, value]; a flat list is implicit AND;
                      use "|", "&", "!" prefixes for OR/AND/NOT trees.
                      Ops: = != > < >= <= like ilike in "not in" "is set" "is not set".
                      Dotted relation paths work, e.g. "boreholeId.code".
  groupBy=a,b         Group/sort list by fields in nested order. For counts
                      use the companion <list>Groups query.
  orderBy=f,f:desc    Sort tokens: field, field:asc, or field:desc.
  page=2 pageSize=50  1-based pagination (omit pageSize for full list).
  Companion queries:
    <list>Count   same q/searchIn/domain filters, returns total Int.
    <list>Groups  groupBy=… plus filters, returns { values count } buckets.

SAVED PRESETS (same as UI Filter templates)
  query graphql.listViewPresets model=<app.model> --json
  query graphql.defaultListViewPreset model=<app.model> --json
  run graphql.saveListViewPreset input='{"model":"app.model","name":"North","domain":"[[\"place\",\"=\",\"North\"]]"}'
  run graphql.deleteListViewPreset id=<id>
  Use describe graphql.saveListViewPreset to see every input field.
  App-defined view presets (stream filters): gql '{ <app>Views { name model filterPresets { id label domain q searchIn groupBy } } }'

EXAMPLES
  query hellospec.greetings
  query crm.leads q=acme pageSize=50 --fields title,amount
  query crm.leads q=acme searchIn=title,company
  query crm.leads domain='[["stage","=","won"],["amount",">=",1000]]'
  query crm.leads domain='["|",["stage","=","won"],["stage","=","open"]]'
  query crm.leads groupBy=stage,ownerId
  query crm.leadsGroups groupBy=stage
  query crm.leadsCount domain='[["stage","=","won"]]'
  query crm.leads orderBy=amount:desc page=1 pageSize=25`,

	"search": `SYNOPSIS
  query <app.list> q=text [searchIn=a,b] [page=… pageSize=…]

DESCRIPTION
  Quick search is case-insensitive substring matching across searchIn fields
  (default: string/code/enum fields). Combine with domain/groupBy/orderBy.
  Examples:
    query mines.samples q=BH/00012
    query mines.samples q=BH searchIn=code,place
  See man query for filters, grouping, sorting, and saved presets.`,

	"filter": `SYNOPSIS
  query <app.list> domain='JSON' [q=…] [page=… pageSize=…]
  query graphql.listViewPresets model=<app.model>

DESCRIPTION
  Filter domains are JSON arrays: [field, op, value]. Flat lists are AND;
  prefix "|" (OR), "&" (AND), "!" (NOT) for trees. Ops: = != > < >= <=
  like ilike in "not in" "is set" "is not set". Dotted relation fields work.
  Saved/predefined filter presets are list view presets:
    query graphql.listViewPresets model=<app.model> --json
    run graphql.saveListViewPreset input='{"model":"...","name":"...","domain":"[[\"field\",\"=\",\"value\"]]"}'
  Use describe graphql.saveListViewPreset for input fields.
  See man query for examples.`,

	"group": `SYNOPSIS
  query <app.list> groupBy=field[,field2] [q=…] [domain=…]
  query <app.list>Groups groupBy=field[,field2] [q=…] [domain=…]

DESCRIPTION
  groupBy orders list rows by nested groups; the companion *Groups query
  returns aggregated buckets { values count } for the same filters.
  Examples:
    query mines.samples groupBy=place,rockType
    query mines.samplesGroups groupBy=place,rockType
    query crm.leadsGroups groupBy=stage domain='[["active","=",true]]'
  See man query for sorting, pagination, and saved presets.`,

	"export": `SYNOPSIS
  export <app.list> [key=value …] [--fields a,b] [--all] [--format csv|json] [--out?]
  export <app.list> q=… domain=… searchIn=… groupBy=… orderBy=… [--format csv]

DESCRIPTION
  Run a list query with the same arguments as query and export its rows as CSV
  (default) or JSON. Mirrors the SPA table export: UTF-8 BOM, RFC 4180 quoting
  for commas/quotes/newlines, arrays joined with ", ". Use --fields to pick
  columns (or --all for audit fields), and filters/search/grouping/pagination
  args to limit the rows. In the web terminal/AI the result includes a
  downloadable file action; native kaizen prints the content for redirection.

EXAMPLES
  export mines.boreholes
  export mines.boreholes --fields code,name,holeNumber,depth,state
  export mines.boreholes q=24 --format csv
  export mines.samples domain='[["state","=","completed"]]' --format json
  kaizen export mines.boreholes --fields id,name > boreholes.csv`,

	"run": `SYNOPSIS
  run <app.op> [key=value …] [--fields a,b] [--all] [--json]

DESCRIPTION
  Run a GraphQL command (mutation) from the platform catalog.`,

	"open": `SYNOPSIS
  open <app> [page] [--new-tab]
  open <app>.<model> [id=<recordId>] [--form=<view>] [--new-tab]
  open <app>.<model> --new [--form=<view>] [--new-tab]
  open /app/<app>/<page> [--new-tab]
  open . [--new-tab]

DESCRIPTION
  Request the browser UI to open a page, model list, or form. In the web
  terminal and AI assistant the action is executed automatically; --new-tab
  opens a new browser tab. Semantic targets resolve against the live views and
  menus catalog, so new apps/forms work automatically.
  In the native kaizen CLI the action descriptor is returned in --json data.

EXAMPLES
  open mines
  open mines BoreholeList
  open mines.borehole
  open mines.borehole id=6f0e... --new-tab
  open mines.borehole --new
  open mines.borehole id=6f0e... --form=BoreholeForm
  open /app/mines/borehole_list
  open . --new-tab`,

	"describe": `SYNOPSIS
  describe <app.op>

DESCRIPTION
  Show GraphQL argument types, allowed enum values, defaults, descriptions,
  and return fields for an operation. Generated from the live catalog.`,
}

func cmdHelp(_ *session, args []string) (string, any, error) {
	if len(args) > 0 {
		c, ok := commands[args[0]]
		if !ok {
			return "", nil, fmt.Errorf("unknown command %q (try man help)", args[0])
		}
		var b strings.Builder
		b.WriteString(c.usage)
		b.WriteString("\n  ")
		b.WriteString(c.summary)
		b.WriteString("\n\nFor details: man ")
		b.WriteString(args[0])
		return b.String(), nil, nil
	}
	groups := []struct {
		title string
		names []string
	}{
		{"Inspection", []string{"help", "man", "whoami", "apps", "app", "ls", "describe", "plugins"}},
		{"Invoke", []string{"query", "export", "run", "batch", "open", "gql"}},
		{"Domain", []string{"domain"}},
		{"Automation", []string{"workflow", "job"}},
	}
	var b strings.Builder
	for _, g := range groups {
		b.WriteString(g.title)
		b.WriteString("\n")
		rows := [][]string{}
		for _, name := range g.names {
			c, ok := commands[name]
			if !ok {
				continue
			}
			rows = append(rows, []string{name, c.summary})
		}
		b.WriteString(table([]string{"command", "summary"}, rows))
		b.WriteString("\n")
	}
	b.WriteString("Values: key=value (quote spaces: title=\"Big deal\"); lists: tags=a,b or tags='[\"a\",\"b\"]'.\n")
	b.WriteString("Search/filter/group on list queries: q=, searchIn=, domain='JSON', groupBy=, orderBy= (see man query).\n")
	b.WriteString("Export CSV/JSON: export <app.list> [args] [--fields ...] [--format csv|json] (see man export).\n")
	b.WriteString("Open pages/forms: open <app> [page] | open <app>.<model> [id=<id>] [--new] [--new-tab] (see man open).\n")
	b.WriteString("Atomic saves: batch <<EOF … EOF with a JSON changes array; use {\"$ref\":\"key.id\"} for parent→child links (see man batch).\n")
	b.WriteString("Multi-line: <<EOF … EOF. Web editor: domain set-view <app> <name> -ted\n")
	b.WriteString("More: man <command>  |  man query  |  man export  |  man batch  |  man search  |  man filter  |  man group  |  man open  |  man domain")
	return b.String(), nil, nil
}
