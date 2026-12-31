package demo

import (
	"fmt"
	"time"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/platform/job"
	"kaizengo/internal/platform/workflow"
)

func demoRunKey(i int) string { return fmt.Sprintf("run-%03d", i) }
func demoRunID(e *env, i int) string {
	return e.id("automation", "run", demoRunKey(i))
}

func seedAutomation(e *env) error {
	db, err := e.db()
	if err != nil {
		e.note("postgres unavailable; skipped workflow/job runs")
		return nil
	}
	pool := db.Pool()
	wfStore, err := workflow.OpenStore(e.ctx, pool)
	if err != nil {
		return fmt.Errorf("automation workflow store: %w", err)
	}
	jobStore, err := job.OpenStore(e.ctx, pool)
	if err != nil {
		return fmt.Errorf("automation job store: %w", err)
	}

	runStatuses := []string{workflow.RunWaiting, workflow.RunSucceeded, workflow.RunFailed, workflow.RunDismissed}
	runs := e.count(8)
	for i := 0; i < runs; i++ {
		id := demoRunID(e, i)
		if _, _, err := wfStore.GetRun(e.ctx, id); err == nil {
			e.existing++
			continue
		}
		status := e.pick(runStatuses, i)
		stepStatus := workflow.StepSucceeded
		runErr := ""
		switch status {
		case workflow.RunWaiting:
			stepStatus = workflow.StepWaiting
		case workflow.RunFailed:
			stepStatus = workflow.StepFailed
			runErr = "Demo workflow failure: approval timed out or duty rejected"
		case workflow.RunDismissed:
			stepStatus = workflow.StepSkipped
		}
		reqID := demoPurchaseRequestID(e, i%15)
		run := workflow.Run{
			ID:                 id,
			OrgID:              e.orgID,
			UserID:             e.userID,
			App:                "procure",
			Workflow:           "purchaseApproval",
			Status:             status,
			Error:              runErr,
			DefinitionRevision: 1,
			Input: map[string]any{
				"id":     reqID,
				"title":  fmt.Sprintf("Demo Purchase Request %02d", (i%15)+1),
				"amount": 100 + i*75,
			},
			Context: map[string]any{
				"records": []map[string]any{{"app": "procure", "model": "purchase_request", "id": reqID, "label": fmt.Sprintf("Demo Purchase Request %02d", (i%15)+1)}},
			},
			Definition: appspec.WorkflowSpec{
				Name: "purchaseApproval",
				Record: appspec.WorkflowRecordSpec{
					Model: "purchase_request", StatusField: "status", RunField: "workflowRunId",
					Start: "inprogress", Done: "done", Fail: "failed", Reject: "rejected",
				},
				Steps: []appspec.WorkflowStepSpec{
					{ID: "inventoryQc", Name: "Purchase Approval", Type: appspec.StepDuty, DutyKind: "approval"},
				},
			},
			CreatedAt: time.Date(2025, 1, 1, 8, 0, 0, 0, time.UTC).Add(time.Duration(i) * 24 * time.Hour),
		}
		steps := []workflow.Step{{
			ID:       e.id("automation", "step", fmt.Sprintf("run-step-%03d", i)),
			RunID:    id,
			Key:      "inventoryQc",
			Position: 0,
			Type:     appspec.StepDuty,
			Status:   stepStatus,
			Error:    runErr,
			Spec:     appspec.WorkflowStepSpec{ID: "inventoryQc", Name: "Purchase Approval", Type: appspec.StepDuty, DutyKind: "approval"},
			Output:   map[string]any{"demo": true},
		}}
		if err := wfStore.CreateRun(e.ctx, run, steps); err != nil {
			return fmt.Errorf("automation.workflow_run %02d: %w", i+1, err)
		}
		e.created++
	}

	/*** notifications + mails for workflow inbox ***/
	notifications := e.count(10)
	for i := 0; i < notifications; i++ {
		id := e.id("automation", "notification", fmt.Sprintf("notification-%03d", i))
		exists, err := notificationExists(e, "workflow_notification", id)
		if err != nil {
			return err
		}
		if exists {
			e.existing++
			continue
		}
		kind := e.pick([]string{workflow.NoteNotify, workflow.NoteFailure}, i)
		status := e.pick([]string{workflow.NoteStatusNormal, workflow.NoteStatusWarning, workflow.NoteStatusCritical}, i)
		if kind == workflow.NoteFailure {
			status = workflow.NoteStatusCritical
		}
		runID := demoRunID(e, i%runs)
		if err := wfStore.Notify(e.ctx, workflow.Notification{
			ID:        id,
			OrgID:     e.orgID,
			UserID:    e.userID,
			RunID:     runID,
			StepKey:   "inventoryQc",
			Kind:      kind,
			Status:    status,
			Audience:  "role:admin",
			Message:   fmt.Sprintf("Demo workflow notification %02d: purchase approval requires attention", i+1),
			Links:     []workflow.RecordLink{{App: "procure", Model: "purchase_request", ID: demoPurchaseRequestID(e, i%15), Label: fmt.Sprintf("Demo Purchase Request %02d", (i%15)+1)}},
			Read:      i%3 == 0,
			CreatedAt: time.Date(2025, 1, 1, 8, 0, 0, 0, time.UTC).Add(time.Duration(i) * 3 * time.Hour),
		}); err != nil {
			return fmt.Errorf("automation.workflow_notification %02d: %w", i+1, err)
		}
		e.created++
	}
	mails := e.count(5)
	for i := 0; i < mails; i++ {
		id := e.id("automation", "mail", fmt.Sprintf("mail-%03d", i))
		exists, err := notificationExists(e, "workflow_mail", id)
		if err != nil {
			return err
		}
		if exists {
			e.existing++
			continue
		}
		if err := wfStore.SaveMail(e.ctx, workflow.Mail{
			ID:        id,
			OrgID:     e.orgID,
			UserID:    e.userID,
			RunID:     demoRunID(e, i%runs),
			Subject:   fmt.Sprintf("Demo workflow mail %02d: approval status", i+1),
			Body:      fmt.Sprintf("Seeded workflow notification mail %02d for the benchmark inbox.", i+1),
			Read:      i%2 == 0,
			CreatedAt: time.Date(2025, 1, 1, 8, 0, 0, 0, time.UTC).Add(time.Duration(i) * 4 * time.Hour),
		}); err != nil {
			return fmt.Errorf("automation.workflow_mail %02d: %w", i+1, err)
		}
		e.created++
	}

	jobStatuses := []string{job.RunSucceeded, job.RunFailed, job.RunDismissed, job.RunRunning}
	jobNames := []string{"nudgePending", "refreshSearchIndex", "closeStaleDuties"}
	jobs := e.count(12)
	for i := 0; i < jobs; i++ {
		id := e.id("automation", "job_run", fmt.Sprintf("job-run-%03d", i))
		if _, err := jobStore.GetRun(e.ctx, id); err == nil {
			e.existing++
			continue
		}
		status := e.pick(jobStatuses, i)
		run := job.Run{
			ID:           id,
			OrgID:        e.orgID,
			UserID:       e.userID,
			App:          "procure",
			Job:          e.pick(jobNames, i),
			Status:       status,
			Manual:       i%3 == 0,
			ScheduledFor: time.Date(2025, 1, 1, 6, 0, 0, 0, time.UTC).Add(time.Duration(i) * 12 * time.Hour),
			CreatedAt:    time.Date(2025, 1, 1, 6, 0, 0, 0, time.UTC).Add(time.Duration(i) * 12 * time.Hour),
		}
		if status == job.RunFailed {
			run.Error = "Demo job failure: upstream service unavailable"
		}
		if err := jobStore.CreateRun(e.ctx, run); err != nil {
			return fmt.Errorf("automation.job_run %02d: %w", i+1, err)
		}
		e.created++
	}
	e.note("seeded demo workflow runs, job runs, workflow notifications, and inbox mail")
	return nil
}

func notificationExists(e *env, table, id string) (bool, error) {
	db, err := e.db()
	if err != nil {
		return false, err
	}
	var exists bool
	err = db.Pool().QueryRow(e.ctx,
		fmt.Sprintf(`SELECT EXISTS (SELECT 1 FROM kaizengo.%s WHERE id = $1)`, quoteIdent(table)), id).Scan(&exists)
	return exists, err
}

func seedDuties(e *env) error {
	duties := e.count(3)
	dutyIDs := make([]string, 0, duties)
	dutyNames := []string{"Demo Purchase Approval", "Demo Borehole Review", "Demo Sample QC"}
	kinds := []string{"approval", "review", "quality_control"}
	for i := 0; i < duties; i++ {
		name := fmt.Sprintf("%s %s %02d", e.pick(dutyNames, i), e.orgTag, i+1)
		id, err := e.ensure("duties", "duty", fmt.Sprintf("duty-%03d", i), map[string]any{
			"kind":           e.pick(kinds, i),
			"name":           name,
			"targetApp":      "procure",
			"targetModel":    "purchase_request",
			"targetStatus":   "inprogress",
			"statusField":    "status",
			"active":         true,
			"escalateAfter":  30,
			"repeatEvery":    30,
			"maxEscalations": 3,
			"escalateTo":     "role:admin",
			"escalateLevel":  e.pick([]string{"warning", "critical", "normal"}, i),
		})
		if err != nil {
			return err
		}
		dutyIDs = append(dutyIDs, id)
	}
	triggers := e.count(6)
	events := []string{"request", "escalate", "approve", "reject"}
	for i := 0; i < triggers; i++ {
		_, err := e.ensure("duties", "duty_trigger", fmt.Sprintf("trigger-%03d", i), map[string]any{
			"dutyId":   dutyIDs[i%len(dutyIDs)],
			"event":    e.pick(events, i),
			"action":   "notify",
			"to":       "role:admin",
			"message":  fmt.Sprintf("Demo duty trigger %02d fired", i+1),
			"level":    e.pick([]string{"normal", "warning", "critical", "info"}, i),
			"sendMail": i%2 == 0,
		})
		if err != nil {
			return err
		}
	}
	requests := e.count(15)
	statuses := []string{"pending", "pending", "approved", "rejected", "cancelled"}
	for i := 0; i < requests; i++ {
		status := e.pick(statuses, i)
		reqID := demoPurchaseRequestID(e, i%15)
		fields := map[string]any{
			"kind":           e.pick(kinds, i),
			"name":           fmt.Sprintf("Demo Duty Request %02d", i+1),
			"dutyKey":        fmt.Sprintf("demo-duty-%02d", (i%duties)+1),
			"dutyId":         dutyIDs[i%len(dutyIDs)],
			"targetApp":      "procure",
			"targetModel":    "purchase_request",
			"targetRecordId": reqID,
			"targetStatus":   "inprogress",
			"statusField":    "status",
			"status":         status,
			"workflowRunId":  demoRunID(e, i%8),
			"stepKey":        "inventoryQc",
			"requestedBy":    e.userID,
			"config":         e.json(map[string]any{"name": fmt.Sprintf("Demo Duty Request %02d", i+1), "kind": e.pick(kinds, i), "targetApp": "procure", "targetModel": "purchase_request"}),
		}
		if status == "approved" || status == "rejected" {
			fields["decidedBy"] = e.userID
			fields["decidedAt"] = e.datetime(i)
			fields["comment"] = fmt.Sprintf("Demo decision %02d", i+1)
		}
		if status == "pending" {
			fields["nextEscalationAt"] = e.datetime(i + 1)
		}
		if _, err := e.ensure("duties", "duty_request", fmt.Sprintf("request-%03d", i), fields); err != nil {
			return err
		}
	}
	e.note("seeded demo duty definitions, triggers, and requests")
	return nil
}
