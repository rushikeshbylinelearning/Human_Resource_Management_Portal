// frontend/src/App.jsx

import React, { Suspense, useEffect, useRef } from 'react';
import { lazyWithRetry as lazy } from './utils/lazyWithRetry';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { BreakUIProvider } from './context/BreakUIContext';
import { TeaBreakProvider } from './context/TeaBreakContext';
import { ActiveYearProvider } from './context/ActiveYearContext';
import { NewNotificationProvider } from './hooks/useNewNotifications.jsx'; // Corrected import path
import { CssBaseline, ThemeProvider } from '@mui/material';
import optimizedTheme from './theme/optimizedTheme';
import { consumeSsoTokenIfPresent } from './utils/ssoConsumer';
import PageFallbackSkeleton from './components/PageFallbackSkeleton';

// Import Layout and Pages
import MainLayout from './components/MainLayout';
import ProtectedRoute from './components/ProtectedRoute';
import PermissionProtectedRoute from './components/PermissionProtectedRoute';
import FinePermissionRoute from './components/FinePermissionRoute';
import IdleDetectionProvider from './components/IdleDetectionProvider';
import { OnboardingProvider } from './context/OnboardingContext';
import ConditionalPolicyModal from './components/onboarding/ConditionalPolicyModal';
import './styles/OnboardingStyles.css';

const LoginPage = lazy(() => import('./pages/LoginPage'));
const SSOLoginPage = lazy(() => import('./pages/SSOLoginPage'));
const PublicProfileForm = lazy(() => import('./pages/PublicProfileForm'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));

// Lazy load all pages
const EmployeeDashboardPage = lazy(() => import('./pages/EmployeeDashboardPage'));
const AdminDashboardPage = lazy(() => import('./pages/AdminDashboardPage'));
const EmployeesPage = lazy(() => import('./pages/EmployeesPage'));
const DeactivatedEmployeesPage = lazy(() => import('./pages/DeactivatedEmployeesPage'));
const LeavesPage = lazy(() => import('./pages/LeavesPage'));
const AdminLeavesPage = lazy(() => import('./pages/AdminLeavesPage'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const AttendanceSummaryPage = lazy(() => import('./pages/AttendanceSummaryPage'));
const AdminAttendanceSummaryPage = lazy(() => import('./pages/AdminAttendanceSummaryPage'));
const NewActivityLogPage = lazy(() => import('./pages/NewActivityLogPage'));
const ManageSectionPage = lazy(() => import('./pages/ManageSectionPage'));
const SSOCallbackPage = lazy(() => import('./pages/SSOCallbackPage'));
const EmployeeMusterRollPage = lazy(() => import('./pages/EmployeeMusterRollPage'));
const LeavesTrackerPage = lazy(() => import('./pages/LeavesTrackerPage'));
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage'));
const LiveAttendancePage = lazy(() => import('./pages/LiveAttendancePage'));
const EmployeeDetailedAnalyticsPage = lazy(() => import('./pages/EmployeeDetailedAnalyticsPage'));
const AdminPoliciesPage = lazy(() => import('./pages/AdminPoliciesPage'));
const PolicyTemplateEditorPage = lazy(() => import('./pages/admin/PolicyTemplateEditorPage'));
const CIFManagementPage = lazy(() => import('./pages/CIFManagement'));
const EmployeeCIFDetailsPage = lazy(() => import('./pages/EmployeeCIFDetails'));
const SchedulingManagementPage = lazy(() => import('./pages/SchedulingManagementPage'));
const ProbationPage = lazy(() => import('./pages/ProbationPage'));
const RequestsPage = lazy(() => import('./pages/RequestsPage'));
const AdminRequestsPage = lazy(() => import('./pages/AdminRequestsPage'));
const HolidayManagementPage = lazy(() => import('./pages/admin/HolidayManagementPage'));
const OperationalDashboardPage = lazy(() => import('./pages/OperationalDashboardPage'));
const ProfilePageSkeleton = lazy(() => import('./components/Profile/ProfilePageSkeleton'));

// Delayed fallback component - only shows skeleton after 300ms delay
const DelayedFallback = ({ children, delay = 300 }) => {
    const [show, setShow] = React.useState(false);
    
    React.useEffect(() => {
        const timer = setTimeout(() => setShow(true), delay);
        return () => clearTimeout(timer);
    }, [delay]);
    
    return show ? children : null;
};

// Enhanced loading component for Suspense - uses skeleton loaders
const PageLoader = () => (
    <PageFallbackSkeleton />
);

// Use optimized theme

// DashboardRouter — Phase 2: prefer permissions over role name.
// HR with clock-in should get the employee attendance dashboard by default.
// Admin shell only when attendance.admin.dashboard.view is granted (Admin template).
const DashboardRouter = () => {
    const { user } = useAuth();

    if (!user) {
        return null;
    }

    const permissions = Array.isArray(user.permissions) ? user.permissions : [];
    const canAdminDashboard = permissions.includes('attendance.admin.dashboard.view');
    const canClockIn = permissions.includes('attendance.clock.in');

    if (canAdminDashboard && !canClockIn) {
        return <AdminDashboardPage />;
    }
    if (canAdminDashboard && user.role === 'Admin') {
        return <AdminDashboardPage />;
    }
    if (canClockIn) {
        return <EmployeeDashboardPage />;
    }
    if (canAdminDashboard || user.role === 'Admin' || user.role === 'HR') {
        return <AdminDashboardPage />;
    }
    return <EmployeeDashboardPage />;
};

// Operations accounts are restricted to exactly three features:
// attendance marking (/dashboard), their attendance summary
// (/attendance-summary) and the Operational Dashboard (/operational-dashboard).
// Any other protected route bounces them back to attendance marking.
const OPERATIONS_ALLOWED_PATHS = ['/dashboard', '/attendance-summary', '/operational-dashboard'];

const OperationsAccessGuard = ({ children }) => {
    const { user } = useAuth();
    const location = useLocation();
    const isOpsRestricted = user?.role === 'Operations' || user?.role === 'Operations Intern';

    if (isOpsRestricted && !OPERATIONS_ALLOWED_PATHS.includes(location.pathname)) {
        return <Navigate to="/dashboard" replace />;
    }
    return children;
};

// Root route component - redirects based on authentication status
// NON-BLOCKING: Shows skeleton when authStatus === 'unknown', redirects only when backend confirms state
const RootRoute = () => {
    const { isAuthenticated, authStatus } = useAuth();
    
    // NON-BLOCKING: authStatus === 'unknown' shows skeleton, NOT redirect
    // This allows UI to render immediately while auth resolves in background
    // Backend is source of truth - we wait for /api/auth/me response
    if (authStatus === 'unknown') {
        return <PageLoader />;
    }
    
    // Backend confirmed: user is authenticated - redirect to dashboard
    if (authStatus === 'authenticated' && isAuthenticated) {
        return <Navigate to="/dashboard" replace />;
    }
    
    // Backend confirmed: user is not authenticated - redirect to login
    return <Navigate to="/login" replace />;
};

function App() {
    // Ref to prevent multiple redirects on refresh
    const ssoTokenProcessedRef = useRef(false);
    
    // Handle SSO token consumption on app startup
    // This handles both SSO tokens from SSO portal and AMS tokens from backend middleware auto-login
    useEffect(() => {
        // Prevent multiple executions (especially in React StrictMode)
        if (ssoTokenProcessedRef.current) {
            return;
        }
        
        const urlParams = new URLSearchParams(window.location.search);
        
        // Check for AMS token from backend middleware auto-login
        const amsToken = urlParams.get('ams_token');
        const ssoAutoLogin = urlParams.get('sso_auto_login') === 'true';
        
        if (amsToken && ssoAutoLogin) {
            // Mark as processed immediately to prevent re-execution
            ssoTokenProcessedRef.current = true;
            
            console.log('[App] AMS token received from backend SSO auto-login - setting header and redirecting');
            // Phase 1: set the Authorization header so the redirect can use the token.
            // AuthContext will restore the session via the httpOnly refresh cookie on load.
            // No storage writes — the token lives only in the header for this navigation.
            if (amsToken) {
                import('./api/axios').then(({ default: api }) => {
                    api.defaults.headers.common['Authorization'] = `Bearer ${amsToken}`;
                });
            }
            
            // Clean up URL parameters
            const url = new URL(window.location);
            const redirectPath = url.pathname || '/dashboard';
            url.searchParams.delete('ams_token');
            url.searchParams.delete('sso_auto_login');
            window.history.replaceState({}, document.title, redirectPath + (url.search ? url.search : ''));
            
            window.location.href = redirectPath;
            return;
        }
        
        // Check for SSO token from SSO portal (only if not on login page or public form)
        if (
            window.location.pathname !== '/login' &&
            window.location.pathname !== '/' &&
            window.location.pathname !== '/public-form'
        ) {
            const ssoToken = urlParams.get('sso_token') || urlParams.get('token');
            if (ssoToken) {
                // Mark as processed immediately to prevent re-execution
                ssoTokenProcessedRef.current = true;
                
                console.log('[App] SSO token found in URL, but not on login page - redirecting to login');
                window.location.href = `/login?${ssoToken ? `token=${ssoToken}` : ''}`;
                return;
            }
        }
        
        // Mark as processed if no tokens found (to prevent re-checking)
        ssoTokenProcessedRef.current = true;
    }, []);

    // Hover prefetch is loaded after first paint so the route import() map
    // is not part of the entry module graph.
    useEffect(() => {
        let cancelled = false;
        const start = () => {
            import('./utils/prefetch').then(({ setupPrefetchListeners, routePrefetchMap }) => {
                if (!cancelled) setupPrefetchListeners(routePrefetchMap);
            });
        };
        const canIdle = typeof window.requestIdleCallback === 'function';
        const idleId = canIdle
            ? window.requestIdleCallback(start, { timeout: 2500 })
            : window.setTimeout(start, 1200);
        return () => {
            cancelled = true;
            if (canIdle) window.cancelIdleCallback(idleId);
            else clearTimeout(idleId);
        };
    }, []);

    // Register service worker for caching
    useEffect(() => {
        if ('serviceWorker' in navigator && import.meta.env.PROD) {
            navigator.serviceWorker
                .register('/sw.js')
                .then((registration) => {
                    console.log('[SW] Service worker registered:', registration);
                })
                .catch((error) => {
                    console.error('[SW] Service worker registration failed:', error);
                });
        }
    }, []);

    return (
        <ThemeProvider theme={optimizedTheme}>
                <CssBaseline />
                <Router>
                    <AuthProvider>
                        <ActiveYearProvider>
                            <BreakUIProvider>
                                <TeaBreakProvider>
                                <NewNotificationProvider> {/* <-- CORRECT NESTING */}
                                    <IdleDetectionProvider>
                                        <OnboardingProvider>
                                            {/* Conditional rendering: ConsentWizard or StandalonePolicyModal */}
                                            <ConditionalPolicyModal />
                                        <Routes>
                                    {/* Public routes - accessible without authentication */}
                                    <Route path="/login" element={
                                        <Suspense fallback={<DelayedFallback><PageLoader /></DelayedFallback>}>
                                            <LoginPage />
                                        </Suspense>
                                    } />
                                    <Route path="/sso-login" element={
                                        <Suspense fallback={<DelayedFallback><PageLoader /></DelayedFallback>}>
                                            <SSOLoginPage />
                                        </Suspense>
                                    } />
                                    <Route path="/auth/sso-callback" element={
                                        <Suspense fallback={<DelayedFallback><PageLoader /></DelayedFallback>}>
                                            <SSOCallbackPage />
                                        </Suspense>
                                    } />
                                    
                                    {/* Public Profile Form - No authentication required */}
                                    <Route path="/public-form" element={
                                        <Suspense fallback={<DelayedFallback><PageLoader /></DelayedFallback>}>
                                            <PublicProfileForm />
                                        </Suspense>
                                    } />
                                    
                                    {/* Root route - smart redirect based on authentication */}
                                    <Route path="/" element={<RootRoute />} />
                                    
                                    {/* Protected routes - require authentication */}
                                    <Route element={<ProtectedRoute><OperationsAccessGuard><MainLayout /></OperationsAccessGuard></ProtectedRoute>}>
                                        <Route path="/dashboard" element={
                                            <Suspense fallback={<DelayedFallback><PageLoader type="dashboard" /></DelayedFallback>}>
                                                <DashboardRouter />
                                            </Suspense>
                                        } />

                                        <Route path="/leaves" element={
                                            <Suspense fallback={<DelayedFallback><PageLoader type="list" /></DelayedFallback>}>
                                                <PermissionProtectedRoute requiredPermission="leaves" showAccessDenied={false} fallbackPath="/dashboard">
                                                    <LeavesPage />
                                                </PermissionProtectedRoute>
                                            </Suspense>
                                        } />
                                        <Route path="/attendance-summary" element={
                                            <Suspense fallback={<DelayedFallback><PageLoader /></DelayedFallback>}>
                                                <AttendanceSummaryPage />
                                            </Suspense>
                                        } />
                                        <Route path="/profile" element={
                                            <Suspense fallback={<DelayedFallback><ProfilePageSkeleton /></DelayedFallback>}>
                                                <ProfilePage />
                                            </Suspense>
                                        } />
                                        <Route path="/requests" element={
                                            <Suspense fallback={<DelayedFallback><PageLoader type="list" /></DelayedFallback>}>
                                                <RequestsPage />
                                            </Suspense>
                                        } />
                                        
                                        <Route path="/it-support/manage" element={<Navigate to="/operational-dashboard?tab=it" replace />} />
                                        <Route path="/it-support" element={<Navigate to="/requests" replace />} />

                                        <Route path="/operational-dashboard" element={
                                            <Suspense fallback={<DelayedFallback><PageLoader /></DelayedFallback>}>
                                                <PermissionProtectedRoute requiredPermission="operationalDashboard">
                                                    <OperationalDashboardPage />
                                                </PermissionProtectedRoute>
                                            </Suspense>
                                        } />

                                        <Route path="/resources/hr" element={<Navigate to="/operational-dashboard?tab=hr" replace />} />
                                        <Route path="/resources/it" element={<Navigate to="/operational-dashboard?tab=it" replace />} />

                                        {/* Legacy redirects */}
                                        <Route path="/dashboard/hr" element={<Navigate to="/operational-dashboard" replace />} />
                                        <Route path="/dashboard/it" element={<Navigate to="/operational-dashboard" replace />} />
                                        <Route path="/logs" element={<Navigate to="/operational-dashboard" replace />} />
                                        <Route path="/activity-log" element={<Navigate to="/operational-dashboard" replace />} />
                                        
                                        <Route path="/admin" element={<Navigate to="/admin/dashboard" replace />} />
                                        <Route path="/admin/dashboard" element={
                                            <Suspense fallback={<DelayedFallback><PageLoader /></DelayedFallback>}>
                                                <AdminDashboardPage />
                                            </Suspense>
                                        } />
                                        <Route path="/employees" element={
                                            <Suspense fallback={<DelayedFallback><PageLoader type="table" /></DelayedFallback>}>
                                                <FinePermissionRoute permission="employee.view">
                                                    <EmployeesPage />
                                                </FinePermissionRoute>
                                            </Suspense>
                                        } />
                                        <Route path="/employees/deactivated" element={
                                            <Suspense fallback={<DelayedFallback><PageLoader type="table" /></DelayedFallback>}>
                                                <FinePermissionRoute permission="employee.view">
                                                    <DeactivatedEmployeesPage />
                                                </FinePermissionRoute>
                                            </Suspense>
                                        } />
                                        <Route path="/admin/leaves" element={
                                            <Suspense fallback={<DelayedFallback><PageLoader type="table" /></DelayedFallback>}>
                                                <FinePermissionRoute permission="leave.org.view">
                                                    <AdminLeavesPage />
                                                </FinePermissionRoute>
                                            </Suspense>
                                        } />
                                        <Route path="/admin/requests" element={<Navigate to="/activity-log?tab=requests" replace />} />
                                        <Route path="/resource-requests/manage" element={
                                            <Suspense fallback={<DelayedFallback><PageLoader type="table" /></DelayedFallback>}>
                                                <PermissionProtectedRoute requiredPermission="manageResourceRequests">
                                                    <AdminRequestsPage />
                                                </PermissionProtectedRoute>
                                            </Suspense>
                                        } />
                                        <Route path="/reports" element={
                                            <Suspense fallback={<DelayedFallback><PageLoader /></DelayedFallback>}>
                                                <FinePermissionRoute permission="reports.view">
                                                    <ReportsPage />
                                                </FinePermissionRoute>
                                            </Suspense>
                                        } />
                                        <Route path="/activity-log" element={<Navigate to="/operational-dashboard" replace />} />
                                        <Route path="/admin/attendance-summary" element={
                                            <Suspense fallback={<DelayedFallback><PageLoader /></DelayedFallback>}>
                                                <FinePermissionRoute permission="attendance.summary.others.view">
                                                    <AdminAttendanceSummaryPage />
                                                </FinePermissionRoute>
                                            </Suspense>
                                        } />
                                        <Route path="/scheduling-management" element={
                                            <Suspense fallback={<DelayedFallback><PageLoader /></DelayedFallback>}>
                                                <FinePermissionRoute anyOf={['shifts.view', 'locations.view', 'holidays.manage']}>
                                                    <SchedulingManagementPage />
                                                </FinePermissionRoute>
                                            </Suspense>
                                        } />
                                        <Route path="/admin/roles" element={<Navigate to="/manage-section" replace />} />
                                        <Route path="/shifts" element={<Navigate to="/scheduling-management" replace />} />
                                        <Route path="/office-locations" element={<Navigate to="/scheduling-management" replace />} />
                                        <Route path="/manage-section" element={
                                            <Suspense fallback={<DelayedFallback><PageLoader /></DelayedFallback>}>
                                                <FinePermissionRoute anyOf={['users.permissions.override', 'roles.permissions.manage', 'roles.view']}>
                                                    <ManageSectionPage />
                                                </FinePermissionRoute>
                                            </Suspense>
                                        } />
                                        <Route path="/probation" element={
                                            <Suspense fallback={<DelayedFallback><PageLoader /></DelayedFallback>}>
                                                <FinePermissionRoute permission="probation.view">
                                                    <ProbationPage />
                                                </FinePermissionRoute>
                                            </Suspense>
                                        } />
                                        <Route path="/employee-muster-roll" element={
                                            <Suspense fallback={<DelayedFallback><PageLoader /></DelayedFallback>}>
                                                <FinePermissionRoute permission="attendance.muster.view">
                                                    <EmployeeMusterRollPage />
                                                </FinePermissionRoute>
                                            </Suspense>
                                        } />
                                        <Route path="/admin/leaves/more-options/leaves-tracker" element={
                                            <Suspense fallback={<DelayedFallback><PageLoader /></DelayedFallback>}>
                                                <LeavesTrackerPage />
                                            </Suspense>
                                        } />
                                        <Route path="/admin/policies" element={
                                            <Suspense fallback={<DelayedFallback><PageLoader /></DelayedFallback>}>
                                                <AdminPoliciesPage />
                                            </Suspense>
                                        } />
                                        <Route path="/admin/policy-templates/create" element={
                                            <Suspense fallback={<DelayedFallback><PageLoader /></DelayedFallback>}>
                                                <PolicyTemplateEditorPage />
                                            </Suspense>
                                        } />
                                        <Route path="/admin/policy-templates/:id/edit" element={
                                            <Suspense fallback={<DelayedFallback><PageLoader /></DelayedFallback>}>
                                                <PolicyTemplateEditorPage />
                                            </Suspense>
                                        } />
                                        <Route path="/admin/cif" element={
                                            <Suspense fallback={<DelayedFallback><PageLoader /></DelayedFallback>}>
                                                <CIFManagementPage />
                                            </Suspense>
                                        } />
                                        <Route path="/admin/cif/employee/:employeeId" element={
                                            <Suspense fallback={<DelayedFallback><PageLoader /></DelayedFallback>}>
                                                <EmployeeCIFDetailsPage />
                                            </Suspense>
                                        } />
                                        <Route path="/admin/compliance/cif" element={
                                            <Suspense fallback={<DelayedFallback><PageLoader /></DelayedFallback>}>
                                                <CIFManagementPage />
                                            </Suspense>
                                        } />
                                        <Route path="/analytics/attendance" element={
                                            <Suspense fallback={<DelayedFallback><PageLoader /></DelayedFallback>}>
                                                <AnalyticsPage />
                                            </Suspense>
                                        } />
                                        <Route path="/live-attendance" element={
                                            <Suspense fallback={<DelayedFallback><PageLoader /></DelayedFallback>}>
                                                <PermissionProtectedRoute requiredPermission="viewLiveAttendance" adminBypass={false}>
                                                    <LiveAttendancePage />
                                                </PermissionProtectedRoute>
                                            </Suspense>
                                        } />
                                        <Route path="/analytics/employee/:employeeId" element={
                                            <Suspense fallback={<DelayedFallback><PageLoader /></DelayedFallback>}>
                                                <EmployeeDetailedAnalyticsPage />
                                            </Suspense>
                                        } />
                                        <Route path="/admin/holidays" element={
                                            <Suspense fallback={<DelayedFallback><PageLoader /></DelayedFallback>}>
                                                <HolidayManagementPage />
                                            </Suspense>
                                        } />
                                    </Route>

                                    {/* Catch-all route - redirect to login for unknown routes */}
                                    <Route path="*" element={<Navigate to="/login" replace />} />
                                </Routes>
                                        </OnboardingProvider>
                            </IdleDetectionProvider>
                        </NewNotificationProvider>
                                </TeaBreakProvider>
                    </BreakUIProvider>
                </ActiveYearProvider>
            </AuthProvider>
        </Router>
        </ThemeProvider>
);

}

export default App;