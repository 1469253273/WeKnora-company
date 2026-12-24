package service

import (
	"context"
	"testing"

	"github.com/Tencent/WeKnora/internal/application/repository"
	"github.com/Tencent/WeKnora/internal/types"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func newDepartmentTestContext(userID string, tenantID uint64, role types.TenantRole) context.Context {
	ctx := context.WithValue(context.Background(), types.UserIDContextKey, userID)
	ctx = context.WithValue(ctx, types.TenantIDContextKey, tenantID)
	ctx = context.WithValue(ctx, types.TenantRoleContextKey, role)
	return ctx
}

func newDepartmentTestServices(t *testing.T) (*gorm.DB, *departmentService, *organizationService, *kbShareService) {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(
		&types.User{},
		&types.Organization{},
		&types.OrganizationTenantMember{},
		&types.Department{},
		&types.DepartmentMember{},
		&types.KnowledgeBase{},
		&types.KnowledgeBaseShare{},
	))

	orgRepo := repository.NewOrganizationRepository(db)
	deptRepo := repository.NewDepartmentRepository(db)
	userRepo := repository.NewUserRepository(db)
	shareRepo := repository.NewKBShareRepository(db)
	agentShareRepo := repository.NewAgentShareRepository(db)
	kbRepo := repository.NewKnowledgeBaseRepository(db)

	orgSvc := NewOrganizationService(orgRepo, userRepo, shareRepo, agentShareRepo, deptRepo).(*organizationService)
	deptSvc := NewDepartmentService(deptRepo, orgRepo, orgSvc, userRepo).(*departmentService)
	ks := NewKBShareService(shareRepo, orgRepo, kbRepo, nil, nil, nil, deptRepo).(*kbShareService)
	return db, deptSvc, orgSvc, ks
}

func TestDepartmentTreeCreatesSharedSpacesAndRosterAssignsVisibility(t *testing.T) {
	db, deptSvc, orgSvc, kbShares := newDepartmentTestServices(t)

	adminCtx := newDepartmentTestContext("admin", 1, types.TenantRoleAdmin)
	require.NoError(t, db.Create(&types.User{ID: "admin", Username: "admin", Email: "admin@example.com", PasswordHash: "x", TenantID: 1}).Error)
	require.NoError(t, db.Create(&types.User{ID: "u1", Username: "zhangsan", Email: "zhangsan@example.com", PasswordHash: "x", TenantID: 100}).Error)

	root, err := deptSvc.CreateDepartment(adminCtx, "admin", 1, &types.CreateDepartmentRequest{Name: "总部"})
	require.NoError(t, err)
	require.NotEmpty(t, root.OrganizationID)
	rootOrg, err := orgSvc.GetOrganization(adminCtx, root.OrganizationID)
	require.NoError(t, err)
	require.Equal(t, "总部", rootOrg.Name)
	require.True(t, rootOrg.Searchable)
	require.True(t, rootOrg.RequireApproval)

	child, err := deptSvc.CreateDepartment(adminCtx, "admin", 1, &types.CreateDepartmentRequest{
		Name: "研发中心", ParentID: root.ID,
	})
	require.NoError(t, err)
	require.Equal(t, "总部 / 研发中心", child.Path)
	require.Equal(t, 2, child.Level)

	other, err := deptSvc.CreateDepartment(adminCtx, "admin", 1, &types.CreateDepartmentRequest{Name: "财务中心"})
	require.NoError(t, err)

	importResult, err := deptSvc.ImportRoster(adminCtx,
		"邮箱,姓名,部门路径\nzhangsan@example.com,张三,总部 / 研发中心\n")
	require.NoError(t, err)
	require.Equal(t, 1, importResult.Total)
	require.Equal(t, 1, importResult.Assigned)
	require.Empty(t, importResult.Errors)

	userCtx := newDepartmentTestContext("u1", 100, types.TenantRoleViewer)
	orgs, err := orgSvc.ListTenantOrganizations(userCtx, 100)
	require.NoError(t, err)
	ids := make(map[string]bool)
	for _, org := range orgs {
		ids[org.ID] = true
	}
	require.True(t, ids[root.OrganizationID], "ancestor department space must be listed")
	require.True(t, ids[child.OrganizationID], "own department space must be listed")
	require.False(t, ids[other.OrganizationID], "unrelated department space must not be listed")

	require.NoError(t, db.Create(&types.KnowledgeBase{ID: "kb-root", TenantID: 1, Name: "总部制度"}).Error)
	_, err = kbShares.ShareKnowledgeBase(adminCtx, "kb-root", root.OrganizationID, "admin", 1, types.OrgRoleViewer)
	require.NoError(t, err)

	role, shared, err := kbShares.CheckTenantKBPermission(userCtx, "kb-root", 100, types.TenantRoleViewer)
	require.NoError(t, err)
	require.True(t, shared)
	require.Equal(t, types.OrgRoleViewer, role)

	// A department member can share their own KB into their own department space.
	require.NoError(t, db.Create(&types.KnowledgeBase{ID: "kb-child", TenantID: 100, Name: "研发资料"}).Error)
	share, err := kbShares.ShareKnowledgeBase(userCtx, "kb-child", child.OrganizationID, "u1", 100, types.OrgRoleViewer)
	require.NoError(t, err)
	require.NotNil(t, share)
}

func TestDepartmentTreeValidationAndPathRefresh(t *testing.T) {
	_, deptSvc, orgSvc, _ := newDepartmentTestServices(t)
	adminCtx := newDepartmentTestContext("admin", 1, types.TenantRoleAdmin)

	root, err := deptSvc.CreateDepartment(adminCtx, "admin", 1, &types.CreateDepartmentRequest{Name: "总部"})
	require.NoError(t, err)
	child, err := deptSvc.CreateDepartment(adminCtx, "admin", 1, &types.CreateDepartmentRequest{Name: "研发", ParentID: root.ID})
	require.NoError(t, err)

	_, err = deptSvc.CreateDepartment(adminCtx, "admin", 1, &types.CreateDepartmentRequest{Name: "研发", ParentID: root.ID})
	require.ErrorIs(t, err, ErrDepartmentNameDuplicate)

	newParent := child.ID
	_, err = deptSvc.UpdateDepartment(adminCtx, root.ID, &types.UpdateDepartmentRequest{ParentID: &newParent})
	require.ErrorIs(t, err, ErrDepartmentParentCycle)

	newName := "总部（新）"
	_, err = deptSvc.UpdateDepartment(adminCtx, root.ID, &types.UpdateDepartmentRequest{Name: &newName})
	require.NoError(t, err)
	refreshed, err := orgSvc.GetOrganization(adminCtx, child.OrganizationID)
	require.NoError(t, err)
	require.Equal(t, "总部（新） / 研发", refreshed.Name)

	// Child departments and assigned members block deletion instead of orphaning them.
	err = deptSvc.DeleteDepartment(adminCtx, root.ID)
	require.ErrorIs(t, err, ErrDepartmentHasChildren)
}

func TestDepartmentRosterSupportsLevelColumnsAndReassignsUsers(t *testing.T) {
	db, deptSvc, _, _ := newDepartmentTestServices(t)
	adminCtx := newDepartmentTestContext("admin", 1, types.TenantRoleAdmin)

	root, err := deptSvc.CreateDepartment(adminCtx, "admin", 1, &types.CreateDepartmentRequest{Name: "总部"})
	require.NoError(t, err)
	child, err := deptSvc.CreateDepartment(adminCtx, "admin", 1, &types.CreateDepartmentRequest{Name: "研发", ParentID: root.ID})
	require.NoError(t, err)
	other, err := deptSvc.CreateDepartment(adminCtx, "admin", 1, &types.CreateDepartmentRequest{Name: "财务"})
	require.NoError(t, err)

	// The test service has no UserRepository seeded for this identity, so a
	// missing user must fail without aborting valid rows in the same file.
	result, err := deptSvc.ImportRoster(adminCtx,
		"邮箱,一级部门,二级部门\nnobody@example.com,总部,研发\n")
	require.NoError(t, err)
	require.Equal(t, 1, result.Total)
	require.Equal(t, 1, result.Failed)
	require.Len(t, result.Errors, 1)

	// Unknown department is reported rather than silently ignored.
	_ = db.Create(&types.User{ID: "u2", Username: "lisi", Email: "lisi@example.com", PasswordHash: "x", TenantID: 200}).Error
	result, err = deptSvc.ImportRoster(adminCtx, "邮箱,部门\nlisi@example.com,不存在的部门\n")
	require.NoError(t, err)
	require.Equal(t, 1, result.Failed)
	require.Len(t, result.Errors, 1)

	result, err = deptSvc.ImportRoster(adminCtx, "邮箱,部门\nlisi@example.com,财务\n")
	require.NoError(t, err)
	require.Equal(t, 1, result.Assigned)
	member, err := deptSvc.repo.GetMemberByUserID(adminCtx, "u2")
	require.NoError(t, err)
	require.Equal(t, other.ID, member.DepartmentID)

	result, err = deptSvc.ImportRoster(adminCtx, "邮箱,部门\nlisi@example.com,研发\n")
	require.NoError(t, err)
	require.Equal(t, 1, result.Updated)
	member, err = deptSvc.repo.GetMemberByUserID(adminCtx, "u2")
	require.NoError(t, err)
	require.Equal(t, child.ID, member.DepartmentID)
}

func TestDepartmentCanLinkExistingSharedSpace(t *testing.T) {
	db, deptSvc, orgSvc, _ := newDepartmentTestServices(t)
	adminCtx := newDepartmentTestContext("admin", 1, types.TenantRoleAdmin)
	require.NoError(t, db.Create(&types.User{ID: "admin", Username: "admin", Email: "admin@example.com", PasswordHash: "x", TenantID: 1}).Error)

	zero := 0
	existing, err := orgSvc.CreateOrganization(adminCtx, "admin", 1, &types.CreateOrganizationRequest{Name: "旧共享空间", InviteCodeValidityDays: &zero})
	require.NoError(t, err)

	linked, err := deptSvc.CreateDepartment(adminCtx, "admin", 1, &types.CreateDepartmentRequest{
		Name: "研发中心", OrganizationID: existing.ID,
	})
	require.NoError(t, err)
	require.Equal(t, existing.ID, linked.OrganizationID)
	kept, err := orgSvc.GetOrganization(adminCtx, existing.ID)
	require.NoError(t, err)
	require.Equal(t, "旧共享空间", kept.Name, "linking must not rename an existing space")

	orgs, err := deptSvc.ListDepartmentsOrganizations(adminCtx)
	require.NoError(t, err)
	require.Len(t, orgs, 1)

	_, err = deptSvc.CreateDepartment(adminCtx, "admin", 1, &types.CreateDepartmentRequest{
		Name: "分公司", OrganizationID: existing.ID,
	})
	require.ErrorIs(t, err, ErrDepartmentOrganizationBound)

	// Renaming the department must leave a manually linked space's name alone.
	newName := "研发中心（新）"
	_, err = deptSvc.UpdateDepartment(adminCtx, linked.ID, &types.UpdateDepartmentRequest{Name: &newName})
	require.NoError(t, err)
	kept, err = orgSvc.GetOrganization(adminCtx, existing.ID)
	require.NoError(t, err)
	require.Equal(t, "旧共享空间", kept.Name)
}

func TestDepartmentMemberCanSeeSharedAgentFromDepartmentSpace(t *testing.T) {
	db, deptSvc, orgSvc, _ := newDepartmentTestServices(t)
	require.NoError(t, db.AutoMigrate(&types.CustomAgent{}, &types.AgentShare{}, &types.TenantDisabledSharedAgent{}))
	adminCtx := newDepartmentTestContext("admin", 1, types.TenantRoleAdmin)
	require.NoError(t, db.Create(&types.User{ID: "admin", Username: "admin", Email: "admin@example.com", PasswordHash: "x", TenantID: 1}).Error)
	require.NoError(t, db.Create(&types.User{ID: "u1", Username: "zhangsan", Email: "zhangsan@example.com", PasswordHash: "x", TenantID: 100}).Error)

	zero := 0
	existing, err := orgSvc.CreateOrganization(adminCtx, "admin", 1, &types.CreateOrganizationRequest{Name: "研发共享空间", InviteCodeValidityDays: &zero})
	require.NoError(t, err)
	department, err := deptSvc.CreateDepartment(adminCtx, "admin", 1, &types.CreateDepartmentRequest{Name: "研发部", OrganizationID: existing.ID})
	require.NoError(t, err)
	result, err := deptSvc.ImportRoster(adminCtx, "邮箱,部门\nzhangsan@example.com,研发部\n")
	require.NoError(t, err)
	require.Equal(t, 1, result.Assigned)

	require.NoError(t, db.Create(&types.CustomAgent{ID: "agent-1", Name: "研发助手", TenantID: 1, CreatedBy: "admin"}).Error)
	require.NoError(t, db.Create(&types.AgentShare{
		ID: "agent-share-1", AgentID: "agent-1", OrganizationID: existing.ID,
		SharedByUserID: "admin", SourceTenantID: 1, Permission: types.OrgRoleViewer,
	}).Error)

	agentShares := NewAgentShareService(
		repository.NewAgentShareRepository(db),
		repository.NewTenantDisabledSharedAgentRepository(db),
		repository.NewOrganizationRepository(db),
		repository.NewCustomAgentRepository(db),
		repository.NewUserRepository(db),
		nil,
		repository.NewKnowledgeBaseRepository(db),
		repository.NewDepartmentRepository(db),
	)
	userCtx := newDepartmentTestContext("u1", 100, types.TenantRoleViewer)
	list, err := agentShares.ListSharedAgents(userCtx, 100, types.TenantRoleViewer)
	require.NoError(t, err)
	require.Len(t, list, 1)
	require.Equal(t, "agent-1", list[0].Agent.ID)
	require.Equal(t, department.OrganizationID, list[0].OrganizationID)

	agent, err := agentShares.GetSharedAgentForTenant(userCtx, 100, types.TenantRoleViewer, "agent-1")
	require.NoError(t, err)
	require.Equal(t, "agent-1", agent.ID)
}
