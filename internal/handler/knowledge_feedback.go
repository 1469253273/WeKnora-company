package handler

import (
	"context"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	apperrors "github.com/Tencent/WeKnora/internal/errors"
	"github.com/Tencent/WeKnora/internal/types"
)

// KnowledgeFeedbackHandler stores the reader feedback that powers the
// knowledge-gap inbox. Feedback is workflow data only: it is not embedded,
// indexed, or injected into an answer.
type KnowledgeFeedbackHandler struct {
	db *gorm.DB
}

func NewKnowledgeFeedbackHandler(db *gorm.DB) *KnowledgeFeedbackHandler {
	return &KnowledgeFeedbackHandler{db: db}
}

type knowledgeFeedbackSubmitRequest struct {
	SessionID    string   `json:"session_id"`
	MessageID    string   `json:"message_id"`
	Query        string   `json:"query"`
	Answer       string   `json:"answer"`
	Rating       string   `json:"rating"`
	Reason       string   `json:"reason"`
	Comment      string   `json:"comment"`
	SourceTitles []string `json:"source_titles"`
}

type knowledgeFeedbackUpdateRequest struct {
	Status         *string `json:"status"`
	ResolutionNote *string `json:"resolution_note"`
}

func feedbackActorID(ctx context.Context) string {
	if principal, ok := types.PrincipalFromContext(ctx); ok {
		return principal.StorageID()
	}
	if userID, ok := types.UserIDFromContext(ctx); ok {
		return userID
	}
	return ""
}

func feedbackTenantID(c *gin.Context) (uint64, bool) {
	tenantID, ok := types.TenantIDFromContext(c.Request.Context())
	if !ok || tenantID == 0 {
		c.Error(apperrors.NewUnauthorizedError("Workspace context is required"))
		return 0, false
	}
	return tenantID, true
}

func feedbackTooLong(c *gin.Context, field, value string, max int) bool {
	if utf8.RuneCountInString(value) <= max {
		return false
	}
	c.Error(apperrors.NewValidationError(field + " is too long"))
	return true
}

// SubmitKnowledgeFeedback stores one feedback item for the current tenant
// and authenticated caller.
func (h *KnowledgeFeedbackHandler) SubmitKnowledgeFeedback(c *gin.Context) {
	tenantID, ok := feedbackTenantID(c)
	if !ok {
		return
	}
	actorID := feedbackActorID(c.Request.Context())
	if actorID == "" {
		c.Error(apperrors.NewUnauthorizedError("Caller identity is required"))
		return
	}
	var req knowledgeFeedbackSubmitRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.Error(apperrors.NewValidationError("Invalid request data").WithDetails(err.Error()))
		return
	}
	req.SessionID = strings.TrimSpace(req.SessionID)
	req.MessageID = strings.TrimSpace(req.MessageID)
	req.Rating = strings.ToLower(strings.TrimSpace(req.Rating))
	req.Reason = strings.ToLower(strings.TrimSpace(req.Reason))
	if req.Rating == "" {
		req.Rating = "unhelpful"
	}
	if req.Rating != "helpful" && req.Rating != "unhelpful" {
		c.Error(apperrors.NewValidationError("rating must be helpful or unhelpful"))
		return
	}
	if req.Reason != "" && !validFeedbackReason(req.Reason) {
		c.Error(apperrors.NewValidationError("Unknown feedback reason"))
		return
	}
	for field, value := range map[string]string{
		"session_id": req.SessionID, "message_id": req.MessageID,
		"query": req.Query, "answer": req.Answer, "comment": req.Comment,
	} {
		if feedbackTooLong(c, field, value, map[string]int{
			"session_id": 128, "message_id": 128, "query": 16000, "answer": 50000, "comment": 4000,
		}[field]) {
			return
		}
	}
	if strings.TrimSpace(req.Query) == "" && strings.TrimSpace(req.Answer) == "" {
		c.Error(apperrors.NewValidationError("query or answer is required"))
		return
	}
	sourceTitles := types.StringArray(nil)
	for _, title := range req.SourceTitles {
		title = strings.TrimSpace(title)
		if title != "" && len(sourceTitles) < 20 {
			sourceTitles = append(sourceTitles, title)
		}
	}
	row := &types.KnowledgeFeedback{
		TenantID: tenantID, UserID: actorID,
		SessionID: req.SessionID, MessageID: req.MessageID,
		QueryText: req.Query, Answer: req.Answer,
		Rating: req.Rating, Reason: req.Reason, Comment: req.Comment,
		SourceTitles: sourceTitles, Status: types.FeedbackStatusOpen,
	}
	if err := h.db.WithContext(c.Request.Context()).Create(row).Error; err != nil {
		c.Error(apperrors.NewInternalServerError("Failed to save knowledge feedback"))
		return
	}
	c.JSON(http.StatusCreated, gin.H{"success": true, "data": row})
}

func validFeedbackReason(reason string) bool {
	switch reason {
	case "no_result", "inaccurate", "outdated", "incomplete", "permission", "other":
		return true
	default:
		return false
	}
}

// ListKnowledgeFeedback returns the workspace feedback inbox, newest first.
func (h *KnowledgeFeedbackHandler) ListKnowledgeFeedback(c *gin.Context) {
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
	query := h.db.WithContext(c.Request.Context()).Model(&types.KnowledgeFeedback{}).Where("tenant_id = ?", tenantID)
	status := strings.ToLower(strings.TrimSpace(c.Query("status")))
	if status != "" {
		if status != types.FeedbackStatusOpen && status != types.FeedbackStatusResolved && status != types.FeedbackStatusDismissed {
			c.Error(apperrors.NewValidationError("Unknown feedback status"))
			return
		}
		query = query.Where("status = ?", status)
	}
	if search := strings.TrimSpace(c.Query("q")); search != "" {
		pattern := "%" + strings.ToLower(search) + "%"
		query = query.Where("LOWER(query_text) LIKE ? OR LOWER(comment) LIKE ?", pattern, pattern)
	}
	var total int64
	if err := query.Count(&total).Error; err != nil {
		c.Error(apperrors.NewInternalServerError("Failed to count knowledge feedback"))
		return
	}
	items := make([]types.KnowledgeFeedback, 0)
	if err := query.Order("id DESC").Limit(limit).Offset(offset).Find(&items).Error; err != nil {
		c.Error(apperrors.NewInternalServerError("Failed to load knowledge feedback"))
		return
	}
	counts := map[string]int64{
		types.FeedbackStatusOpen: 0, types.FeedbackStatusResolved: 0, types.FeedbackStatusDismissed: 0,
	}
	var rows []struct {
		Status string
		Total  int64
	}
	if err := h.db.WithContext(c.Request.Context()).Model(&types.KnowledgeFeedback{}).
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

// UpdateKnowledgeFeedback changes the workflow state of one feedback item.
func (h *KnowledgeFeedbackHandler) UpdateKnowledgeFeedback(c *gin.Context) {
	tenantID, ok := feedbackTenantID(c)
	if !ok {
		return
	}
	id, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil || id == 0 {
		c.Error(apperrors.NewBadRequestError("Invalid feedback id"))
		return
	}
	var req knowledgeFeedbackUpdateRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.Error(apperrors.NewValidationError("Invalid request data").WithDetails(err.Error()))
		return
	}
	if req.Status == nil && req.ResolutionNote == nil {
		c.Error(apperrors.NewValidationError("status or resolution_note is required"))
		return
	}
	updates := map[string]any{}
	if req.Status != nil {
		status := strings.ToLower(strings.TrimSpace(*req.Status))
		if status != types.FeedbackStatusOpen && status != types.FeedbackStatusResolved && status != types.FeedbackStatusDismissed {
			c.Error(apperrors.NewValidationError("Unknown feedback status"))
			return
		}
		updates["status"] = status
		if status == types.FeedbackStatusOpen {
			updates["handled_by"] = ""
			updates["handled_at"] = nil
		} else {
			updates["handled_by"] = feedbackActorID(c.Request.Context())
			updates["handled_at"] = time.Now()
		}
	}
	if req.ResolutionNote != nil {
		if feedbackTooLong(c, "resolution_note", *req.ResolutionNote, 4000) {
			return
		}
		updates["resolution_note"] = *req.ResolutionNote
	}
	result := h.db.WithContext(c.Request.Context()).Model(&types.KnowledgeFeedback{}).
		Where("id = ? AND tenant_id = ?", id, tenantID).Updates(updates)
	if result.Error != nil {
		c.Error(apperrors.NewInternalServerError("Failed to update knowledge feedback"))
		return
	}
	if result.RowsAffected == 0 {
		c.Error(apperrors.NewNotFoundError("Knowledge feedback not found"))
		return
	}
	var updated types.KnowledgeFeedback
	if err := h.db.WithContext(c.Request.Context()).First(&updated, "id = ? AND tenant_id = ?", id, tenantID).Error; err != nil {
		c.Error(apperrors.NewInternalServerError("Failed to load updated knowledge feedback"))
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": updated})
}
