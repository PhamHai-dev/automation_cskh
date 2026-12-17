export function roleHome(roles: string[] = []) {
  if (roles.some(role => ['ADMIN', 'MANAGE', 'CS'].includes(role))) return '/dashboard';
  if (roles.includes('TEACHER')) return '/teacher/dashboard';
  if (roles.includes('CTV')) return '/shift-handovers';
  return '/dashboard';
}
