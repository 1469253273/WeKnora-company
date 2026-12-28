package handler

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/Tencent/WeKnora/internal/middleware"
	"github.com/Tencent/WeKnora/internal/types"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func newKnowledgeFeedbackTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	db, err := gorm.Open(sqlite.Open("file:"+strings.ReplaceAll(t.Name(), "/", "_")+"?mode=memory&cache=shared"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&types.KnowledgeFeedback{}, &types.KnowledgeCandidate{}))
	return db
}

func feedbackRouterWithTenant(h *KnowledgeFeedbackHandler, tenantID uint64, principal types.Principal) *gin.Engine {
	r := gin.New()
	r.Use(middleware.ErrorHandler())
	r.Use(func(c *gin.Context) {
		ctx := context.WithValue(c.Request.Context(), types.TenantIDContextKey, tenantID)
		ctx = types.WithPrincipal(ctx, principal)
		c.Request = c.Request.WithContext(ctx)
		c.Next()
	})
	r.POST("/feedback", h.SubmitKnowledgeFeedback)
	r.GET("/feedback", h.ListKnowledgeFeedback)
	r.PATCH("/feedback/:id", h.UpdateKnowledgeFeedback)
	r.POST("/candidates", h.CreateKnowledgeCandidate)
	r.GET("/candidates", h.ListKnowledgeCandidates)
	r.PATCH("/candidates/:id", h.UpdateKnowledgeCandidate)
	return r
}

func TestKnowledgeCandidateReviewLifecycle(t *testing.T) {
	gin.SetMode(gin.TestMode)
	h := NewKnowledgeFeedbackHandler(newKnowledgeFeedbackTestDB(t))
	r := feedbackRouterWithTenant(h, 7, types.Principal{Type: types.PrincipalWebUser, ID: "u-1"})

	body := `{"source_type":"auto_archive","title":"报销流程","content":"提交申请后由财务审批。",
		"target_knowledge_base_id":"kb-1","source_session_id":"s-1"}`
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/candidates", strings.NewReader(body)))
	require.Equal(t, http.StatusCreated, w.Code, w.Body.String())
	require.Contains(t, w.Body.String(), `"status":"pending"`)

	// Exact pending content dedupes instead of creating another inbox item.
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/candidates", strings.NewReader(body)))
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	require.Contains(t, w.Body.String(), `"duplicate":true`)

	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPatch, "/candidates/1", strings.NewReader(`{"status":"approved"}`)))
	require.Equal(t, http.StatusBadRequest, w.Code, w.Body.String())

	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPatch, "/candidates/1",
		strings.NewReader(`{"status":"approved","knowledge_id":"doc-1","review_note":"审核通过"}`)))
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	require.Contains(t, w.Body.String(), `"status":"approved"`)
	require.Contains(t, w.Body.String(), `"knowledge_id":"doc-1"`)

	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/candidates?status=pending", nil))
	require.Contains(t, w.Body.String(), `"total":0`)
}

func TestKnowledgeFeedbackSubmitListAndResolve(t *testing.T) {
	gin.SetMode(gin.TestMode)
	db := newKnowledgeFeedbackTestDB(t)
	h := NewKnowledgeFeedbackHandler(db)
	r := feedbackRouterWithTenant(h, 7, types.Principal{Type: types.PrincipalWebUser, ID: "u-1"})

	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/feedback", strings.NewReader(`{
		"session_id":"s-1","message_id":"m-1","query":"报销怎么走？","answer":"我不确定。",
		"rating":"unhelpful","reason":"no_result","comment":"没有找到流程","source_titles":["报销手册"]
	}`)))
	require.Equal(t, http.StatusCreated, w.Code, w.Body.String())
	var created struct {
		Success bool                    `json:"success"`
		Data    types.KnowledgeFeedback `json:"data"`
	}
	require.NoError(t, json.Unmarshal(w.Body.Bytes(), &created))
	require.True(t, created.Success)
	require.Equal(t, "s-1", created.Data.SessionID)
	require.Equal(t, "open", created.Data.Status)
	require.Equal(t, "web_user:u-1", created.Data.UserID)
	require.Equal(t, types.StringArray{"报销手册"}, created.Data.SourceTitles)

	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/feedback?status=open", nil))
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	require.Contains(t, w.Body.String(), `"total":1`)
	require.Contains(t, w.Body.String(), `"open":1`)

	w = httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPatch, "/feedback/1", strings.NewReader(`{"status":"resolved","resolution_note":"补了报销流程"}`))
	r.ServeHTTP(w, req)
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	require.Contains(t, w.Body.String(), `"status":"resolved"`)
	require.Contains(t, w.Body.String(), `"resolution_note":"补了报销流程"`)

	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/feedback?status=open", nil))
	require.Contains(t, w.Body.String(), `"total":0`)
}
