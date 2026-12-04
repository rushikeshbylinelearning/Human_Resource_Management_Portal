import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
    Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle,
    FormControl, IconButton, InputLabel, MenuItem, Paper, Select, Stack,
    Tab, Table, TableBody, TableCell, TableContainer, TableHead, TablePagination, TableRow,
    Tabs, TextField, Typography,
} from '@mui/material';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import RefreshIcon from '@mui/icons-material/Refresh';
import BadgeOutlinedIcon from '@mui/icons-material/BadgeOutlined';
import SchoolOutlinedIcon from '@mui/icons-material/SchoolOutlined';
import axios from '../api/axios';
import { useAuth } from '../context/AuthContext';
import PageHeroHeader from './PageHeroHeader';
import TenureReviewDialog from './TenureReviewDialog';
import LifecycleSettingsDrawer from './LifecycleSettingsDrawer';
import { tabBarSx } from '../theme/policiesPageTheme';
import '../styles/EmployeesPage.css';

const ACCENT = '#c62828';
const INK = '#1a1a1a';
const MUTED = '#6b7280';
const LINE = '#e8eaed';

const statusTone = (status) => {
    if (status === 'Overdue' || status === 'Discontinued') return { bg: '#fef2f2', color: '#b91c1c' };
    if (status === 'Completing Soon') return { bg: '#fff7ed', color: '#c2410c' };
    if (status === 'Confirmed' || status === 'Completed' || status === 'Converted to Employee') return { bg: '#ecfdf3', color: '#15803d' };
    if (status === 'Extended') return { bg: '#eff6ff', color: '#1d4ed8' };
    if (status === 'Active') return { bg: '#f0fdfa', color: '#0f766e' };
    return { bg: '#f8fafc', color: '#475569' };
};

const initialsOf = (name) => String(name || '?')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();

const calendarGap = (from, to) => {
    const start = String(from || '').slice(0, 10);
    const end = String(to || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) return 0;
    const [startYear, startMonth, startDay] = start.split('-').map(Number);
    const [endYear, endMonth, endDay] = end.split('-').map(Number);
    return Math.round((Date.UTC(endYear, endMonth - 1, endDay) - Date.UTC(startYear, startMonth - 1, startDay)) / 86400000);
};

const dayLabel = (value) => {
    const amount = Number(value) || 0;
    const text = Number.isInteger(amount) ? String(amount) : String(amount);
    return `${text} ${amount === 1 ? 'day' : 'days'}`;
};

const formatMonth = (value) => {
    const [year, month] = String(value || '').split('-').map(Number);
    if (!year || !month) return value || '—';
    return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('en-IN', {
        month: 'long', year: 'numeric', timeZone: 'UTC',
    });
};

const formatDate = (value) => {
    if (!value) return '—';
    const key = String(value).slice(0, 10);
    const [year, month, day] = key.split('-').map(Number);
    if (!year || !month || !day) return '—';
    return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('en-IN', {
        day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC',
    });
};

const ProbationTracker = () => {
    const { user } = useAuth();
    const [searchParams, setSearchParams] = useSearchParams();
    const reviewId = searchParams.get('review') || '';
    const allowed = user?.role === 'Admin' || user?.role === 'HR';
    const tab = searchParams.get('tab') === 'internship' ? 'internship' : 'probation';
    const focus = searchParams.get('focus') || '';

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [rows, setRows] = useState([]);
    const [status, setStatus] = useState('all');
    const [sort, setSort] = useState({ key: 'daysLeft', direction: 'asc' });
    const [page, setPage] = useState(0);
    const [rowsPerPage, setRowsPerPage] = useState(10);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [settings, setSettings] = useState(null);
    const [assignees, setAssignees] = useState([]);
    const [action, setAction] = useState(null);
    const [detail, setDetail] = useState(null);

    const load = useCallback(async () => {
        if (!allowed) return;
        setLoading(true);
        setError('');
        try {
            const path = tab === 'internship' ? '/probation/internships' : '/probation/tracker';
            const response = await axios.get(path);
            setRows(tab === 'internship' ? (response.data.interns || []) : (response.data.employees || []));
            const people = await axios.get('/probation/assignees');
            setAssignees(people.data || []);
        } catch (err) {
            setError(err.response?.data?.error || 'Failed to load lifecycle records.');
        } finally {
            setLoading(false);
        }
    }, [allowed, tab]);

    useEffect(() => { load(); }, [load]);

    const openSettings = async () => {
        setSettingsOpen(true);
        try {
            const [settingsResponse, peopleResponse] = await Promise.all([
                axios.get('/probation/settings'),
                axios.get('/probation/assignees'),
            ]);
            setSettings(settingsResponse.data);
            setAssignees(peopleResponse.data || []);
        } catch (err) {
            setError(err.response?.data?.error || 'Failed to load settings.');
        }
    };

    const filtered = useMemo(() => {
        const list = rows.filter((row) => {
            if (row.isActive === false) return false;
            if (status !== 'all' && row.status !== status) return false;
            return true;
        });
        const factor = sort.direction === 'asc' ? 1 : -1;
        return [...list].sort((a, b) => {
            const left = a[sort.key];
            const right = b[sort.key];
            if (typeof left === 'number' && typeof right === 'number') return (left - right) * factor;
            return String(left || '').localeCompare(String(right || '')) * factor;
        });
    }, [rows, status, sort]);

    useEffect(() => { setPage(0); }, [status, tab]);

    const pageRows = filtered.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage);
    const baseField = tab === 'internship' ? 'baseInternshipEndDate' : 'baseProbationEndDate';
    const endField = tab === 'internship' ? 'finalInternshipEndDate' : 'finalProbationEndDate';
    const columns = tab === 'probation'
        ? [['employeeName', 'Person'], ['department', 'Department'], ['originalJoiningDate', 'Joined'], ['probationStartDate', 'Start'], ['probationDurationMonths', 'Duration'], ['baseProbationEndDate', 'Base completion'], ['finalProbationEndDate', 'Actual completion'], ['reportingManager', 'Assigned'], ['daysLeft', 'Days'], ['status', 'Status'], ['pendingAction', 'Decision']]
        : [['employeeName', 'Person'], ['department', 'Department'], ['originalJoiningDate', 'Joined'], ['internshipStartDate', 'Start'], ['internshipDurationMonths', 'Duration'], ['baseInternshipEndDate', 'Base completion'], ['finalInternshipEndDate', 'Actual completion'], ['mentor', 'Assigned'], ['daysLeft', 'Days'], ['status', 'Status'], ['conversionDecision', 'Decision']];
    const summaryCards = useMemo(() => {
        const open = rows.filter((row) => row.isActive !== false);
        const count = (name) => open.filter((row) => row.status === name).length;
        return [
            { id: 'all', label: 'Open records', value: open.length, note: tab === 'internship' ? 'Internships' : 'Probation' },
            { id: 'Overdue', label: 'Overdue', value: count('Overdue'), note: 'Past the actual date' },
            { id: 'Completing Soon', label: 'Completing soon', value: count('Completing Soon'), note: 'Within 15 days' },
            { id: 'Extended', label: 'Extended', value: count('Extended'), note: 'Completion date moved' },
        ];
    }, [rows, tab]);

    const toggleSort = (key) => {
        setSort((current) => (
            current.key === key
                ? { key, direction: current.direction === 'asc' ? 'desc' : 'asc' }
                : { key, direction: 'asc' }
        ));
    };

    const openDetail = async (row) => {
        setDetail({ ...row, history: [], breakdown: null, breakdownLoading: true });
        try {
            const response = await axios.get(`/probation/history/${row.employeeId}`, { params: { kind: tab } });
            setDetail({
                ...row,
                history: response.data.history || [],
                breakdown: response.data.breakdown || { months: [] },
                breakdownLoading: false,
            });
        } catch (err) {
            setDetail((current) => (current ? { ...current, breakdownLoading: false } : current));
            setError(err.response?.data?.error || 'Failed to load record details.');
        }
    };

    if (!allowed) {
        return <Alert severity="error">Probation management is limited to Admin and HR.</Alert>;
    }

    return (
        <Box sx={{ color: INK }}>
            <PageHeroHeader
                eyebrow="Lifecycle"
                title="Probation Management"
                description="Track internship and probation dates, reminders, and HR decisions."
                actionArea={(
                    <Stack direction="row" spacing={1} alignItems="center">
                        <Button
                            variant="contained"
                            startIcon={<SettingsOutlinedIcon />}
                            onClick={openSettings}
                            sx={{
                                backgroundColor: '#D32F2F',
                                color: '#fff',
                                borderRadius: '8px',
                                textTransform: 'none',
                                fontWeight: 600,
                                boxShadow: 'none',
                                '&:hover': { backgroundColor: '#B71C1C', boxShadow: 'none' },
                            }}
                        >
                            Settings
                        </Button>
                        <IconButton
                            aria-label="Refresh"
                            onClick={load}
                            sx={{
                                backgroundColor: '#ffffff',
                                border: '1px solid #dee2e6',
                                borderRadius: '8px',
                                padding: '8px',
                                '&:hover': { backgroundColor: '#f8f9fa', borderColor: '#adb5bd' },
                            }}
                        >
                            <RefreshIcon sx={{ fontSize: '1.2rem', color: '#495057' }} />
                        </IconButton>
                    </Stack>
                )}
            />

            {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>{error}</Alert>}
            {notice && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setNotice('')}>{notice}</Alert>}

            <Box className="employees-tabs-wrap">
                <Tabs
                    value={tab}
                    onChange={(_, value) => {
                        const next = new URLSearchParams(searchParams);
                        next.set('tab', value);
                        setSearchParams(next);
                    }}
                    variant="scrollable"
                    scrollButtons="auto"
                    sx={{ ...tabBarSx, flex: 1, minWidth: 0 }}
                >
                    <Tab value="probation" icon={<BadgeOutlinedIcon sx={{ fontSize: 18 }} />} iconPosition="start" label="Employee Probation" disableRipple />
                    <Tab value="internship" icon={<SchoolOutlinedIcon sx={{ fontSize: 18 }} />} iconPosition="start" label="Internship" disableRipple />
                </Tabs>
            </Box>

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: 1.25, mb: 1.5 }}>
                {summaryCards.map((card) => {
                    const selected = card.id === 'all' ? status === 'all' : status === card.id;
                    const tone = card.id === 'Overdue' ? '#b91c1c' : card.id === 'Completing Soon' ? '#c2410c' : card.id === 'Extended' ? '#1d4ed8' : '#111827';
                    return (
                        <Box
                            key={card.id}
                            component="button"
                            type="button"
                            onClick={() => setStatus(selected && card.id !== 'all' ? 'all' : card.id)}
                            sx={{
                                fontFamily: 'inherit',
                                width: '100%',
                                textAlign: 'left',
                                border: selected ? '1px solid #e8b4b4' : '1px solid #e8edf3',
                                bgcolor: selected ? '#fff8f8' : '#fff',
                                borderRadius: '14px',
                                px: 1.75,
                                py: 1.4,
                                cursor: 'pointer',
                                boxShadow: '0 1px 2px rgba(16, 24, 40, 0.04)',
                                '&:hover': { borderColor: '#d7dee8', bgcolor: selected ? '#fff8f8' : '#fcfcfd' },
                            }}
                        >
                            <Typography sx={{ fontSize: 12, fontWeight: 650, color: '#64748b' }}>{card.label}</Typography>
                            <Typography sx={{ fontSize: 26, fontWeight: 750, letterSpacing: '-0.04em', color: tone, lineHeight: 1.15, mt: 0.35 }}>{card.value}</Typography>
                            <Typography sx={{ fontSize: 12, color: '#94a3b8', mt: 0.35 }}>{card.note}</Typography>
                        </Box>
                    );
                })}
            </Box>

            <Paper
                elevation={0}
                sx={{
                    borderRadius: '16px',
                    border: '1px solid #e8edf3',
                    boxShadow: '0 1px 2px rgba(16, 24, 40, 0.04), 0 10px 28px rgba(16, 24, 40, 0.04)',
                    overflow: 'hidden',
                    bgcolor: '#fff',
                }}
            >
                <TableContainer sx={{ maxHeight: 'calc(100vh - 320px)' }}>
                    <Table stickyHeader size="medium" sx={{ minWidth: 1120 }}>
                        <TableHead>
                            <TableRow>
                                {columns.map(([key, label]) => (
                                    <TableCell
                                        key={key}
                                        onClick={() => toggleSort(key)}
                                        sx={{
                                            fontWeight: 700,
                                            fontSize: 11,
                                            letterSpacing: '0.06em',
                                            textTransform: 'uppercase',
                                            color: sort.key === key ? '#111827' : '#64748b',
                                            bgcolor: '#f8fafc',
                                            cursor: 'pointer',
                                            whiteSpace: 'nowrap',
                                            borderBottom: '1px solid #e8edf3',
                                            py: 1.5,
                                            userSelect: 'none',
                                        }}
                                    >
                                        {label}{sort.key === key ? (sort.direction === 'asc' ? ' ↑' : ' ↓') : ''}
                                    </TableCell>
                                ))}
                                <TableCell sx={{ bgcolor: '#f8fafc', borderBottom: '1px solid #e8edf3' }} />
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {loading && (
                                <TableRow>
                                    <TableCell colSpan={columns.length + 1} sx={{ py: 6, textAlign: 'center', color: '#64748b' }}>
                                        Loading records…
                                    </TableCell>
                                </TableRow>
                            )}
                            {!loading && pageRows.length === 0 && (
                                <TableRow>
                                    <TableCell colSpan={columns.length + 1} sx={{ py: 6, textAlign: 'center', color: '#64748b' }}>
                                        No active records.
                                    </TableCell>
                                </TableRow>
                            )}
                            {!loading && pageRows.map((row) => {
                                const tone = statusTone(row.status);
                                const days = Number(row.daysLeft);
                                const decision = tab === 'internship' ? row.conversionDecision : row.pendingAction;
                                const canConvert = tab === 'internship' && !['Completed', 'Discontinued', 'Converted to Employee'].includes(row.status);
                                const canConfirm = tab === 'probation' && !['Confirmed', 'Discontinued'].includes(row.status);
                                const owner = tab === 'internship' ? (row.mentor || '—') : (row.reportingManager || '—');
                                return (
                                    <TableRow
                                        key={row.employeeId}
                                        hover
                                        onClick={() => openDetail(row)}
                                        sx={{
                                            cursor: 'pointer',
                                            bgcolor: focus === String(row.employeeId) ? '#fff7f7' : '#fff',
                                            '&:hover': { bgcolor: '#f8fafc' },
                                            '& td': { borderBottom: '1px solid #f1f5f9', py: 1.4, color: '#1f2937', fontSize: 13.5 },
                                        }}
                                    >
                                        <TableCell>
                                            <Stack direction="row" spacing={1.25} alignItems="center">
                                                <Box sx={{
                                                    width: 36,
                                                    height: 36,
                                                    borderRadius: '12px',
                                                    bgcolor: '#fff1f2',
                                                    color: '#be123c',
                                                    display: 'grid',
                                                    placeItems: 'center',
                                                    fontSize: 12,
                                                    fontWeight: 700,
                                                    flexShrink: 0,
                                                }}
                                                >
                                                    {initialsOf(row.employeeName)}
                                                </Box>
                                                <Box sx={{ minWidth: 140 }}>
                                                    <Typography sx={{ fontWeight: 680, fontSize: 14, color: '#111827', lineHeight: 1.2 }}>{row.employeeName}</Typography>
                                                    <Typography sx={{ fontSize: 12, color: '#94a3b8', lineHeight: 1.35 }}>
                                                        {row.employeeCode} · {row.designation || 'No role'}
                                                    </Typography>
                                                </Box>
                                            </Stack>
                                        </TableCell>
                                        <TableCell sx={{ color: '#475569 !important' }}>{row.department || '—'}</TableCell>
                                        <TableCell sx={{ whiteSpace: 'nowrap', color: '#475569 !important' }}>{formatDate(row.originalJoiningDate || row.joiningDate)}</TableCell>
                                        <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDate(tab === 'internship' ? row.internshipStartDate : row.probationStartDate)}</TableCell>
                                        <TableCell sx={{ color: '#475569 !important' }}>{tab === 'internship' ? row.internshipDurationMonths : row.probationDurationMonths} mo</TableCell>
                                        <TableCell sx={{ whiteSpace: 'nowrap', color: '#64748b !important' }}>{formatDate(row[baseField] || (tab === 'internship' ? row.internshipOriginalEndDate : row.probationPeriodEnd))}</TableCell>
                                        <TableCell sx={{ whiteSpace: 'nowrap' }}>
                                            <Typography sx={{ fontWeight: 700, fontSize: 13.5, color: '#111827' }}>{formatDate(row[endField])}</Typography>
                                            {Number(row.extendedByDays) > 0 && (
                                                <Typography sx={{ fontSize: 12, fontWeight: 700, color: '#1d4ed8', lineHeight: 1.3 }}>
                                                    +{dayLabel(row.extendedByDays)}
                                                </Typography>
                                            )}
                                        </TableCell>
                                        <TableCell>
                                            <Typography sx={{ fontSize: 13.5, color: '#1f2937', lineHeight: 1.25 }}>{owner}</Typography>
                                            <Typography sx={{ fontSize: 12, color: '#94a3b8', lineHeight: 1.35 }}>HR · {row.hrResponsible || '—'}</Typography>
                                        </TableCell>
                                        <TableCell>
                                            <Box component="span" sx={{
                                                fontWeight: 750,
                                                fontVariantNumeric: 'tabular-nums',
                                                color: days < 0 ? '#b91c1c' : days <= 14 ? '#c2410c' : '#0f766e',
                                            }}
                                            >
                                                {row.daysLeft}
                                            </Box>
                                        </TableCell>
                                        <TableCell>
                                            <Box component="span" sx={{
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                px: 1,
                                                py: 0.4,
                                                borderRadius: '999px',
                                                bgcolor: tone.bg,
                                                color: tone.color,
                                                fontSize: 12,
                                                fontWeight: 700,
                                                whiteSpace: 'nowrap',
                                            }}
                                            >
                                                {row.status}
                                            </Box>
                                        </TableCell>
                                        <TableCell sx={{ color: decision === 'Pending' || decision === 'Monitor' ? '#94a3b8 !important' : '#334155 !important', fontWeight: 600, maxWidth: 180 }}>
                                            {decision || '—'}
                                        </TableCell>
                                        <TableCell sx={{ whiteSpace: 'nowrap' }} onClick={(event) => event.stopPropagation()}>
                                            <Button size="small" onClick={() => openDetail(row)} sx={{ color: '#334155', fontWeight: 650, textTransform: 'none', minWidth: 0, px: 1, borderRadius: '8px' }}>Details</Button>
                                            <Button size="small" onClick={() => {
                                                const next = new URLSearchParams(searchParams);
                                                next.set('review', row.employeeId);
                                                setSearchParams(next);
                                            }} sx={{ color: ACCENT, fontWeight: 700, textTransform: 'none', minWidth: 0, px: 1, borderRadius: '8px' }}>Review</Button>
                                            {canConvert && (
                                                <Button size="small" onClick={() => setAction({ type: 'convert', row })} sx={{ color: '#fff', bgcolor: ACCENT, fontWeight: 700, textTransform: 'none', minWidth: 0, px: 1.25, borderRadius: '8px', '&:hover': { bgcolor: '#b71c1c' } }}>Convert</Button>
                                            )}
                                            {canConfirm && (
                                                <Button size="small" onClick={() => setAction({ type: 'confirm', row })} sx={{ color: '#fff', bgcolor: ACCENT, fontWeight: 700, textTransform: 'none', minWidth: 0, px: 1.25, ml: 0.5, borderRadius: '8px', '&:hover': { bgcolor: '#b71c1c' } }}>Confirm</Button>
                                            )}
                                        </TableCell>
                                    </TableRow>
                                );
                            })}
                        </TableBody>
                    </Table>
                </TableContainer>
                <TablePagination
                    component="div"
                    count={filtered.length}
                    page={page}
                    onPageChange={(_, next) => setPage(next)}
                    rowsPerPage={rowsPerPage}
                    onRowsPerPageChange={(event) => { setRowsPerPage(parseInt(event.target.value, 10)); setPage(0); }}
                    rowsPerPageOptions={[10, 25, 50]}
                    sx={{ borderTop: '1px solid #eef2f6', color: '#64748b' }}
                />
            </Paper>

            <TenureReviewDialog
                employeeId={reviewId}
                open={Boolean(reviewId)}
                onClose={() => {
                    const next = new URLSearchParams(searchParams);
                    next.delete('review');
                    setSearchParams(next);
                }}
            />
            <DetailDialog
                detail={detail}
                tab={tab}
                onClose={() => setDetail(null)}
                onAction={(type) => setAction({ type, row: detail })}
            />
            <ActionDialog
                action={action}
                assignees={assignees}
                onClose={() => setAction(null)}
                onDone={(message) => { setAction(null); setDetail(null); setNotice(message); load(); }}
                onError={setError}
            />
            <LifecycleSettingsDrawer
                open={settingsOpen}
                settings={settings}
                assignees={assignees}
                onClose={() => setSettingsOpen(false)}
                onSaved={(message) => { setNotice(message); setSettingsOpen(false); }}
                onError={setError}
            />
        </Box>
    );
};

const monthRows = (month) => [...(month.leaves || []), ...(month.absences || [])]
    .sort((left, right) => String(left.date).localeCompare(String(right.date)));

const DetailDialog = ({ detail, tab, onClose, onAction }) => {
    const breakdown = detail?.breakdown;
    const periodLabel = tab === 'internship' ? 'Internship' : 'Probation';
    const start = tab === 'internship' ? detail?.internshipStartDate : detail?.probationStartDate;
    const months = tab === 'internship' ? detail?.internshipDurationMonths : detail?.probationDurationMonths;
    const baseDate = tab === 'internship'
        ? (detail?.baseInternshipEndDate || detail?.internshipOriginalEndDate)
        : detail?.baseProbationEndDate;
    const actualDate = tab === 'internship' ? detail?.finalInternshipEndDate : detail?.finalProbationEndDate;
    const gapDays = Math.max(
        0,
        calendarGap(baseDate, actualDate),
        Number(detail?.extendedByDays) || 0,
        Number(breakdown?.extendedByDays) || 0,
    );
    const facts = detail ? [
        ['Start', formatDate(start)],
        ['Duration', `${months || '—'} months`],
        ['Base completion', formatDate(baseDate)],
        ['Actual completion', formatDate(actualDate)],
        ['Extended by', gapDays > 0 ? dayLabel(gapDays) : '0 days'],
        ['Days remaining', String(detail.daysLeft ?? '—')],
        [tab === 'internship' ? 'Mentor' : 'Manager', tab === 'internship' ? (detail.mentor || '—') : (detail.reportingManager || '—')],
        ['HR', detail.hrResponsible || '—'],
    ] : [];

    const tone = detail ? statusTone(detail.status) : null;
    return (
    <Dialog
        open={Boolean(detail)}
        onClose={onClose}
        fullWidth
        maxWidth="md"
        PaperProps={{ sx: { borderRadius: '18px', overflow: 'hidden' } }}
    >
        <DialogTitle sx={{ px: 3, pt: 2.5, pb: 2, borderBottom: '1px solid #eef2f6' }}>
            {detail && (
                <Stack direction="row" spacing={1.5} alignItems="center">
                    <Box sx={{
                        width: 44,
                        height: 44,
                        borderRadius: '14px',
                        bgcolor: '#fff1f2',
                        color: '#be123c',
                        display: 'grid',
                        placeItems: 'center',
                        fontWeight: 750,
                        flexShrink: 0,
                    }}
                    >
                        {initialsOf(detail.employeeName)}
                    </Box>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography sx={{ fontSize: 18, fontWeight: 750, color: '#111827', letterSpacing: '-0.02em', lineHeight: 1.2 }}>{detail.employeeName}</Typography>
                        <Typography sx={{ fontSize: 13, color: '#64748b', mt: 0.25 }}>
                            {detail.employeeCode} · {periodLabel} · {detail.department || 'No department'}
                        </Typography>
                    </Box>
                    <Box component="span" sx={{ px: 1.1, py: 0.45, borderRadius: '999px', bgcolor: tone.bg, color: tone.color, fontSize: 12, fontWeight: 750 }}>
                        {detail.status}
                    </Box>
                </Stack>
            )}
        </DialogTitle>
        <DialogContent sx={{ px: 3, py: 2.5 }}>
            {detail && (
                <Stack spacing={2.5}>
                    <Typography sx={{ fontSize: 13.5, color: '#475569' }}>
                        {detail.designation || 'No designation'} · Joined {formatDate(detail.originalJoiningDate || detail.joiningDate)}
                    </Typography>
                    <Box sx={{
                        display: 'grid',
                        gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(4, 1fr)' },
                        gap: 1,
                    }}
                    >
                        {facts.map(([label, value]) => (
                            <Box key={label} sx={{ border: '1px solid #eef2f6', borderRadius: '12px', px: 1.4, py: 1.15, bgcolor: label === 'Actual completion' || label === 'Extended by' ? '#f8fafc' : '#fff' }}>
                                <Typography sx={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: '#94a3b8' }}>{label}</Typography>
                                <Typography sx={{ fontSize: 14.5, fontWeight: 720, color: '#111827', mt: 0.4, letterSpacing: '-0.01em' }}>{value}</Typography>
                            </Box>
                        ))}
                    </Box>
                    <Box>
                        <Typography sx={{ fontSize: 15, fontWeight: 750, letterSpacing: '-0.02em', color: '#111827' }}>Leave and absence dates</Typography>
                        {detail.breakdownLoading && <Typography sx={{ fontSize: 13.5, color: '#64748b', mt: 1 }}>Loading every leave and absence date…</Typography>}
                        {!detail.breakdownLoading && breakdown && (
                            <Typography sx={{ fontSize: 13.5, color: '#475569', mt: 0.75, mb: 1.25 }}>
                                Base completion {formatDate(baseDate)} + {dayLabel(gapDays)} = actual completion {formatDate(actualDate)}.
                                {' '}Leave {dayLabel(breakdown.leaveDays)} · Absence {dayLabel(breakdown.absentDays)}.
                                {breakdown.locked ? ' This actual date was revised and no longer moves when new leave or absence is added.' : ''}
                            </Typography>
                        )}
                        {!detail.breakdownLoading && (breakdown?.months || []).length === 0 && (
                            <Typography sx={{ fontSize: 13.5, color: '#64748b' }}>
                                No leave or absence dates were found between the start date and today.
                            </Typography>
                        )}
                        {(breakdown?.months || []).length > 0 && (
                            <TableContainer sx={{ border: '1px solid #e8edf3', borderRadius: '12px' }}>
                                <Table size="small">
                                    <TableHead>
                                        <TableRow>
                                            {['Month', 'Date', 'Type', 'Detail', 'Days'].map((label) => (
                                                <TableCell key={label} align={label === 'Days' ? 'right' : 'left'} sx={{ fontSize: 11, fontWeight: 750, letterSpacing: '0.05em', textTransform: 'uppercase', color: '#64748b', bgcolor: '#f8fafc', whiteSpace: 'nowrap' }}>
                                                    {label}
                                                </TableCell>
                                            ))}
                                        </TableRow>
                                    </TableHead>
                                    <TableBody>
                                        {breakdown.months.map((month) => {
                                            const items = monthRows(month);
                                            return items.map((item, index) => (
                                                <TableRow key={`${month.month}-${item.date}-${item.label}-${index}`}>
                                                    {index === 0 && (
                                                        <TableCell rowSpan={items.length} sx={{ verticalAlign: 'top', fontWeight: 750, color: '#111827', borderRight: '1px solid #f1f5f9', minWidth: 150 }}>
                                                            {formatMonth(month.month)}
                                                            <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#64748b', mt: 0.4 }}>
                                                                Leave {dayLabel(month.leaveDays)}
                                                            </Typography>
                                                            <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#64748b' }}>
                                                                Absence {dayLabel(month.absentDays)}
                                                            </Typography>
                                                        </TableCell>
                                                    )}
                                                    <TableCell sx={{ whiteSpace: 'nowrap', fontWeight: 650 }}>{formatDate(item.date)}</TableCell>
                                                    <TableCell sx={{ fontWeight: 750, color: `${item.kind === 'leave' ? '#b45309' : '#b91c1c'} !important`, whiteSpace: 'nowrap' }}>
                                                        {item.kind === 'leave' ? 'Leave' : 'Absent'}
                                                    </TableCell>
                                                    <TableCell sx={{ color: '#475569 !important' }}>{item.label}</TableCell>
                                                    <TableCell align="right" sx={{ fontWeight: 750, fontVariantNumeric: 'tabular-nums' }}>{item.days}</TableCell>
                                                </TableRow>
                                            ));
                                        })}
                                    </TableBody>
                                </Table>
                            </TableContainer>
                        )}
                    </Box>
                    <Box>
                        <Typography sx={{ fontSize: 15, fontWeight: 750, letterSpacing: '-0.02em', color: '#111827', mb: 0.75 }}>History</Typography>
                        {(detail.history || []).length === 0 && <Typography sx={{ fontSize: 13.5, color: '#64748b' }}>No lifecycle actions recorded yet.</Typography>}
                        {(detail.history || []).slice().reverse().map((item, index) => (
                            <Typography key={`${item.action}-${index}`} sx={{ fontSize: 13.5, color: '#334155' }}>
                                {formatDate(item.at)} · {item.action} · {item.byName || 'HR'}{item.note ? ` · ${item.note}` : ''}
                            </Typography>
                        ))}
                    </Box>
                </Stack>
            )}
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 1.75, borderTop: '1px solid #eef2f6', gap: 1 }}>
            {tab === 'internship' && detail && !['Completed', 'Discontinued', 'Converted to Employee'].includes(detail.status) && (
                <>
                    <Button onClick={() => onAction('extend')} sx={{ textTransform: 'none', fontWeight: 650, color: '#334155' }}>Extend</Button>
                    <Button onClick={() => onAction('complete')} sx={{ textTransform: 'none', fontWeight: 650, color: '#334155' }}>Complete</Button>
                    <Button color="error" onClick={() => onAction('discontinue')} sx={{ textTransform: 'none', fontWeight: 650 }}>Discontinue</Button>
                    <Button onClick={() => onAction('convert')} sx={{ textTransform: 'none', fontWeight: 700, color: '#fff', bgcolor: ACCENT, borderRadius: '8px', '&:hover': { bgcolor: '#b71c1c' } }}>Convert</Button>
                </>
            )}
            {tab === 'probation' && detail && !['Confirmed', 'Discontinued'].includes(detail.status) && (
                <>
                    <Button onClick={() => onAction('extend-probation')} sx={{ textTransform: 'none', fontWeight: 650, color: '#334155' }}>Extend</Button>
                    <Button color="error" onClick={() => onAction('unsuccessful')} sx={{ textTransform: 'none', fontWeight: 650 }}>Unsuccessful</Button>
                    <Button onClick={() => onAction('confirm')} sx={{ textTransform: 'none', fontWeight: 700, color: '#fff', bgcolor: ACCENT, borderRadius: '8px', '&:hover': { bgcolor: '#b71c1c' } }}>Confirm</Button>
                </>
            )}
            <Button onClick={onClose} sx={{ textTransform: 'none', fontWeight: 650, color: '#64748b', ml: 'auto' }}>Close</Button>
        </DialogActions>
    </Dialog>
    );
};

const ActionDialog = ({ action, assignees, onClose, onDone, onError }) => {
    const row = action?.row;
    const [form, setForm] = useState({});
    useEffect(() => {
        if (!row) return;
        const today = new Date().toISOString().slice(0, 10);
        setForm({
            effectiveDate: row.finalInternshipEndDate || today,
            probationStartDate: row.finalInternshipEndDate || today,
            probationDurationMonths: 6,
            completionDate: today,
            revisedEndDate: row.finalInternshipEndDate || row.finalProbationEndDate || today,
            additionalMonths: '',
            reason: '',
            note: '',
            department: row.department || '',
            designation: row.designation || '',
            reportingPerson: row.reportingPersonId || '',
            hrResponsiblePerson: row.hrResponsiblePersonId || '',
        });
    }, [row, action?.type]);

    if (!action) return null;
    const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
    const personSelect = (label, key) => (
        <FormControl fullWidth size="small">
            <InputLabel>{label}</InputLabel>
            <Select label={label} value={form[key] || ''} onChange={set(key)}>
                <MenuItem value="">Unassigned</MenuItem>
                {assignees.map((person) => (
                    <MenuItem key={person._id} value={person._id}>{person.fullName} · {person.role}</MenuItem>
                ))}
            </Select>
        </FormControl>
    );

    const submit = async () => {
        try {
            const id = row.employeeId;
            if (action.type === 'convert') {
                await axios.post(`/probation/internships/${id}/convert`, form);
                onDone('Intern converted. Original joining date was kept.');
            } else if (action.type === 'complete') {
                await axios.post(`/probation/internships/${id}/complete`, form);
                onDone('Internship marked complete.');
            } else if (action.type === 'extend') {
                await axios.post(`/probation/internships/${id}/extend`, form);
                onDone('Internship extended.');
            } else if (action.type === 'discontinue') {
                await axios.post(`/probation/internships/${id}/discontinue`, form);
                onDone('Internship discontinued.');
            } else if (action.type === 'confirm') {
                await axios.post(`/probation/employees/${id}/confirm`, { effectiveDate: form.effectiveDate, note: form.note, employmentStatus: 'Permanent' });
                onDone('Employee confirmed.');
            } else if (action.type === 'extend-probation') {
                await axios.post(`/probation/employees/${id}/extend`, {
                    reason: form.reason,
                    revisedEndDate: form.revisedEndDate || undefined,
                    additionalMonths: form.additionalMonths || undefined,
                });
                onDone('Probation extended.');
            } else if (action.type === 'unsuccessful') {
                await axios.post(`/probation/employees/${id}/unsuccessful`, form);
                onDone('Probation marked unsuccessful and the account was deactivated.');
            }
        } catch (err) {
            onError(err.response?.data?.error || 'The action could not be saved.');
        }
    };

    return (
        <Dialog open onClose={onClose} fullWidth maxWidth="sm">
            <DialogTitle>
                {action.type === 'convert' && 'Convert to employee'}
                {action.type === 'complete' && 'Complete internship'}
                {action.type === 'extend' && 'Extend internship'}
                {action.type === 'discontinue' && 'Discontinue internship'}
                {action.type === 'confirm' && 'Confirm employee'}
                {action.type === 'extend-probation' && 'Extend probation'}
                {action.type === 'unsuccessful' && 'Mark probation unsuccessful'}
            </DialogTitle>
            <DialogContent>
                <Stack spacing={1.5} sx={{ pt: 1 }}>
                    <Typography variant="body2">{row.employeeName} · {row.employeeCode}</Typography>
                    {action.type === 'convert' && (
                        <>
                            <TextField size="small" label="Department" value={form.department || ''} onChange={set('department')} />
                            <TextField size="small" label="Designation" value={form.designation || ''} onChange={set('designation')} />
                            <TextField size="small" type="date" label="Conversion date" InputLabelProps={{ shrink: true }} value={form.effectiveDate || ''} onChange={set('effectiveDate')} />
                            <TextField size="small" type="date" label="Probation start" InputLabelProps={{ shrink: true }} value={form.probationStartDate || ''} onChange={set('probationStartDate')} />
                            <TextField size="small" type="number" label="Probation months" value={form.probationDurationMonths || 6} onChange={set('probationDurationMonths')} />
                            {personSelect('Reporting manager', 'reportingPerson')}
                            {personSelect('HR responsible', 'hrResponsiblePerson')}
                        </>
                    )}
                    {action.type === 'complete' && (
                        <TextField size="small" type="date" label="Completion date" InputLabelProps={{ shrink: true }} value={form.completionDate || ''} onChange={set('completionDate')} />
                    )}
                    {(action.type === 'extend' || action.type === 'extend-probation') && (
                        <>
                            <TextField size="small" type="date" label="Revised end date" InputLabelProps={{ shrink: true }} value={form.revisedEndDate || ''} onChange={set('revisedEndDate')} />
                            {action.type === 'extend-probation' && (
                                <TextField size="small" type="number" label="Or additional months" value={form.additionalMonths || ''} onChange={set('additionalMonths')} />
                            )}
                            <TextField size="small" label="Reason" value={form.reason || ''} onChange={set('reason')} required />
                        </>
                    )}
                    {action.type === 'discontinue' && (
                        <>
                            <TextField size="small" type="date" label="Effective date" InputLabelProps={{ shrink: true }} value={form.effectiveDate || ''} onChange={set('effectiveDate')} />
                            <TextField size="small" label="Reason" value={form.reason || ''} onChange={set('reason')} required />
                        </>
                    )}
                    {(action.type === 'confirm' || action.type === 'unsuccessful') && (
                        <TextField size="small" type="date" label="Effective date" InputLabelProps={{ shrink: true }} value={form.effectiveDate || ''} onChange={set('effectiveDate')} />
                    )}
                    {action.type === 'unsuccessful' && <TextField size="small" label="Reason" value={form.reason || ''} onChange={set('reason')} required />}
                    <TextField size="small" label="Note" value={form.note || ''} onChange={set('note')} />
                </Stack>
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>Cancel</Button>
                <Button variant="contained" sx={{ bgcolor: ACCENT }} onClick={submit}>Save</Button>
            </DialogActions>
        </Dialog>
    );
};

export default ProbationTracker;
