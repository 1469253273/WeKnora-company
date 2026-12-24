package service

import (
	"context"
	"encoding/csv"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/Tencent/WeKnora/internal/application/repository"
	"github.com/Tencent/WeKnora/internal/types"
	"github.com/Tencent/WeKnora/internal/types/interfaces"
	"github.com/google/uuid"
)

var (
	ErrDepartmentNameRequired         = errors.New("department name is required")
	ErrDepartmentNotFound             = errors.New("department not found")
	ErrDepartmentParentNotFound       = errors.New("parent department not found")
	ErrDepartmentParentCycle          = errors.New("department cannot be moved under itself or its descendant")
	ErrDepartmentNameDuplicate        = errors.New("a department with this name already exists under the same parent")
	ErrDepartmentHasChildren          = errors.New("department has child departments")
	ErrDepartmentHasMembers           = errors.New("department still has members")
	ErrDepartmentOrganizationNotFound = errors.New("linked organization not found")
	ErrDepartmentOrganizationBound    = errors.New("organization is already linked to another department")
	ErrInvalidDepartmentRoster        = errors.New("invalid department roster")
)

type departmentService struct {
	repo       interfaces.DepartmentRepository
	orgRepo    interfaces.OrganizationRepository
	orgService interfaces.OrganizationService
	userRepo   interfaces.UserRepository
}

// NewDepartmentService creates the department service.
func NewDepartmentService(
	repo interfaces.DepartmentRepository,
	orgRepo interfaces.OrganizationRepository,
	orgService interfaces.OrganizationService,
	userRepo interfaces.UserRepository,
) interfaces.DepartmentService {
	return &departmentService{repo: repo, orgRepo: orgRepo, orgService: orgService, userRepo: userRepo}
}

// ListDepartments returns the flat department list with derived path, level and
// member count. The admin UI builds the tree from parent_id.
func (s *departmentService) ListDepartments(ctx context.Context) ([]*types.Department, error) {
	departments, err := s.repo.List(ctx)
	if err != nil {
		return nil, err
	}
	ids := make([]string, 0, len(departments))
	for _, department := range departments {
		ids = append(ids, department.ID)
	}
	counts, err := s.repo.CountMembersByDepartmentIDs(ctx, ids)
	if err != nil {
		return nil, err
	}
	paths, levels := departmentPaths(departments)
	for _, department := range departments {
		department.Path = paths[department.ID]
		department.Level = levels[department.ID]
		department.MemberCount = counts[department.ID]
	}
	return departments, nil
}

// ListDepartmentsOrganizations returns every shared space as a lightweight
// option list for linking an existing space to a department.
func (s *departmentService) ListDepartmentsOrganizations(ctx context.Context) ([]*types.Organization, error) {
	return s.orgRepo.ListAll(ctx)
}

func (s *departmentService) CreateDepartment(
	ctx context.Context,
	userID string,
	tenantID uint64,
	req *types.CreateDepartmentRequest,
) (*types.Department, error) {
	name := strings.TrimSpace(req.Name)
	if name == "" {
		return nil, ErrDepartmentNameRequired
	}
	departments, err := s.repo.List(ctx)
	if err != nil {
		return nil, err
	}
	paths, levels := departmentPaths(departments)

	parentID := strings.TrimSpace(req.ParentID)
	if parentID != "" && !departmentExists(departments, parentID) {
		return nil, ErrDepartmentParentNotFound
	}
	if departmentNameExists(departments, parentID, name, "") {
		return nil, ErrDepartmentNameDuplicate
	}

	path := name
	level := 1
	if parentID != "" {
		path = paths[parentID] + " / " + name
		level = levels[parentID] + 1
	}

	organizationID := strings.TrimSpace(req.OrganizationID)
	createdOrganization := false
	var org *types.Organization
	if organizationID != "" {
		org, err = s.orgRepo.GetByID(ctx, organizationID)
		if err != nil {
			if errors.Is(err, repository.ErrOrganizationNotFound) {
				return nil, ErrDepartmentOrganizationNotFound
			}
			return nil, err
		}
		if departmentOrgInUse(departments, organizationID, "") {
			return nil, ErrDepartmentOrganizationBound
		}
	} else {
		zero := 0
		org, err = s.orgService.CreateOrganization(ctx, userID, tenantID, &types.CreateOrganizationRequest{
			Name:                   path,
			Description:            "部门共享空间：" + path,
			InviteCodeValidityDays: &zero,
			MemberLimit:            &zero,
		})
		if err != nil {
			return nil, err
		}
		// Department shared spaces are discoverable so colleagues can apply to
		// join; admins still approve each request.
		org.Searchable = true
		org.RequireApproval = true
		org.UpdatedAt = time.Now()
		if err := s.orgRepo.Update(ctx, org); err != nil {
			_ = s.orgRepo.Delete(ctx, org.ID)
			return nil, err
		}
		createdOrganization = true
	}

	now := time.Now()
	department := &types.Department{
		ID:             uuid.New().String(),
		Name:           name,
		ParentID:       parentID,
		OrganizationID: org.ID,
		SortOrder:      req.SortOrder,
		CreatedAt:      now,
		UpdatedAt:      now,
		Path:           path,
		Level:          level,
	}
	if err := s.repo.Create(ctx, department); err != nil {
		if createdOrganization {
			_ = s.orgRepo.Delete(ctx, org.ID)
		}
		return nil, err
	}
	return department, nil
}

func (s *departmentService) UpdateDepartment(
	ctx context.Context,
	id string,
	req *types.UpdateDepartmentRequest,
) (*types.Department, error) {
	departments, err := s.repo.List(ctx)
	if err != nil {
		return nil, err
	}
	var target *types.Department
	for _, department := range departments {
		if department.ID == id {
			target = department
			break
		}
	}
	if target == nil {
		return nil, ErrDepartmentNotFound
	}

	newName := target.Name
	if req.Name != nil {
		newName = strings.TrimSpace(*req.Name)
		if newName == "" {
			return nil, ErrDepartmentNameRequired
		}
	}
	newParentID := target.ParentID
	if req.ParentID != nil {
		newParentID = strings.TrimSpace(*req.ParentID)
		if newParentID != "" && !departmentExists(departments, newParentID) {
			return nil, ErrDepartmentParentNotFound
		}
		if newParentID == id || departmentIsDescendant(departments, id, newParentID) {
			return nil, ErrDepartmentParentCycle
		}
	}
	if departmentNameExists(departments, newParentID, newName, id) {
		return nil, ErrDepartmentNameDuplicate
	}
	if req.OrganizationID != nil {
		newOrgID := strings.TrimSpace(*req.OrganizationID)
		if newOrgID == "" {
			return nil, ErrDepartmentOrganizationNotFound
		}
		if newOrgID != target.OrganizationID {
			if _, err := s.orgRepo.GetByID(ctx, newOrgID); err != nil {
				if errors.Is(err, repository.ErrOrganizationNotFound) {
					return nil, ErrDepartmentOrganizationNotFound
				}
				return nil, err
			}
			if departmentOrgInUse(departments, newOrgID, id) {
				return nil, ErrDepartmentOrganizationBound
			}
			target.OrganizationID = newOrgID
		}
	}

	target.Name = newName
	target.ParentID = newParentID
	if req.SortOrder != nil {
		target.SortOrder = *req.SortOrder
	}
	target.UpdatedAt = time.Now()
	if err := s.repo.Update(ctx, target); err != nil {
		return nil, err
	}

	// Keep shared-space names in sync with the tree path.
	if err := s.syncOrganizationNames(ctx); err != nil {
		return nil, err
	}
	paths, levels := departmentPaths(departments)
	target.Path = paths[id]
	target.Level = levels[id]
	return target, nil
}

func (s *departmentService) DeleteDepartment(ctx context.Context, id string) error {
	departments, err := s.repo.List(ctx)
	if err != nil {
		return err
	}
	var target *types.Department
	for _, department := range departments {
		if department.ID == id {
			target = department
			break
		}
	}
	if target == nil {
		return ErrDepartmentNotFound
	}
	for _, department := range departments {
		if department.ParentID == id {
			return ErrDepartmentHasChildren
		}
	}
	counts, err := s.repo.CountMembersByDepartmentIDs(ctx, []string{id})
	if err != nil {
		return err
	}
	if counts[id] > 0 {
		return ErrDepartmentHasMembers
	}
	if err := s.repo.Delete(ctx, id); err != nil {
		return err
	}
	// Keep the shared space and the knowledge bases shared into it. Hide it
	// from discovery so a removed department cannot collect new join requests.
	if target.OrganizationID != "" {
		if org, getErr := s.orgRepo.GetByID(ctx, target.OrganizationID); getErr == nil {
			org.Searchable = false
			org.UpdatedAt = time.Now()
			_ = s.orgRepo.Update(ctx, org)
		}
	}
	return nil
}

func (s *departmentService) syncOrganizationNames(ctx context.Context) error {
	departments, err := s.repo.List(ctx)
	if err != nil {
		return err
	}
	paths, _ := departmentPaths(departments)
	for _, department := range departments {
		if department.OrganizationID == "" {
			continue
		}
		org, getErr := s.orgRepo.GetByID(ctx, department.OrganizationID)
		if getErr != nil {
			if errors.Is(getErr, repository.ErrOrganizationNotFound) {
				continue
			}
			return getErr
		}
		path := paths[department.ID]
		if path == "" || org.Name == path {
			continue
		}
		// Only spaces created by the department manager use the department path
		// as their name. A linked pre-existing space keeps its own name and
		// description so linking it never renames the user's space.
		if !strings.HasPrefix(org.Description, "部门共享空间：") {
			continue
		}
		org.Name = path
		org.Description = "部门共享空间：" + path
		org.UpdatedAt = time.Now()
		if err := s.orgRepo.Update(ctx, org); err != nil {
			return err
		}
	}
	return nil
}

func departmentPaths(departments []*types.Department) (map[string]string, map[string]int) {
	byID := make(map[string]*types.Department, len(departments))
	for _, department := range departments {
		byID[department.ID] = department
	}
	paths := make(map[string]string, len(departments))
	levels := make(map[string]int, len(departments))
	var resolve func(id string, depth int) (string, int)
	resolve = func(id string, depth int) (string, int) {
		if depth > len(departments)+1 {
			department := byID[id]
			if department == nil {
				return "", 1
			}
			return department.Name, 1
		}
		department := byID[id]
		if department == nil {
			return "", 1
		}
		if path, ok := paths[id]; ok {
			return path, levels[id]
		}
		if department.ParentID == "" || byID[department.ParentID] == nil {
			paths[id], levels[id] = department.Name, 1
			return paths[id], levels[id]
		}
		parentPath, parentLevel := resolve(department.ParentID, depth+1)
		paths[id] = parentPath + " / " + department.Name
		levels[id] = parentLevel + 1
		return paths[id], levels[id]
	}
	for _, department := range departments {
		resolve(department.ID, 0)
	}
	return paths, levels
}

func departmentExists(departments []*types.Department, id string) bool {
	for _, department := range departments {
		if department.ID == id {
			return true
		}
	}
	return false
}

func departmentOrgInUse(departments []*types.Department, orgID, exceptDepartmentID string) bool {
	for _, department := range departments {
		if department.ID != exceptDepartmentID && department.OrganizationID == orgID {
			return true
		}
	}
	return false
}

func departmentNameExists(departments []*types.Department, parentID, name, exceptID string) bool {
	for _, department := range departments {
		if department.ID == exceptID || department.ParentID != parentID {
			continue
		}
		if strings.EqualFold(strings.TrimSpace(department.Name), strings.TrimSpace(name)) {
			return true
		}
	}
	return false
}

func departmentIsDescendant(departments []*types.Department, ancestorID, candidateID string) bool {
	byID := make(map[string]*types.Department, len(departments))
	for _, department := range departments {
		byID[department.ID] = department
	}
	cur := candidateID
	seen := make(map[string]struct{})
	for cur != "" {
		if cur == ancestorID {
			return true
		}
		if _, ok := seen[cur]; ok {
			return false
		}
		seen[cur] = struct{}{}
		department := byID[cur]
		if department == nil {
			return false
		}
		cur = department.ParentID
	}
	return false
}

// ImportRoster parses a CSV roster and assigns each matched employee to their
// department. Supported headers:
//   - department: 部门 / department / department_path / 部门路径
//   - or 一级部门/二级部门/三级部门 (level1/level2/level3) stacked columns
//   - identity: 邮箱 / email, 用户名 / username, 姓名 / name
//
// Valid rows are applied even when other rows fail; failures are returned per
// row in the result.
func (s *departmentService) ImportRoster(ctx context.Context, csvContent string) (*types.DepartmentRosterImportResult, error) {
	records, err := parseRosterCSV(csvContent)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrInvalidDepartmentRoster, err)
	}
	if len(records) < 1 {
		return nil, fmt.Errorf("%w: file is empty", ErrInvalidDepartmentRoster)
	}
	headers := records[0]
	departmentCol := findDepartmentColumn(headers)
	levelCols := findDepartmentLevelColumns(headers)
	if departmentCol < 0 && len(levelCols) == 0 {
		return nil, fmt.Errorf("%w: missing department column (部门 / department / department_path)", ErrInvalidDepartmentRoster)
	}
	emailCol := findHeaderColumn(headers, func(h string) bool {
		return strings.Contains(h, "email") || strings.Contains(h, "邮箱") || strings.Contains(h, "e-mail") || h == "mail"
	})
	usernameCol := findHeaderColumn(headers, func(h string) bool {
		return strings.Contains(h, "username") || strings.Contains(h, "user_name") || strings.Contains(h, "用户名") || strings.Contains(h, "账号")
	})
	nameCol := findHeaderColumn(headers, func(h string) bool {
		return h == "name" || strings.Contains(h, "姓名")
	})
	if emailCol < 0 && usernameCol < 0 && nameCol < 0 {
		return nil, fmt.Errorf("%w: missing identity column (邮箱 / email / 用户名 / username / 姓名 / name)", ErrInvalidDepartmentRoster)
	}

	departments, err := s.repo.List(ctx)
	if err != nil {
		return nil, err
	}
	paths, _ := departmentPaths(departments)
	pathSet := make(map[string]*types.Department, len(departments))
	nameSet := make(map[string][]*types.Department, len(departments))
	for _, department := range departments {
		key := normalizeDepartmentReference(paths[department.ID])
		pathSet[key] = department
		nameKey := normalizeDepartmentReference(department.Name)
		nameSet[nameKey] = append(nameSet[nameKey], department)
	}

	result := &types.DepartmentRosterImportResult{Errors: []types.DepartmentRosterImportError{}}
	rowOffset := 1 // header is line 1
	for rowIndex, record := range records[1:] {
		rowNumber := rowIndex + 1 + rowOffset
		if rowIsEmpty(record) {
			continue
		}
		result.Total++

		departmentRef := ""
		if departmentCol >= 0 && departmentCol < len(record) {
			departmentRef = strings.TrimSpace(record[departmentCol])
		}
		if departmentRef == "" && len(levelCols) > 0 {
			parts := make([]string, 0, len(levelCols))
			for _, col := range levelCols {
				if col < len(record) && strings.TrimSpace(record[col]) != "" {
					parts = append(parts, strings.TrimSpace(record[col]))
				}
			}
			departmentRef = strings.Join(parts, " / ")
		}

		department := findDepartmentByReference(departmentRef, pathSet, nameSet)
		if department == nil {
			result.Failed++
			appendRosterError(result, rowNumber, departmentRef,
				fmt.Sprintf("未找到部门：%s", departmentRef))
			continue
		}

		user, matchErr := s.findRosterUser(ctx, record, emailCol, usernameCol, nameCol)
		identity := rosterIdentity(record, emailCol, usernameCol, nameCol)
		if matchErr != nil {
			result.Failed++
			appendRosterError(result, rowNumber, identity, matchErr.Error())
			continue
		}

		member, memberErr := s.repo.GetMemberByUserID(ctx, user.ID)
		if memberErr != nil && !errors.Is(memberErr, repository.ErrDepartmentMemberNotFound) {
			return nil, memberErr
		}
		if memberErr != nil {
			member = &types.DepartmentMember{
				ID:           uuid.New().String(),
				DepartmentID: department.ID,
				UserID:       user.ID,
				CreatedAt:    time.Now(),
				UpdatedAt:    time.Now(),
			}
			if err := s.repo.CreateMember(ctx, member); err != nil {
				return nil, err
			}
			result.Assigned++
			continue
		}

		if member.DepartmentID == department.ID {
			result.Unchanged++
			continue
		}
		member.DepartmentID = department.ID
		member.UpdatedAt = time.Now()
		if err := s.repo.UpdateMember(ctx, member); err != nil {
			return nil, err
		}
		result.Updated++
	}
	return result, nil
}

func appendRosterError(result *types.DepartmentRosterImportResult, row int, identifier, message string) {
	if len(result.Errors) >= 200 {
		return
	}
	result.Errors = append(result.Errors, types.DepartmentRosterImportError{
		Row: row, Identifier: identifier, Message: message,
	})
}

func (s *departmentService) findRosterUser(ctx context.Context, record []string, emailCol, usernameCol, nameCol int) (*types.User, error) {
	fields := make([]string, 0, 3)
	for _, col := range []int{emailCol, usernameCol, nameCol} {
		if col >= 0 && col < len(record) && strings.TrimSpace(record[col]) != "" {
			fields = append(fields, strings.TrimSpace(record[col]))
		}
	}
	for _, field := range fields {
		if user, err := s.userRepo.GetUserByEmail(ctx, field); err == nil && user != nil {
			return user, nil
		}
		if user, err := s.userRepo.GetUserByEmail(ctx, strings.ToLower(field)); err == nil && user != nil {
			return user, nil
		}
		if user, err := s.userRepo.GetUserByUsername(ctx, field); err == nil && user != nil {
			return user, nil
		}
		users, err := s.userRepo.SearchUsers(ctx, field, 20)
		if err == nil {
			var exact []*types.User
			for _, user := range users {
				if strings.EqualFold(user.Email, field) || strings.EqualFold(user.Username, field) {
					exact = append(exact, user)
				}
			}
			if len(exact) == 1 {
				return exact[0], nil
			}
			if len(exact) > 1 {
				return nil, fmt.Errorf("匹配到多个用户：%s", field)
			}
		}
	}
	if len(fields) == 0 {
		return nil, errors.New("缺少邮箱/用户名")
	}
	return nil, fmt.Errorf("未找到用户：%s", strings.Join(fields, " / "))
}

func rosterIdentity(record []string, emailCol, usernameCol, nameCol int) string {
	for _, col := range []int{emailCol, usernameCol, nameCol} {
		if col >= 0 && col < len(record) && strings.TrimSpace(record[col]) != "" {
			return strings.TrimSpace(record[col])
		}
	}
	return ""
}

func parseRosterCSV(content string) ([][]string, error) {
	content = strings.TrimPrefix(content, "\uFEFF")
	if strings.TrimSpace(content) == "" {
		return nil, errors.New("file is empty")
	}
	delimiter := ','
	firstLine := content
	if idx := strings.IndexByte(content, '\n'); idx >= 0 {
		firstLine = content[:idx]
	}
	if !strings.Contains(firstLine, ",") {
		if strings.Contains(firstLine, "\t") {
			delimiter = '\t'
		} else if strings.Contains(firstLine, ";") {
			delimiter = ';'
		}
	}
	reader := csv.NewReader(strings.NewReader(content))
	reader.Comma = delimiter
	reader.FieldsPerRecord = -1
	reader.LazyQuotes = true
	reader.TrimLeadingSpace = true
	records, err := reader.ReadAll()
	if err != nil {
		return nil, err
	}
	return records, nil
}

func rowIsEmpty(record []string) bool {
	for _, cell := range record {
		if strings.TrimSpace(cell) != "" {
			return false
		}
	}
	return true
}

func normalizeHeader(s string) string {
	return strings.ToLower(strings.TrimSpace(strings.TrimPrefix(s, "\uFEFF")))
}

func findDepartmentColumn(headers []string) int {
	for index, header := range headers {
		h := normalizeHeader(header)
		switch h {
		case "部门", "部门名称", "所属部门", "部门路径", "部门全路径",
			"department", "department_path", "dept", "dept_path", "dept_name":
			return index
		}
	}
	return -1
}

func findDepartmentLevelColumns(headers []string) []int {
	columns := make([]int, 0, 3)
	seen := make(map[int]struct{}, 3)
	for _, prefix := range []string{"一级部门", "二级部门", "三级部门", "level1", "level2", "level3", "dept_level1", "dept_level2", "dept_level3"} {
		for index, header := range headers {
			if strings.Contains(normalizeHeader(header), prefix) {
				if _, exists := seen[index]; exists {
					break
				}
				seen[index] = struct{}{}
				columns = append(columns, index)
				break
			}
		}
	}
	return columns
}

func findHeaderColumn(headers []string, match func(string) bool) int {
	for index, header := range headers {
		if match(normalizeHeader(header)) {
			return index
		}
	}
	return -1
}

func normalizeDepartmentReference(value string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return ""
	}
	replacer := strings.NewReplacer("／", "/", "\\", "/", "＞", "/", ">", "/", "→", "/")
	value = replacer.Replace(value)
	parts := strings.Split(value, "/")
	cleaned := make([]string, 0, len(parts))
	for _, part := range parts {
		part = strings.TrimSpace(part)
		if part != "" {
			cleaned = append(cleaned, part)
		}
	}
	return strings.ToLower(strings.Join(cleaned, "/"))
}

func findDepartmentByReference(
	reference string,
	pathSet map[string]*types.Department,
	nameSet map[string][]*types.Department,
) *types.Department {
	key := normalizeDepartmentReference(reference)
	if key == "" {
		return nil
	}
	if department, ok := pathSet[key]; ok {
		return department
	}
	matches := nameSet[key]
	if len(matches) == 1 {
		return matches[0]
	}
	return nil
}
