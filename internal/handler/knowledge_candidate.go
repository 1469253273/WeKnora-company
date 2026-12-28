package handler

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	apperrors "github.com/Tencent/WeKnora/internal/errors"
	"github.com/Tencent/WeKnora/internal/types"
)

type knowledgeCandidateCreateRequest struct {
	SourceType            string `json:"source_type"`
	SourceSessionID       string `json:"source_session_id"`
	SourceMessageID       string `json:"source_message_id"`
	FeedbackID            uint64 `json:"feedback_id"`
	Title                 string `json:"title"`
	Content               string `json:"content"`
	TargetKnowledgeBaseID string `json:"target_knowledge_base_id"`
}

type knowledgeCandidateUpdateRequest struct {
	Title                 *string `json:"title"`
	Content               *string `json:"content"`
	TargetKnowledgeBaseID *string `json:"target_knowledge_base_id"`
	Status                *string `json:"status"`
	KnowledgeID           *string `json:"knowledge_id"`
	ReviewNote            *string `json:"review_note"`
}

func knowledgeCandidateDedupeKey(content string) string {
	normalized := strings.Join(strings.Fields(strings.ToLower(content)), " ")
	sum := sha256.Sum256([]byte(normalized))
	return hex.EncodeToString(sum[:])
}

// CreateKnowledgeCandidate accepts an auto-captured turn or a promoted
// feedback item. New candidates always start pending; exact-content duplicates
// of an existing pending candidate return that candidate instead.
func (h *KnowledgeFeedbackHandler) CreateKnowledgeCandidate(c *gin.Context) {
	tenantID, ok := feedbackTenantID(c)
	if !ok {
		return
	}
	actorID := feedbackActorID(c.Request.Context())
	var req knowledgeCandidateCreateRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.Error(apperrors.NewValidationError("Invalid request data").WithDetails(err.Error()))
		return
	}
	req.SourceType = strings.ToLower(strings.TrimSpace(req.SourceType))
	if req.SourceType == "" {
		req.SourceType = "auto_archive"
	}
	if req.SourceType != "auto_archive" && req.SourceType != "feedback" && req.SourceType != "manual" {
		c.Error(apperrors.NewValidationError("Unknown candidate source_type"))
		return
	}
	req.Title = strings.TrimSpace(req.Title)
	req.Content = strings.TrimSpace(req.Content)
	req.TargetKnowledgeBaseID = strings.TrimSpace(req.TargetKnowledgeBaseID)
	if req.Title == "" {
		c.Error(apperrors.NewValidationError("title is required"))
		return
	}
	if req.Content == "" {
		c.Error(apperrors.NewValidationError("content is required"))
		return
	}
	if feedbackTooLong(c, "title", req.Title, 300) || feedbackTooLong(c, "content", req.Content, 50000) {
		return
	}
	if feedbackTooLong(c, "source_session_id", req.SourceSessionID, 128) || feedbackTooLong(c, "source_message_id", req.SourceMessageID, 128) {
		return
	}
	dedupeKey := knowledgeCandidateDedupeKey(req.Content)
	var existing types.KnowledgeCandidate
	err := h.db.WithContext(c.Request.Context()).Where(
		"tenant_id = ? AND dedupe_key = ? AND status = ?", tenantID, dedupeKey, types.CandidateStatusPending,
	).Order("id DESC").First(&existing).Error
	if err == nil {
		c.JSON(http.StatusOK, gin.H{"success": true, "data": existing, "duplicate": true})
		return
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		c.Error(apperrors.NewInternalServerError("Failed to check knowledge candidate duplicates"))
		return
	}
	row := &types.KnowledgeCandidate{
		TenantID: tenantID, UserID: actorID,
		SourceType: req.SourceType, SourceSessionID: strings.TrimSpace(req.SourceSessionID),
		SourceMessageID: strings.TrimSpace(req.SourceMessageID), FeedbackID: req.FeedbackID,
		Title: req.Title, Content: req.Content, TargetKnowledgeBaseID: req.TargetKnowledgeBaseID,
		DedupeKey: dedupeKey, Status: types.CandidateStatusPending,
	}
	if err := h.db.WithContext(c.Request.Context()).Create(row).Error; err != nil {
		c.Error(apperrors.NewInternalServerError("Failed to create knowledge candidate"))
		return
	}
	c.JSON(http.StatusCreated, gin.H{"success": true, "data": row})
}

// ListKnowledgeCandidates returns the review inbox.
func (h *KnowledgeFeedbackHandler) ListKnowledgeCandidates(c *gin.Context) {
	tenantID, ok := feedbackTenantID(c)
	if !ok {
		return
	}
	limit := 30
	offset := 0
	if raw := strings.TrimSpace(c.Query("limit")); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil && parsed > 0 {
			limit = min(parsed, 100)
		}
	}
	if raw := strings.TrimSpace(c.Query("offset")); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil && parsed >= 0 {
			offset = parsed
		}
	}
	query := h.db.WithContext(c.Request.Context()).Model(&types.KnowledgeCandidate{}).Where("tenant_id = ?", tenantID)
	status := strings.ToLower(strings.TrimSpace(c.Query("status")))
	if status != "" {
		if status != types.CandidateStatusPending && status != types.CandidateStatusApproved &&
			status != types.CandidateStatusRejected && status != types.CandidateStatusMerged {
			c.Error(apperrors.NewValidationError("Unknown candidate status"))
			return
		}
		query = query.Where("status = ?", status)
	}
	var total int64
	if err := query.Count(&total).Error; err != nil {
		c.Error(apperrors.NewInternalServerError("Failed to count knowledge candidates"))
		return
	}
	items := make([]types.KnowledgeCandidate, 0)
	if err := query.Order("id DESC").Limit(limit).Offset(offset).Find(&items).Error; err != nil {
		c.Error(apperrors.NewInternalServerError("Failed to load knowledge candidates"))
		return
	}
	counts := map[string]int64{}
	var rows []struct {
		Status string
		Total  int64
	}
	if err := h.db.WithContext(c.Request.Context()).Model(&types.KnowledgeCandidate{}).
		Select("status, COUNT(*) AS total").Where("tenant_id = ?", tenantID).
		Group("status").Scan(&rows).Error; err == nil {
		for _, row := range rows {
			counts[row.Status] = row.Total
		}
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": gin.H{
		"items": items, "total": total, "limit": limit, "offset": offset, "counts": counts,
	}})
}

// UpdateKnowledgeCandidate changes review metadata or edits. Approval must
// carry the knowledge document id created by the caller so the candidate
// cannot masquerade as published without a destination.
func (h *KnowledgeFeedbackHandler) UpdateKnowledgeCandidate(c *gin.Context) {
	tenantID, ok := feedbackTenantID(c)
	if !ok {
		return
	}
	id, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil || id == 0 {
		c.Error(apperrors.NewBadRequestError("Invalid candidate id"))
		return
	}
	var req knowledgeCandidateUpdateRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.Error(apperrors.NewValidationError("Invalid request data").WithDetails(err.Error()))
		return
	}
	var current types.KnowledgeCandidate
	if err := h.db.WithContext(c.Request.Context()).Where("id = ? AND tenant_id = ?", id, tenantID).First(&current).Error; err != nil {
		c.Error(apperrors.NewNotFoundError("Knowledge candidate not found"))
		return
	}
	updates := map[string]any{}
	if req.Title != nil {
		title := strings.TrimSpace(*req.Title)
		if feedbackTooLong(c, "title", title, 300) {
			return
		}
		updates["title"] = title
	}
	if req.Content != nil {
		content := strings.TrimSpace(*req.Content)
		if feedbackTooLong(c, "content", content, 50000) {
			return
		}
		updates["content"] = content
		updates["dedupe_key"] = knowledgeCandidateDedupeKey(content)
	}
	if req.TargetKnowledgeBaseID != nil {
		updates["target_knowledge_base_id"] = strings.TrimSpace(*req.TargetKnowledgeBaseID)
	}
	if req.KnowledgeID != nil {
		updates["knowledge_id"] = strings.TrimSpace(*req.KnowledgeID)
	}
	if req.ReviewNote != nil {
		if feedbackTooLong(c, "review_note", *req.ReviewNote, 4000) {
			return
		}
		updates["review_note"] = *req.ReviewNote
	}
	if req.Status != nil {
		status := strings.ToLower(strings.TrimSpace(*req.Status))
		switch status {
		case types.CandidateStatusPending:
			updates["status"] = status
			updates["reviewed_by"] = ""
			updates["reviewed_at"] = nil
		case types.CandidateStatusApproved, types.CandidateStatusRejected, types.CandidateStatusMerged:
			updates["status"] = status
			updates["reviewed_by"] = feedbackActorID(c.Request.Context())
			updates["reviewed_at"] = time.Now()
		default:
			c.Error(apperrors.NewValidationError("Unknown candidate status"))
			return
		}
	}
	if len(updates) == 0 {
		c.Error(apperrors.NewValidationError("No candidate fields to update"))
		return
	}
	if req.Status != nil && strings.ToLower(strings.TrimSpace(*req.Status)) == types.CandidateStatusApproved {
		knowledgeID := current.KnowledgeID
		if req.KnowledgeID != nil {
			knowledgeID = strings.TrimSpace(*req.KnowledgeID)
		}
		if knowledgeID == "" {
			c.Error(apperrors.NewValidationError("knowledge_id is required to approve a candidate"))
			return
		}
	}
	if err := h.db.WithContext(c.Request.Context()).Model(&types.KnowledgeCandidate{}).
		Where("id = ? AND tenant_id = ?", id, tenantID).Updates(updates).Error; err != nil {
		c.Error(apperrors.NewInternalServerError("Failed to update knowledge candidate"))
		return
	}
	var updated types.KnowledgeCandidate
	if err := h.db.WithContext(c.Request.Context()).First(&updated, "id = ? AND tenant_id = ?", id, tenantID).Error; err != nil {
		c.Error(apperrors.NewInternalServerError("Failed to load updated knowledge candidate"))
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": updated})
}
