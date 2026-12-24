package interfaces

import (
	"context"

	"github.com/Tencent/WeKnora/internal/types"
)

// DepartmentService manages the company department tree and its roster.
type DepartmentService interface {
	ListDepartments(ctx context.Context) ([]*types.Department, error)
	ListDepartmentsOrganizations(ctx context.Context) ([]*types.Organization, error)
	CreateDepartment(ctx context.Context, userID string, tenantID uint64, req *types.CreateDepartmentRequest) (*types.Department, error)
	UpdateDepartment(ctx context.Context, id string, req *types.UpdateDepartmentRequest) (*types.Department, error)
	DeleteDepartment(ctx context.Context, id string) error
	ImportRoster(ctx context.Context, csvContent string) (*types.DepartmentRosterImportResult, error)
}

// DepartmentRepository persists departments and their user assignments.
type DepartmentRepository interface {
	Create(ctx context.Context, department *types.Department) error
	Update(ctx context.Context, department *types.Department) error
	Delete(ctx context.Context, id string) error
	GetByID(ctx context.Context, id string) (*types.Department, error)
	List(ctx context.Context) ([]*types.Department, error)

	// Membership (one department per user).
	GetMemberByUserID(ctx context.Context, userID string) (*types.DepartmentMember, error)
	ListMembersByDepartmentID(ctx context.Context, departmentID string) ([]*types.DepartmentMember, error)
	CreateMember(ctx context.Context, member *types.DepartmentMember) error
	UpdateMember(ctx context.Context, member *types.DepartmentMember) error
	CountMembersByDepartmentIDs(ctx context.Context, departmentIDs []string) (map[string]int64, error)
}
