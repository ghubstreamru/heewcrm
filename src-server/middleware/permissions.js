export const PLATFORM_ROLES = [
  'super_admin',
  'tech_support_l1',
  'tech_support_l2',
  'tech_support_l3'
];

export function isPlatformStaff(role) {
  return PLATFORM_ROLES.includes(role);
}

export function createRoleGuards(requireSession, { onAccessDenied } = {}) {
  function requireRoles(...roles) {
    return [requireSession, (req, res, next) => {
      if (!roles.includes(req.currentUser.role)) {
        if (typeof onAccessDenied === 'function') {
          try {
            onAccessDenied(req, {
              reason: 'role_mismatch',
              requiredRoles: roles,
              actualRole: req.currentUser?.role,
            });
          } catch {
            // ignore
          }
        }
        return res.status(403).json({ error: 'Недостаточно прав для этого действия' });
      }
      return next();
    }];
  }

  function requirePermission(permission) {
    return [requireSession, (req, res, next) => {
      if (!req.currentUser.permissions?.includes(permission)) {
        if (typeof onAccessDenied === 'function') {
          try {
            onAccessDenied(req, {
              reason: 'permission_missing',
              requiredPermission: permission,
              actualRole: req.currentUser?.role,
            });
          } catch {
            // ignore
          }
        }
        return res.status(403).json({ error: 'Недостаточно прав для этого действия', permission });
      }
      return next();
    }];
  }

  function requireAnyPermission(...permissions) {
    return [requireSession, (req, res, next) => {
      if (!permissions.some((permission) => req.currentUser.permissions?.includes(permission))) {
        if (typeof onAccessDenied === 'function') {
          try {
            onAccessDenied(req, {
              reason: 'any_permission_missing',
              requiredPermissions: permissions,
              actualRole: req.currentUser?.role,
            });
          } catch {
            // ignore
          }
        }
        return res.status(403).json({ error: 'Недостаточно прав для этого действия', permissions });
      }
      return next();
    }];
  }

  return {
    requireRoles,
    requirePermission,
    requireAnyPermission,
    requireSuperAdmin: requireRoles('super_admin'),
    requireSupportL3: requireRoles('super_admin', 'tech_support_l3'),
    requireSupportL2: requireRoles('super_admin', 'tech_support_l2', 'tech_support_l3'),
    requirePlatformStaff: requireRoles('super_admin', 'tech_support_l1', 'tech_support_l2', 'tech_support_l3'),
    requireClinicUser: requireRoles('clinic_owner', 'doctor'),
    requireClinicOwner: requireRoles('clinic_owner')
  };
}
