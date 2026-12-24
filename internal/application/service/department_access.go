package service

import (
	"context"
	"errors"

	"github.com/Tencent/WeKnora/internal/application/repository"
	"github.com/Tencent/WeKnora/internal/types"
	"github.com/Tencent/WeKnora/internal/types/interfaces"
)

// departmentOrgRolesForContext returns the shared spaces reachable through the
// caller's department chain. The direct department gets the editor role so a
// member can share their own knowledge base into it; ancestor departments are
// readable as viewer. The map is empty when the caller has no department.
func departmentOrgRolesForContext(
	ctx context.Context,
	deptRepo interfaces.DepartmentRepository,
) (map[string]types.OrgMemberRole, error) {
	userID, ok := types.UserIDFromContext(ctx)
	if !ok || userID == "" {
		return map[string]types.OrgMemberRole{}, nil
	}
	return departmentOrgRolesForUser(ctx, deptRepo, userID)
}

func departmentOrgRolesForUser(
	ctx context.Context,
	deptRepo interfaces.DepartmentRepository,
	userID string,
) (map[string]types.OrgMemberRole, error) {
	roles := make(map[string]types.OrgMemberRole)
	if deptRepo == nil || userID == "" {
		return roles, nil
	}

	chain, err := departmentChainForUser(ctx, deptRepo, userID)
	if err != nil {
		return nil, err
	}
	for index, department := range chain {
		if department == nil || department.OrganizationID == "" {
			continue
		}
		role := types.OrgRoleViewer
		if index == 0 {
			role = types.OrgRoleEditor
		}
		existing := roles[department.OrganizationID]
		if existing == "" || role.HasPermission(existing) {
			roles[department.OrganizationID] = role
		}
	}
	return roles, nil
}

// departmentChainForUser returns the user's direct department followed by its
// ancestors, root last.
func departmentChainForUser(
	ctx context.Context,
	deptRepo interfaces.DepartmentRepository,
	userID string,
) ([]*types.Department, error) {
	repo := deptRepo
	if repo == nil || userID == "" {
		return nil, nil
	}
	member, err := repo.GetMemberByUserID(ctx, userID)
	if err != nil {
		if errors.Is(err, repository.ErrDepartmentMemberNotFound) {
			return nil, nil
		}
		return nil, err
	}
	departments, err := repo.List(ctx)
	if err != nil {
		return nil, err
	}
	byID := make(map[string]*types.Department, len(departments))
	for _, department := range departments {
		byID[department.ID] = department
	}

	chain := make([]*types.Department, 0, 4)
	seen := make(map[string]struct{})
	currentID := member.DepartmentID
	for currentID != "" {
		if _, duplicate := seen[currentID]; duplicate {
			break
		}
		seen[currentID] = struct{}{}
		department := byID[currentID]
		if department == nil {
			break
		}
		chain = append(chain, department)
		currentID = department.ParentID
	}
	return chain, nil
}

// departmentOrgRoleForOrg resolves the caller's department-derived role in an
// organization. The boolean is false when the organization is not in the
// caller's department chain.
func departmentOrgRoleForOrg(
	ctx context.Context,
	deptRepo interfaces.DepartmentRepository,
	orgID string,
) (types.OrgMemberRole, bool, error) {
	if deptRepo == nil || orgID == "" {
		return "", false, nil
	}
	roles, err := departmentOrgRolesForContext(ctx, deptRepo)
	if err != nil {
		return "", false, err
	}
	role, ok := roles[orgID]
	return role, ok, nil
}

// effectiveOrgRole combines the persistent tenant membership with access
// inherited from the caller's department chain. Tenant membership stays the
// canonical path; department access is an additional per-user grant and only
// applies in the caller's current workspace.
func effectiveOrgRole(
	ctx context.Context,
	orgRepo interfaces.OrganizationRepository,
	deptRepo interfaces.DepartmentRepository,
	orgID string,
	tenantID uint64,
) (types.OrgMemberRole, error) {
	var role types.OrgMemberRole

	if orgRepo != nil {
		member, err := orgRepo.GetTenantMember(ctx, orgID, tenantID)
		if err == nil {
			role = member.Role
		} else if !errors.Is(err, repository.ErrOrgMemberNotFound) {
			return "", err
		}
	}

	// Department grants are per-user and per current workspace. Do not apply
	// them when a service is asking about some other tenant's membership.
	if ctxTenant, ok := types.TenantIDFromContext(ctx); !ok || ctxTenant == tenantID {
		deptRole, ok, err := departmentOrgRoleForOrg(ctx, deptRepo, orgID)
		if err != nil {
			return "", err
		}
		if ok && (role == "" || deptRole.HasPermission(role)) {
			role = deptRole
		}
	}

	if role == "" {
		return "", repository.ErrOrgMemberNotFound
	}
	return role, nil
}
