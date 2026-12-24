package types

import "time"

// Department is one node in the company department tree.
//
// Every department owns exactly one shared space (an Organization). The
// organization_id is stored on the department so access checks can translate
// a user's department membership into shared-space visibility without
// duplicating the whole organization tree.
type Department struct {
	ID             string    `json:"id" gorm:"type:varchar(36);primaryKey"`
	Name           string    `json:"name" gorm:"type:varchar(255);not null"`
	ParentID       string    `json:"parent_id" gorm:"type:varchar(36);not null;default:'';index"`
	OrganizationID string    `json:"organization_id" gorm:"type:varchar(36);not null;default:'';index"`
	SortOrder      int       `json:"sort_order" gorm:"not null;default:0"`
	CreatedAt      time.Time `json:"created_at"`
	UpdatedAt      time.Time `json:"updated_at"`

	// Derived fields, filled by the department service for list/detail views.
	Path        string `json:"path" gorm:"-"`
	Level       int    `json:"level" gorm:"-"`
	MemberCount int64  `json:"member_count" gorm:"-"`
}

// TableName returns the table name for GORM.
func (Department) TableName() string { return "departments" }

// DepartmentMember assigns one user to one department. A user belongs to at
// most one department; importing the roster again moves the user when the
// department changes.
type DepartmentMember struct {
	ID           string    `json:"id" gorm:"type:varchar(36);primaryKey"`
	DepartmentID string    `json:"department_id" gorm:"type:varchar(36);not null;index"`
	UserID       string    `json:"user_id" gorm:"type:varchar(36);not null;uniqueIndex"`
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}

// TableName returns the table name for GORM.
func (DepartmentMember) TableName() string { return "department_members" }

// CreateDepartmentRequest creates a new node in the department tree.
type CreateDepartmentRequest struct {
	Name           string `json:"name" binding:"required,max=255"`
	ParentID       string `json:"parent_id"`
	SortOrder      int    `json:"sort_order"`
	OrganizationID string `json:"organization_id"`
}

// UpdateDepartmentRequest edits a department node. Nil fields keep their
// current value; an empty ParentID moves the department to the root.
type UpdateDepartmentRequest struct {
	Name           *string `json:"name"`
	ParentID       *string `json:"parent_id"`
	SortOrder      *int    `json:"sort_order"`
	OrganizationID *string `json:"organization_id"`
}

// ImportDepartmentRosterRequest is the request body for the CSV roster import.
type ImportDepartmentRosterRequest struct {
	CSV string `json:"csv" binding:"required"`
}

// DepartmentRosterImportError describes a roster row that could not be assigned.
type DepartmentRosterImportError struct {
	Row        int    `json:"row"`
	Identifier string `json:"identifier,omitempty"`
	Message    string `json:"message"`
}

// DepartmentRosterImportResult summarizes a roster import. Invalid rows do
// not abort the import: every valid row is applied and the problem rows are
// reported in Errors/Failed.
type DepartmentRosterImportResult struct {
	Total     int                           `json:"total"`
	Assigned  int                           `json:"assigned"`
	Updated   int                           `json:"updated"`
	Unchanged int                           `json:"unchanged"`
	Failed    int                           `json:"failed"`
	Errors    []DepartmentRosterImportError `json:"errors"`
}
