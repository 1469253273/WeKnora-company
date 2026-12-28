package types

import "time"

// KnowledgeCandidate is a reviewable note proposed by automatic capture or
// reader feedback. It is not searchable until a reviewer approves it; approval
// creates an ordinary manual knowledge document in the target KB.
type KnowledgeCandidate struct {
	ID                    uint64     `json:"id" gorm:"primaryKey;autoIncrement"`
	TenantID              uint64     `json:"tenant_id" gorm:"not null;index:idx_knowledge_candidates_tenant_status,priority:1"`
	UserID                string     `json:"user_id" gorm:"type:varchar(160);not null;default:''"`
	SourceType            string     `json:"source_type" gorm:"type:varchar(24);not null;default:'auto_archive'"`
	SourceSessionID       string     `json:"source_session_id" gorm:"type:varchar(128);not null;default:''"`
	SourceMessageID       string     `json:"source_message_id" gorm:"type:varchar(128);not null;default:''"`
	FeedbackID            uint64     `json:"feedback_id,omitempty" gorm:"index"`
	Title                 string     `json:"title" gorm:"type:varchar(300);not null;default:''"`
	Content               string     `json:"content" gorm:"type:text;not null;default:''"`
	TargetKnowledgeBaseID string     `json:"target_knowledge_base_id" gorm:"type:varchar(64);not null;default:''"`
	DedupeKey             string     `json:"dedupe_key" gorm:"type:varchar(64);not null;default:''"`
	Status                string     `json:"status" gorm:"not null;type:varchar(16);default:'pending';index:idx_knowledge_candidates_tenant_status,priority:2"`
	KnowledgeID           string     `json:"knowledge_id,omitempty" gorm:"type:varchar(64);not null;default:''"`
	ReviewNote            string     `json:"review_note" gorm:"type:text;not null;default:''"`
	ReviewedBy            string     `json:"reviewed_by" gorm:"type:varchar(160);not null;default:''"`
	ReviewedAt            *time.Time `json:"reviewed_at,omitempty"`
	CreatedAt             time.Time  `json:"created_at"`
	UpdatedAt             time.Time  `json:"updated_at"`
}

func (KnowledgeCandidate) TableName() string {
	return "knowledge_candidates"
}

const (
	CandidateStatusPending  = "pending"
	CandidateStatusApproved = "approved"
	CandidateStatusRejected = "rejected"
	CandidateStatusMerged   = "merged"
)
