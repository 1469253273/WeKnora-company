package router

import (
	"github.com/gin-gonic/gin"

	"github.com/Tencent/WeKnora/internal/handler"
)

// RegisterDepartmentAdminRoutes mounts the system-admin department tree and
// roster endpoints. Registration is kept in a separate function so the
// existing system-admin route tests do not need to construct a department
// handler. In the running app the handler is always provided by DI.
func RegisterDepartmentAdminRoutes(
	r *gin.RouterGroup,
	departmentHandler *handler.DepartmentHandler,
	g *rbacGuards,
) {
	if departmentHandler == nil {
		return
	}
	departmentRoutes := r.Group("/system/admin/departments", g.SystemAdmin())
	{
		departmentRoutes.GET("", departmentHandler.ListDepartments)
		departmentRoutes.GET("/organizations", departmentHandler.ListDepartmentOrganizations)
		departmentRoutes.POST("", departmentHandler.CreateDepartment)
		departmentRoutes.PUT("/:id", departmentHandler.UpdateDepartment)
		departmentRoutes.DELETE("/:id", departmentHandler.DeleteDepartment)
		departmentRoutes.POST("/import-roster", departmentHandler.ImportRoster)
	}
}
