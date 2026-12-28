package middleware

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/Tencent/WeKnora/internal/types"
	"github.com/Tencent/WeKnora/internal/types/interfaces"
	"github.com/gin-gonic/gin"
)

type apiKeyOwnerUserStub struct {
	interfaces.UserService
	byID map[string]*types.User
}

func (s *apiKeyOwnerUserStub) GetUserByID(_ context.Context, id string) (*types.User, error) {
	return s.byID[id], nil
}

func (s *apiKeyOwnerUserStub) GetUserByTenantID(context.Context, uint64) (*types.User, error) {
	return nil, nil
}

func TestAPIKeyOwnerIdentityDrivesDepartmentAndMemorySubject(t *testing.T) {
	gin.SetMode(gin.TestMode)
	rec := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(rec)
	c.Request = httptest.NewRequest(http.MethodGet, "/api/v1/knowledge-bases", nil)

	tenantID := uint64(42)
	owner := &types.User{ID: "u-owner", TenantID: tenantID, IsActive: true}
	userSvc := &apiKeyOwnerUserStub{byID: map[string]*types.User{owner.ID: owner}}
	members := newFakeMemberService()
	members.seedActive(owner.ID, tenantID, types.TenantRoleContributor)
	key := &types.TenantAPIKey{
		ID:           7,
		TenantID:     &tenantID,
		ScopeType:    types.APIKeyScopeTenant,
		OwnerUserID:  owner.ID,
		Capabilities: types.StringArray{string(types.APIKeyCapabilityRetrieve)},
	}
	attachAPIKeyAuthContext(c, &fakeTenantService{tenant: &types.Tenant{ID: tenantID}}, userSvc, members, tenantID, key)
	if c.IsAborted() {
		t.Fatalf("owner-bound key unexpectedly aborted: %d %s", rec.Code, rec.Body.String())
	}
	ctx := c.Request.Context()
	if got, ok := types.UserIDFromContext(ctx); !ok || got != owner.ID {
		t.Fatalf("UserIDFromContext = %q, ok=%v; want owner %q", got, ok, owner.ID)
	}
	principal, ok := types.PrincipalFromContext(ctx)
	if !ok || principal.Type != types.PrincipalWebUser || principal.ID != owner.ID {
		t.Fatalf("principal = %#v, ok=%v; want web user %q", principal, ok, owner.ID)
	}
	scope, ok := types.TenantAPIKeyScopeFromContext(ctx)
	if !ok || scope.KeyID != key.ID || scope.FullAccess {
		t.Fatalf("API key scope changed: %#v, ok=%v", scope, ok)
	}
}

func TestAPIKeyOwnerMustStillBeAnActiveMember(t *testing.T) {
	gin.SetMode(gin.TestMode)
	rec := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(rec)
	c.Request = httptest.NewRequest(http.MethodGet, "/api/v1/knowledge-bases", nil)

	tenantID := uint64(42)
	owner := &types.User{ID: "u-removed", TenantID: tenantID, IsActive: true}
	userSvc := &apiKeyOwnerUserStub{byID: map[string]*types.User{owner.ID: owner}}
	key := &types.TenantAPIKey{ID: 8, TenantID: &tenantID, ScopeType: types.APIKeyScopeTenant, OwnerUserID: owner.ID}
	attachAPIKeyAuthContext(c, &fakeTenantService{tenant: &types.Tenant{ID: tenantID}}, userSvc, newFakeMemberService(), tenantID, key)
	if !c.IsAborted() || rec.Code != http.StatusUnauthorized {
		t.Fatalf("inactive member key: aborted=%v status=%d body=%s", c.IsAborted(), rec.Code, rec.Body.String())
	}
}
