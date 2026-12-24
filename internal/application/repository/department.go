package repository

import (
	"context"
	"errors"

	"github.com/Tencent/WeKnora/internal/types"
	"github.com/Tencent/WeKnora/internal/types/interfaces"
	"gorm.io/gorm"
)

var (
	ErrDepartmentNotFound       = errors.New("department not found")
	ErrDepartmentMemberNotFound = errors.New("department member not found")
)

type departmentRepository struct {
	db *gorm.DB
}

// NewDepartmentRepository creates a department repository.
func NewDepartmentRepository(db *gorm.DB) interfaces.DepartmentRepository {
	return &departmentRepository{db: db}
}

func (r *departmentRepository) Create(ctx context.Context, department *types.Department) error {
	return r.db.WithContext(ctx).Create(department).Error
}

func (r *departmentRepository) Update(ctx context.Context, department *types.Department) error {
	return r.db.WithContext(ctx).Save(department).Error
}

func (r *departmentRepository) Delete(ctx context.Context, id string) error {
	return r.db.WithContext(ctx).Where("id = ?", id).Delete(&types.Department{}).Error
}

func (r *departmentRepository) GetByID(ctx context.Context, id string) (*types.Department, error) {
	var department types.Department
	if err := r.db.WithContext(ctx).Where("id = ?", id).First(&department).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrDepartmentNotFound
		}
		return nil, err
	}
	return &department, nil
}

func (r *departmentRepository) List(ctx context.Context) ([]*types.Department, error) {
	var departments []*types.Department
	if err := r.db.WithContext(ctx).
		Order("sort_order ASC, created_at ASC").
		Find(&departments).Error; err != nil {
		return nil, err
	}
	return departments, nil
}

func (r *departmentRepository) GetMemberByUserID(ctx context.Context, userID string) (*types.DepartmentMember, error) {
	var member types.DepartmentMember
	if err := r.db.WithContext(ctx).Where("user_id = ?", userID).First(&member).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrDepartmentMemberNotFound
		}
		return nil, err
	}
	return &member, nil
}

func (r *departmentRepository) ListMembersByDepartmentID(ctx context.Context, departmentID string) ([]*types.DepartmentMember, error) {
	var members []*types.DepartmentMember
	if err := r.db.WithContext(ctx).
		Where("department_id = ?", departmentID).
		Order("created_at ASC").
		Find(&members).Error; err != nil {
		return nil, err
	}
	return members, nil
}

func (r *departmentRepository) CreateMember(ctx context.Context, member *types.DepartmentMember) error {
	return r.db.WithContext(ctx).Create(member).Error
}

func (r *departmentRepository) UpdateMember(ctx context.Context, member *types.DepartmentMember) error {
	return r.db.WithContext(ctx).Save(member).Error
}

func (r *departmentRepository) CountMembersByDepartmentIDs(ctx context.Context, departmentIDs []string) (map[string]int64, error) {
	counts := make(map[string]int64, len(departmentIDs))
	if len(departmentIDs) == 0 {
		return counts, nil
	}

	type row struct {
		DepartmentID string
		Count        int64
	}
	var rows []row
	if err := r.db.WithContext(ctx).Model(&types.DepartmentMember{}).
		Select("department_id, COUNT(*) AS count").
		Where("department_id IN ?", departmentIDs).
		Group("department_id").
		Scan(&rows).Error; err != nil {
		return nil, err
	}
	for _, item := range rows {
		counts[item.DepartmentID] = item.Count
	}
	return counts, nil
}
