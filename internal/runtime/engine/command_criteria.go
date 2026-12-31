package engine

import (
	"fmt"

	"kaizengo/internal/domain/acl"
	"kaizengo/internal/domain/appspec"
)

func enforceCommandCriteria(criteria appspec.WorkflowCriteria, record Record, orgID, userID string) error {
	if !criteria.Active() {
		return nil
	}
	expr, err := acl.ParseDomainExpr(string(criteria.Raw()))
	if err != nil {
		return err
	}
	p := acl.PrincipalContext{UserID: userID, OrgID: orgID}
	if expr.Match(record, p) {
		return nil
	}
	return fmt.Errorf("record does not match command criteria")
}
