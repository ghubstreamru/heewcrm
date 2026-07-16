export function createRoleGuards(requireSession) {
  function requireRoles(...roles) {
    return [requireSession, (req, res, next) => {
      if (!roles.includes(req.currentUser.role)) {
        return res.status(403).json({ error: 'Недостаточно прав для этого действия' });
      }
      return next();
    }];
  }

  function requirePermission(permission) {
    return [requireSession, (req, res, next) => {
      if (!req.currentUser.permissions?.includes(permission)) {
        return res.status(403).json({ error: 'Недостаточно прав для этого действия', permission });
      }
      return next();
    }];
  }

  function requireAnyPermission(...permissions) {
    return [requireSession, (req, res, next) => {
      if (!permissions.some((permission) => req.currentUser.permissions?.includes(permission))) {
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
    requireClinicUser: requireRoles('clinic_owner', 'doctor'),
    requireClinicOwner: requireRoles('clinic_owner')
  };
}
