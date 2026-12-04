// Phase 4: fine-grained AuthZ from /auth/me permissions[] — no role-name bypass.
import { useMemo } from 'react';
import { useAuth } from '../context/AuthContext';

export function useAuthz() {
    const { user } = useAuth();

    const permissions = useMemo(
        () => (Array.isArray(user?.permissions) ? user.permissions : []),
        [user?.permissions]
    );

    const permissionSet = useMemo(() => new Set(permissions), [permissions]);

    const api = useMemo(() => ({
        permissions,
        permissionVersion: user?.permissionVersion ?? null,
        can: (key) => Boolean(key) && permissionSet.has(key),
        canAny: (keys = []) => keys.some((k) => permissionSet.has(k)),
        canAll: (keys = []) => keys.every((k) => permissionSet.has(k)),
        /** Prefer fine key; fall back only when permissions[] not yet seeded. */
        canOrLegacy: (key, legacyFn) => {
            if (permissions.length > 0) return permissionSet.has(key);
            return typeof legacyFn === 'function' ? Boolean(legacyFn()) : false;
        },
    }), [permissions, permissionSet, user?.permissionVersion]);

    return api;
}

export default useAuthz;
