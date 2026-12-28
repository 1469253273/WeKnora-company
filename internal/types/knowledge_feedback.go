package types

import "time"

// KnowledgeFeedback is a reader-submitted knowledge-quality report. It is
// tenant-owned operational data, not a knowledge-base document and never part
// of model context. StarMemory's DSH plugin submits reports from assistant
// messages; KB owners/readers can then turn them into curated knowledge.
type KnowledgeFeedback struct {
	ID             uint64      `json:"id" gorm:"primaryKey;autoIncrement"`
	TenantID       uint64      `json:"tenant_id" gorm:"not null;index:idx_knowledge_feedback_tenant_status,priority:1"`
	UserID         string      `json:"user_id" gorm:"type:varchar(160);not null;default:''"`
	SessionID      string      `json:"session_id" gorm:"type:varchar(128);not null;default:''"`
	MessageID      string      `json:"message_id" gorm:"type:varchar(128);not null;default:''"`
	QueryText      string      `json:"query" gorm:"type:text;not null;default:''"`
	Answer         string      `json:"answer" gorm:"type:text;not null;default:''"`
	Rating         string      `json:"rating" gorm:"type:varchar(16);not null;default:'unhelpful'"`
	Reason         string      `json:"reason" gorm:"type:varchar(32);not null;default:''"`
	Comment        string      `json:"comment" gorm:"type:text;not null;default:''"`
	SourceTitles   StringArray `json:"source_titles" gorm:"type:jsonb;not null;default:'[]'"`
	Status         string      `json:"status" gorm:"not null;type:varchar(16);default:'open';index:idx_knowledge_feedback_tenant_status,priority:2"`
	ResolutionNote string      `json:"resolution_note" gorm:"type:text;not null;default:''"`
	HandledBy      string      `json:"handled_by" gorm:"type:varchar(160);not null;default:''"`
	HandledAt      *time.Time  `json:"handled_at,omitempty"`
	CreatedAt      time.Time   `json:"created_at"`
	UpdatedAt      time.Time   `json:"updated_at"`
}

func (KnowledgeFeedback) TableName() string {
	return "knowledge_feedback"
}

const (
	FeedbackStatusOpen      = "open"
	FeedbackStatusResolved  = "resolved"
	FeedbackStatusDismissed = "dismissed"
)
