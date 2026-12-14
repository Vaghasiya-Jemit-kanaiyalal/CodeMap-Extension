import type { GraphPayload } from './types';

/**
 * Returns a lightweight placeholder layered graph for Day 1 scaffolding
 * before the Day 2 static AST mapper scans the workspace.
 */
export function createSampleGraph(workspaceName: string): GraphPayload {
	return {
		workspaceName,
		isPlaceholder: true,
		nodes: [
			{
				id: 'src/components/LoginForm.tsx',
				label: 'LoginForm.tsx',
				relativePath: 'src/components/LoginForm.tsx',
				layer: 'client',
				importsCount: 1,
				exportsCount: 1,
			},
			{
				id: 'src/pages/Dashboard.tsx',
				label: 'Dashboard.tsx',
				relativePath: 'src/pages/Dashboard.tsx',
				layer: 'client',
				importsCount: 1,
				exportsCount: 1,
			},
			{
				id: 'src/routes/api/login.ts',
				label: 'login.ts',
				relativePath: 'src/routes/api/login.ts',
				layer: 'api',
				importsCount: 1,
				exportsCount: 1,
			},
			{
				id: 'src/services/authService.ts',
				label: 'authService.ts',
				relativePath: 'src/services/authService.ts',
				layer: 'logic',
				importsCount: 1,
				exportsCount: 2,
			},
			{
				id: 'src/models/User.ts',
				label: 'User.ts',
				relativePath: 'src/models/User.ts',
				layer: 'data',
				importsCount: 0,
				exportsCount: 1,
			},
		],
		edges: [
			{
				id: 'e-loginform-login',
				source: 'src/components/LoginForm.tsx',
				target: 'src/routes/api/login.ts',
				label: 'POST /api/login',
			},
			{
				id: 'e-dashboard-auth',
				source: 'src/pages/Dashboard.tsx',
				target: 'src/services/authService.ts',
				label: 'import',
			},
			{
				id: 'e-login-auth',
				source: 'src/routes/api/login.ts',
				target: 'src/services/authService.ts',
				label: 'verifyUser',
			},
			{
				id: 'e-auth-user',
				source: 'src/services/authService.ts',
				target: 'src/models/User.ts',
				label: 'findOne',
			},
		],
	};
}
