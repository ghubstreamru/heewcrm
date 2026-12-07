/**
 * Heew CRM - OpenID Connect & SSO Routes Registration
 */

export function registerOidcRoutes({ app, db, oidcService, requireSuperAdmin }) {
  // 1. OIDC Discovery Endpoint
  app.get("/.well-known/openid-configuration", (req, res) => {
    res.json(oidcService.getDiscovery(req));
  });

  // 2. JWKS Public Keys Endpoint
  app.get("/api/oauth/jwks.json", (req, res) => {
    res.json(oidcService.getJwks());
  });

  // 3. Authorization Endpoint (SSO Authorize Flow)
  app.get("/api/oauth/authorize", async (req, res, next) => {
    try {
      await oidcService.authorize(req, res);
    } catch (error) {
      next(error);
    }
  });

  // 4. Token Exchange & Refresh Endpoint
  app.post("/api/oauth/token", async (req, res, next) => {
    try {
      await oidcService.token(req, res);
    } catch (error) {
      next(error);
    }
  });

  // 5. UserInfo Endpoints (GET and POST)
  app.get("/api/oauth/userinfo", async (req, res, next) => {
    try {
      await oidcService.userInfo(req, res);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/oauth/userinfo", async (req, res, next) => {
    try {
      await oidcService.userInfo(req, res);
    } catch (error) {
      next(error);
    }
  });

  // 6. Token Revocation (RFC 7009)
  app.post("/api/oauth/revoke", async (req, res, next) => {
    try {
      await oidcService.revoke(req, res);
    } catch (error) {
      next(error);
    }
  });

  // 7. RP-Initiated Single Logout
  app.get("/api/oauth/logout", async (req, res, next) => {
    try {
      await oidcService.logout(req, res);
    } catch (error) {
      next(error);
    }
  });

  // 8. Super Admin OAuth Clients Management (Backoffice)
  if (requireSuperAdmin) {
    app.get("/api/admin/oauth-clients", ...requireSuperAdmin, async (req, res, next) => {
      try {
        const clients = await db.all(
          "SELECT id, client_id, name, redirect_uris_json, allowed_scopes_json, is_trusted, is_active, created_at FROM oauth_clients ORDER BY id DESC"
        );
        res.json({
          clients: clients.map((c) => ({
            ...c,
            redirect_uris: JSON.parse(c.redirect_uris_json || "[]"),
            allowed_scopes: JSON.parse(c.allowed_scopes_json || "[]"),
          })),
        });
      } catch (error) {
        next(error);
      }
    });
  }
}
