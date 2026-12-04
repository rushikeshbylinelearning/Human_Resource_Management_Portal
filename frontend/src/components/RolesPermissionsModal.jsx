import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Alert, Box, Button, Checkbox, Chip, CircularProgress, Dialog, DialogActions,
    DialogContent, Divider, FormControlLabel, IconButton, Stack, Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import SecurityIcon from '@mui/icons-material/Security';
import api from '../api/axios';
import { useAuthz } from '../hooks/useAuthz';

const RED = '#EF4444';

/**
 * Roles & permissions editor — Manage Section modal (matches user-permissions dialog theme).
 */
const RolesPermissionsModal = ({ open, onClose }) => {
    const { can } = useAuthz();
    const canEdit = can('roles.permissions.manage');

    const [roles, setRoles] = useState([]);
    const [catalogue, setCatalogue] = useState([]);
    const [selectedId, setSelectedId] = useState(null);
    const [draft, setDraft] = useState([]);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [message, setMessage] = useState('');

    const load = useCallback(async () => {
        setLoading(true);
        setError('');
        setMessage('');
        try {
            const [rolesRes, catRes] = await Promise.all([
                api.get('/roles'),
                api.get('/roles/catalogue'),
            ]);
            const list = rolesRes.data?.roles || [];
            setRoles(list);
            setCatalogue(catRes.data?.permissions || []);
            const first = list[0];
            if (first) {
                setSelectedId(first.id);
                setDraft([...(first.permissions || [])]);
            } else {
                setSelectedId(null);
                setDraft([]);
            }
        } catch (err) {
            setError(err.response?.data?.error || 'Failed to load roles.');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (open) load();
    }, [open, load]);

    const selected = useMemo(
        () => roles.find((r) => String(r.id) === String(selectedId)) || null,
        [roles, selectedId]
    );

    const roleLists = useMemo(() => {
        const intern = [];
        const other = [];
        for (const role of roles) {
            if (role.family === 'intern' || String(role.slug || '').startsWith('intern')) {
                intern.push(role);
            } else {
                other.push(role);
            }
        }
        const internOrder = ['intern', 'intern_operations', 'intern_management', 'intern_hr'];
        intern.sort((a, b) => internOrder.indexOf(a.slug) - internOrder.indexOf(b.slug));
        return { intern, other };
    }, [roles]);

    const grouped = useMemo(() => {
        const map = new Map();
        for (const entry of catalogue) {
            if (!map.has(entry.module)) map.set(entry.module, []);
            map.get(entry.module).push(entry);
        }
        return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
    }, [catalogue]);

    const selectRole = (role) => {
        setSelectedId(role.id);
        setDraft([...(role.permissions || [])]);
        setMessage('');
        setError('');
    };

    const toggleKey = (key) => {
        if (!canEdit) return;
        setDraft((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
    };

    const dirty = useMemo(() => {
        if (!selected) return false;
        const a = new Set(selected.permissions || []);
        const b = new Set(draft);
        if (a.size !== b.size) return true;
        for (const k of a) if (!b.has(k)) return true;
        return false;
    }, [selected, draft]);

    const save = async () => {
        if (!selected || !canEdit) return;
        setSaving(true);
        setError('');
        setMessage('');
        try {
            const res = await api.put(`/roles/${selected.id}/permissions`, { permissions: draft });
            setRoles((prev) => prev.map((r) => (
                String(r.id) === String(selected.id)
                    ? { ...r, permissions: res.data.permissions }
                    : r
            )));
            setDraft([...(res.data.permissions || [])]);
            setMessage('Role permissions saved. Users pick up changes on next refresh.');
        } catch (err) {
            setError(err.response?.data?.error || 'Save failed.');
        } finally {
            setSaving(false);
        }
    };

    return (
        <Dialog
            open={open}
            onClose={onClose}
            maxWidth="lg"
            fullWidth
            PaperProps={{
                sx: {
                    borderRadius: '16px',
                    boxShadow: '0 24px 48px rgba(0, 0, 0, 0.2)',
                    overflow: 'hidden',
                    maxHeight: '92vh',
                },
            }}
        >
            <Box
                sx={{
                    background: '#FFFFFF',
                    color: '#111827',
                    padding: '20px 24px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 2,
                    borderBottom: '1px solid #E5E7EB',
                    borderTop: `3px solid ${RED}`,
                }}
            >
                <Box
                    sx={{
                        width: 40,
                        height: 40,
                        borderRadius: '10px',
                        background: 'linear-gradient(135deg, #FEE2E2 0%, #FECACA 100%)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        border: '1px solid rgba(239, 68, 68, 0.1)',
                    }}
                >
                    <SecurityIcon sx={{ fontSize: 20, color: RED }} />
                </Box>
                <Box sx={{ minWidth: 0 }}>
                    <Typography variant="h6" sx={{ fontWeight: 600, margin: 0, color: '#111827' }}>
                        Roles &amp; permissions
                    </Typography>
                    <Typography variant="body2" sx={{ color: '#6B7280', margin: 0, fontSize: '12px' }}>
                        System role bags from the centralized catalogue
                    </Typography>
                </Box>
                <Box sx={{ flex: 1 }} />
                <IconButton
                    onClick={onClose}
                    aria-label="Close"
                    sx={{
                        color: '#6B7280',
                        '&:hover': { backgroundColor: '#F3F4F6', color: '#111827' },
                    }}
                >
                    <CloseIcon fontSize="small" />
                </IconButton>
            </Box>

            <DialogContent sx={{ padding: 0, backgroundColor: '#F3F4F6' }}>
                {loading ? (
                    <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
                        <CircularProgress size={36} sx={{ color: RED }} />
                    </Box>
                ) : (
                    <Box sx={{ p: { xs: 2, sm: 3 } }}>
                        {error && <Alert severity="error" sx={{ mb: 2, borderRadius: '12px' }}>{error}</Alert>}
                        {message && <Alert severity="success" sx={{ mb: 2, borderRadius: '12px' }}>{message}</Alert>}
                        {!canEdit && (
                            <Alert severity="info" sx={{ mb: 2, borderRadius: '12px' }}>
                                View-only. You need roles.permissions.manage to edit.
                            </Alert>
                        )}

                        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} alignItems="stretch">
                            <Box
                                sx={{
                                    p: 2,
                                    minWidth: { md: 220 },
                                    borderRadius: '14px',
                                    border: '1px solid #E5E7EB',
                                    background: '#FFFFFF',
                                    boxShadow: '0 8px 20px rgba(15, 23, 42, 0.06)',
                                }}
                            >
                                <Typography variant="subtitle2" sx={{ mb: 1.5, color: '#374151', fontWeight: 700 }}>
                                    Roles
                                </Typography>
                                <Stack spacing={1}>
                                    {roleLists.other.map((role) => {
                                        const active = String(selectedId) === String(role.id);
                                        return (
                                            <Button
                                                key={role.id}
                                                onClick={() => selectRole(role)}
                                                sx={{
                                                    justifyContent: 'flex-start',
                                                    textTransform: 'none',
                                                    fontWeight: 600,
                                                    borderRadius: '10px',
                                                    px: 1.5,
                                                    py: 1,
                                                    color: active ? '#fff' : '#374151',
                                                    background: active
                                                        ? 'linear-gradient(135deg, #e53935 0%, #d32f2f 100%)'
                                                        : '#F9FAFB',
                                                    border: active ? 'none' : '1px solid #E5E7EB',
                                                    boxShadow: active ? '0 4px 12px rgba(229, 57, 53, 0.3)' : 'none',
                                                    '&:hover': {
                                                        background: active
                                                            ? 'linear-gradient(135deg, #d32f2f 0%, #c62828 100%)'
                                                            : '#F3F4F6',
                                                    },
                                                }}
                                            >
                                                {role.name}
                                            </Button>
                                        );
                                    })}
                                </Stack>

                                {roleLists.intern.length > 0 && (
                                    <Box sx={{ mt: 2.5 }}>
                                        <Typography variant="subtitle2" sx={{ mb: 0.75, color: '#6B7280', fontWeight: 700 }}>
                                            Intern types
                                        </Typography>
                                        <Typography variant="caption" sx={{ display: 'block', mb: 1.25, color: '#9CA3AF' }}>
                                            Pick a type, then grant specific permissions on the right
                                        </Typography>
                                        <Stack spacing={1}>
                                            {roleLists.intern.map((role) => {
                                                const active = String(selectedId) === String(role.id);
                                                return (
                                                    <Button
                                                        key={role.id}
                                                        onClick={() => selectRole(role)}
                                                        sx={{
                                                            justifyContent: 'flex-start',
                                                            textTransform: 'none',
                                                            fontWeight: 600,
                                                            borderRadius: '10px',
                                                            px: 1.5,
                                                            py: 1,
                                                            color: active ? '#fff' : '#374151',
                                                            background: active
                                                                ? 'linear-gradient(135deg, #e53935 0%, #d32f2f 100%)'
                                                                : '#F9FAFB',
                                                            border: active ? 'none' : '1px solid #E5E7EB',
                                                            boxShadow: active ? '0 4px 12px rgba(229, 57, 53, 0.3)' : 'none',
                                                            '&:hover': {
                                                                background: active
                                                                    ? 'linear-gradient(135deg, #d32f2f 0%, #c62828 100%)'
                                                                    : '#F3F4F6',
                                                            },
                                                        }}
                                                    >
                                                        {role.name}
                                                        <Chip
                                                            label="intern"
                                                            size="small"
                                                            sx={{
                                                                ml: 1,
                                                                height: 20,
                                                                fontSize: '0.65rem',
                                                                bgcolor: active ? 'rgba(255,255,255,0.2)' : '#F5F3FF',
                                                                color: active ? '#fff' : '#6D28D9',
                                                            }}
                                                        />
                                                    </Button>
                                                );
                                            })}
                                        </Stack>
                                    </Box>
                                )}
                            </Box>

                            <Box
                                sx={{
                                    p: 2.5,
                                    flex: 1,
                                    borderRadius: '14px',
                                    border: '1px solid #E5E7EB',
                                    background: '#FFFFFF',
                                    boxShadow: '0 8px 20px rgba(15, 23, 42, 0.06)',
                                    maxHeight: { xs: '50vh', md: '60vh' },
                                    overflowY: 'auto',
                                }}
                            >
                                {!selected ? (
                                    <Typography color="text.secondary">Select a role.</Typography>
                                ) : (
                                    <>
                                        <Stack direction="row" justifyContent="space-between" alignItems="flex-start" sx={{ mb: 1 }} gap={1}>
                                            <Box>
                                                <Typography sx={{ fontWeight: 700, color: '#111827', fontSize: '1.05rem' }}>
                                                    {selected.name}
                                                </Typography>
                                                <Typography variant="body2" sx={{ color: '#6B7280', fontSize: '12px' }}>
                                                    {selected.description || selected.slug} · {draft.length} permissions
                                                </Typography>
                                            </Box>
                                            {canEdit && (
                                                <Button
                                                    variant="contained"
                                                    disabled={!dirty || saving}
                                                    onClick={save}
                                                    sx={{
                                                        textTransform: 'none',
                                                        fontWeight: 600,
                                                        borderRadius: '12px',
                                                        background: 'linear-gradient(135deg, #e53935 0%, #d32f2f 100%)',
                                                        boxShadow: '0 4px 12px rgba(229, 57, 53, 0.3)',
                                                        '&:hover': {
                                                            background: 'linear-gradient(135deg, #d32f2f 0%, #c62828 100%)',
                                                        },
                                                        '&.Mui-disabled': {
                                                            background: '#E5E7EB',
                                                            color: '#9CA3AF',
                                                            boxShadow: 'none',
                                                        },
                                                    }}
                                                >
                                                    {saving ? 'Saving…' : 'Save'}
                                                </Button>
                                            )}
                                        </Stack>
                                        <Divider sx={{ mb: 2, borderColor: '#E5E7EB' }} />
                                        {grouped.map(([module, entries]) => (
                                            <Box key={module} sx={{ mb: 2.5 }}>
                                                <Typography
                                                    variant="subtitle2"
                                                    sx={{
                                                        textTransform: 'capitalize',
                                                        mb: 0.75,
                                                        color: '#374151',
                                                        fontWeight: 700,
                                                    }}
                                                >
                                                    {module}
                                                </Typography>
                                                <Stack>
                                                    {entries.map((entry) => (
                                                        <FormControlLabel
                                                            key={entry.key}
                                                            control={(
                                                                <Checkbox
                                                                    size="small"
                                                                    checked={draft.includes(entry.key)}
                                                                    onChange={() => toggleKey(entry.key)}
                                                                    disabled={!canEdit}
                                                                    sx={{
                                                                        color: '#D1D5DB',
                                                                        '&.Mui-checked': { color: RED },
                                                                    }}
                                                                />
                                                            )}
                                                            label={(
                                                                <Box>
                                                                    <Typography variant="body2" sx={{ color: '#111827', fontWeight: 500 }}>
                                                                        {entry.label}
                                                                    </Typography>
                                                                    <Typography variant="caption" sx={{ color: '#9CA3AF' }}>
                                                                        {entry.key}
                                                                        {entry.risk !== 'normal' ? ` · ${entry.risk}` : ''}
                                                                        {entry.nonDelegatable ? ' · non-delegatable' : ''}
                                                                    </Typography>
                                                                </Box>
                                                            )}
                                                            sx={{ alignItems: 'flex-start', ml: 0, mr: 0, mb: 0.25 }}
                                                        />
                                                    ))}
                                                </Stack>
                                            </Box>
                                        ))}
                                    </>
                                )}
                            </Box>
                        </Stack>
                    </Box>
                )}
            </DialogContent>

            <DialogActions
                sx={{
                    padding: '20px 24px',
                    backgroundColor: 'white',
                    borderTop: '1px solid #E5E7EB',
                    gap: 2,
                }}
            >
                <Button
                    onClick={onClose}
                    variant="outlined"
                    sx={{
                        borderRadius: '12px',
                        borderColor: '#D1D5DB',
                        color: '#6B7280',
                        textTransform: 'none',
                        fontWeight: 500,
                        padding: '8px 20px',
                        '&:hover': {
                            borderColor: '#9CA3AF',
                            backgroundColor: '#F9FAFB',
                        },
                    }}
                >
                    Close
                </Button>
            </DialogActions>
        </Dialog>
    );
};

export default RolesPermissionsModal;
