package handler

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"

	"github.com/Tencent/WeKnora/internal/application/service"
	apperrors "github.com/Tencent/WeKnora/internal/errors"
	"github.com/Tencent/WeKnora/internal/logger"
	"github.com/Tencent/WeKnora/internal/types"
	"github.com/Tencent/WeKnora/internal/types/interfaces"
)

// DepartmentHandler exposes the system-admin department tree and roster API.
type DepartmentHandler struct {
	service interfaces.DepartmentService
}

func NewDepartmentHandler(service interfaces.DepartmentService) *DepartmentHandler {
	return &DepartmentHandler{service: service}
}

func (h *DepartmentHandler) ListDepartments(c *gin.Context) {
	departments, err := h.service.ListDepartments(c.Request.Context())
	if err != nil {
		h.writeError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data": gin.H{
			"departments": departments,
			"total":       len(departments),
		},
	})
}

// ListDepartmentOrganizations returns the shared spaces that a department can
// link to. This is a lightweight option list rather than the full organization
// payload because the admin UI only needs identity and discovery flags.
func (h *DepartmentHandler) ListDepartmentOrganizations(c *gin.Context) {
	organizations, err := h.service.ListDepartmentsOrganizations(c.Request.Context())
	if err != nil {
		h.writeError(c, err)
		return
	}
	options := make([]gin.H, 0, len(organizations))
	for _, org := range organizations {
		options = append(options, gin.H{
			"id":               org.ID,
			"name":             org.Name,
			"description":      org.Description,
			"searchable":       org.Searchable,
			"require_approval": org.RequireApproval,
		})
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": gin.H{"organizations": options}})
}

func (h *DepartmentHandler) CreateDepartment(c *gin.Context) {
	var req types.CreateDepartmentRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.Error(apperrors.NewBadRequestError("Invalid request parameters").WithDetails(err.Error()))
		return
	}
	department, err := h.service.CreateDepartment(
		c.Request.Context(),
		c.GetString(types.UserIDContextKey.String()),
		c.GetUint64(types.TenantIDContextKey.String()),
		&req,
	)
	if err != nil {
		h.writeError(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"success": true, "data": department})
}

func (h *DepartmentHandler) UpdateDepartment(c *gin.Context) {
	var req types.UpdateDepartmentRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.Error(apperrors.NewBadRequestError("Invalid request parameters").WithDetails(err.Error()))
		return
	}
	department, err := h.service.UpdateDepartment(c.Request.Context(), c.Param("id"), &req)
	if err != nil {
		h.writeError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": department})
}

func (h *DepartmentHandler) DeleteDepartment(c *gin.Context) {
	if err := h.service.DeleteDepartment(c.Request.Context(), c.Param("id")); err != nil {
		h.writeError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "部门已删除；原部门共享空间已保留",
	})
}

func (h *DepartmentHandler) ImportRoster(c *gin.Context) {
	var req types.ImportDepartmentRosterRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.Error(apperrors.NewBadRequestError("Invalid request parameters").WithDetails(err.Error()))
		return
	}
	result, err := h.service.ImportRoster(c.Request.Context(), req.CSV)
	if err != nil {
		h.writeError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": result})
}

func (h *DepartmentHandler) writeError(c *gin.Context, err error) {
	if errors.Is(err, service.ErrDepartmentNameRequired) ||
		errors.Is(err, service.ErrDepartmentNotFound) ||
		errors.Is(err, service.ErrDepartmentParentNotFound) ||
		errors.Is(err, service.ErrDepartmentParentCycle) ||
		errors.Is(err, service.ErrDepartmentNameDuplicate) ||
		errors.Is(err, service.ErrDepartmentHasChildren) ||
		errors.Is(err, service.ErrDepartmentHasMembers) ||
		errors.Is(err, service.ErrDepartmentOrganizationNotFound) ||
		errors.Is(err, service.ErrDepartmentOrganizationBound) ||
		errors.Is(err, service.ErrInvalidDepartmentRoster) {
		c.Error(apperrors.NewBadRequestError(err.Error()))
		return
	}
	logger.Errorf(c.Request.Context(), "Department operation failed: %v", err)
	c.Error(apperrors.NewInternalServerError("Failed to process department request").WithDetails(err.Error()))
}
