// Phase 4: route guard using catalogue permission keys (no Admin role bypass).
import React from 'react';
import { Navigate } from 'react-router-dom';
import { Box, Typography, Button, Paper } from '@mui/material';
import LockIcon from '@mui/icons-material/Lock';
import { useAuth } from '../context/AuthContext';
import { useAuthz } from '../hooks/useAuthz';
import PageFallbackSkeleton from './PageFallbackSkeleton';

/**
 * @param {object} props
 * @param {React.ReactNode} props.children
 * @param {string} [props.permission] — single required key
 * @param {string[]} [props.anyOf] — pass if user has any
 * @param {string} [props.fallbackPath]
 * @param {boolean} [props.showAccessDenied]
 */
const FinePermissionRoute = ({
    children,
    permission,
    anyOf,
    fallbackPath = '/dashboard',
    showAccessDenied = true,
}) => {
    const { isAuthenticated, authStatus } = useAuth();
    const { can, canAny, permissions } = useAuthz();

    if (authStatus === 'unknown') {
        return <PageFallbackSkeleton />;
    }
    if (authStatus === 'unauthenticated' || !isAuthenticated) {
        return <Navigate to="/login" replace />;
    }

    // If RBAC not seeded yet (empty permissions), deny staff deep-links safely
    // only when a fine key was requested — empty list means seed missing.
    const allowed = permission
        ? can(permission)
        : Array.isArray(anyOf) && anyOf.length > 0
            ? canAny(anyOf)
            : true;

    // Soft fallback: before seed, Admin/HR legacy routes still used role checks elsewhere.
    // When permissions[] is empty, allow through so login isn't bricked pre-seed.
    if (!allowed && permissions.length === 0) {
        return children;
    }

    if (!allowed) {
        if (!showAccessDenied) {
            return <Navigate to={fallbackPath} replace />;
        }
        return (
            <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '60vh', padding: 2 }}>
                <Paper elevation={3} sx={{ padding: 4, textAlign: 'center', maxWidth: 400, borderRadius: '16px' }}>
                    <LockIcon sx={{ fontSize: 64, color: '#e53935', marginBottom: 2 }} />
                    <Typography variant="h5" gutterBottom sx={{ fontWeight: 600, color: '#e53935' }}>
                        Access Denied
                    </Typography>
                    <Typography variant="body1" color="text.secondary" paragraph>
                        You don&apos;t have permission to open this page.
                    </Typography>
                    <Button variant="contained" onClick={() => window.history.back()} sx={{ textTransform: 'none' }}>
                        Go Back
                    </Button>
                </Paper>
            </Box>
        );
    }

    return children;
};

export default FinePermissionRoute;
