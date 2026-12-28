package router

import (
	"github.com/gin-gonic/gin"

	"github.com/Tencent/WeKnora/internal/handler"
)

// RegisterKnowledgeFeedbackRoutes exposes the knowledge-gap inbox used by the
// DSH StarMemory plugin. Submission is available to any workspace reader; the
// list and workflow update are read by people who can already use the KB.
func RegisterKnowledgeFeedbackRoutes(r *gin.RouterGroup, feedbackHandler *handler.KnowledgeFeedbackHandler, g *rbacGuards) {
	if feedbackHandler == nil {
		return
	}
	feedbackGroup := g.apiKeyGroup(r.Group("/knowledge-feedback", g.Viewer()), apiKeyRetrieve(apiKeyFullAccess()))
	{
		feedbackGroup.POST("", feedbackHandler.SubmitKnowledgeFeedback)
		feedbackGroup.GET("", feedbackHandler.ListKnowledgeFeedback)
		feedbackGroup.PATCH("/:id", feedbackHandler.UpdateKnowledgeFeedback)
	}
	candidateGroup := g.apiKeyGroup(r.Group("/knowledge-candidates", g.Viewer()), apiKeyRetrieve(apiKeyFullAccess()))
	{
		candidateGroup.POST("", feedbackHandler.CreateKnowledgeCandidate)
		candidateGroup.GET("", feedbackHandler.ListKnowledgeCandidates)
		candidateGroup.PATCH("/:id", feedbackHandler.UpdateKnowledgeCandidate)
	}
}
