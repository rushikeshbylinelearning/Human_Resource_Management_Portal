import { useEffect, useState } from 'react';
import {
    Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle,
    Stack, TextField, Typography,
} from '@mui/material';
import axios from '../api/axios';

const line = (label, value) => (
    <Typography key={label} variant="body2">
        <strong>{label}: </strong>{value || '—'}
    </Typography>
);

const TenureReviewDialog = ({ employeeId, open, onClose }) => {
    const [review, setReview] = useState(null);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [form, setForm] = useState({
        remarks: '',
        effectiveDate: '',
        revisedEndDate: '',
        additionalMonths: '',
        scheduleMode: 'now',
        scheduleDate: '',
        scheduleTime: '10:00',
        message: '',
        notifyEmployee: false,
    });

    useEffect(() => {
        if (!open || !employeeId) return undefined;
        let active = true;
        setReview(null);
        setError('');
        setNotice('');
        axios.get(`/probation/review/${employeeId}`)
            .then((response) => {
                if (!active) return;
                setReview(response.data);
                setForm((current) => ({
                    ...current,
                    effectiveDate: response.data.employee?.expectedCompletion || '',
                    revisedEndDate: '',
                }));
            })
            .catch((err) => {
                if (active) setError(err.response?.data?.error || 'The tenure review could not be loaded.');
            });
        return () => { active = false; };
    }, [open, employeeId]);

    const submit = async (action) => {
        setError('');
        try {
            await axios.post(`/probation/review/${employeeId}/decide`, { ...form, action, kind: review?.employee?.kind });
            setNotice(action === 'approve' ? 'Completion approved.' : action === 'extend' ? 'Tenure extended.' : 'Decision saved as pending.');
            const response = await axios.get(`/probation/review/${employeeId}`);
            setReview(response.data);
        } catch (err) {
            setError(err.response?.data?.error || 'The decision could not be saved.');
        }
    };

    const updateNotice = async (noticeId, body) => {
        try {
            await axios.patch(`/probation/review/${employeeId}/schedules/${noticeId}`, body);
            const response = await axios.get(`/probation/review/${employeeId}`);
            setReview(response.data);
        } catch (err) {
            setError(err.response?.data?.error || 'The schedule could not be updated.');
        }
    };

    const employee = review?.employee;
    const attendance = review?.attendance;
    const preview = form.message || (employee?.kind === 'internship'
        ? 'The internship congratulations from settings will be used.'
        : 'The probation congratulations from settings will be used.');

    return (
        <Dialog open={open} onClose={onClose} fullWidth maxWidth="md">
            <DialogTitle>Tenure review</DialogTitle>
            <DialogContent dividers>
                {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                {notice && <Alert severity="success" sx={{ mb: 2 }}>{notice}</Alert>}
                {!review && !error && <Typography>Loading the tenure report…</Typography>}
                {employee && (
                    <Stack spacing={2}>
                        <Box>
                            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>Employee</Typography>
                            <Stack direction="row" spacing={2} alignItems="center" sx={{ mt: 1 }}>
                                {employee.profileImageUrl
                                    ? <Box component="img" src={employee.profileImageUrl} alt="" sx={{ width: 64, height: 64, borderRadius: '50%', objectFit: 'cover' }} />
                                    : <Box sx={{ width: 64, height: 64, borderRadius: '50%', bgcolor: '#fde8ea', color: '#c62828', display: 'grid', placeItems: 'center', fontWeight: 700 }}>{String(employee.fullName || '?').slice(0, 1)}</Box>}
                                <Stack spacing={0.25}>
                                    {line('Employee ID', employee.employeeCode)}
                                    {line('Name', employee.fullName)}
                                    {line('Department', employee.department)}
                                    {line('Designation', employee.designation)}
                                    {line('Classification', employee.employmentStatus)}
                                    {line('Joined', employee.joiningDate)}
                                    {line('Internship start', employee.internshipStartDate)}
                                    {line('Probation start', employee.probationStartDate)}
                                    {line('Expected completion', employee.expectedCompletion)}
                                    {line('Manager', employee.reportingManager)}
                                    {line('HR', employee.hrResponsible)}
                                    {line('HR intern', employee.hrIntern)}
                                </Stack>
                            </Stack>
                        </Box>
                        <Box>
                            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>Lifecycle history</Typography>
                            {(review.history || []).length === 0 && <Typography variant="body2">No lifecycle events recorded yet.</Typography>}
                            {(review.history || []).map((item, index) => (
                                <Typography key={`${item.action}-${index}`} variant="body2" sx={{ mt: 0.5 }}>
                                    {item.at || '—'} · {item.action}{item.note ? ` · ${item.note}` : ''}{item.byName ? ` · ${item.byName}` : ''}
                                </Typography>
                            ))}
                        </Box>
                        <Box>
                            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>Attendance and leave</Typography>
                            <Typography variant="body2" sx={{ color: '#4b5563', mb: 1 }}>{attendance?.explanation}</Typography>
                            {attendance && (
                                <Stack spacing={0.25}>
                                    {line('Total tenure days', attendance.totalTenureDays)}
                                    {line('Present days', attendance.presentDays)}
                                    {line('Half days', attendance.halfDays)}
                                    {line('Full-day leaves', attendance.fullDayLeaves)}
                                    {line('Half-day leaves', attendance.halfDayLeaves)}
                                    {line('Absent days', attendance.absentDays)}
                                    {line('Holidays', attendance.holidays)}
                                    {line('Weekly offs', attendance.weeklyOffs)}
                                    {line('Total days off', attendance.totalDaysOff)}
                                    {line('Late arrivals', attendance.lateArrivals)}
                                    {line('Early checkouts', attendance.earlyCheckouts)}
                                    {line('Actual working days', attendance.actualWorkingDays)}
                                    {line('Attendance adjustments', attendance.adjustments)}
                                    {line('Pending leave requests', (attendance.pendingLeaves || []).length)}
                                </Stack>
                            )}
                        </Box>
                        <Box>
                            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>Tenure notes</Typography>
                            <Typography variant="body2">Manager feedback: {review.performance?.managerFeedback || 'Evaluation not recorded'}</Typography>
                            {(review.performance?.extensionReasons || []).length === 0 && <Typography variant="body2">Previous extension reasons: Evaluation not recorded</Typography>}
                            {(review.performance?.extensionReasons || []).map((item, index) => (
                                <Typography key={index} variant="body2">{item.note}</Typography>
                            ))}
                        </Box>
                        <Box>
                            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>Decision</Typography>
                            <Stack spacing={1.25} sx={{ mt: 1 }}>
                                <TextField size="small" label="Remarks" required value={form.remarks} onChange={(event) => setForm({ ...form, remarks: event.target.value })} />
                                <TextField size="small" type="date" label="Effective date" InputLabelProps={{ shrink: true }} value={form.effectiveDate} onChange={(event) => setForm({ ...form, effectiveDate: event.target.value })} />
                                <TextField size="small" type="date" label="New completion date" InputLabelProps={{ shrink: true }} value={form.revisedEndDate} onChange={(event) => setForm({ ...form, revisedEndDate: event.target.value })} />
                                <TextField size="small" type="number" label="Or additional months" value={form.additionalMonths} onChange={(event) => setForm({ ...form, additionalMonths: event.target.value })} />
                                <TextField size="small" select label="Employee notification" SelectProps={{ native: true }} value={form.scheduleMode} onChange={(event) => setForm({ ...form, scheduleMode: event.target.value })}>
                                    <option value="now">Send immediately</option>
                                    <option value="later">Schedule</option>
                                </TextField>
                                {form.scheduleMode === 'later' && (
                                    <Stack direction="row" spacing={1}>
                                        <TextField size="small" type="date" label="Notification date" InputLabelProps={{ shrink: true }} value={form.scheduleDate} onChange={(event) => setForm({ ...form, scheduleDate: event.target.value })} />
                                        <TextField size="small" type="time" label="Time (Asia/Kolkata)" InputLabelProps={{ shrink: true }} value={form.scheduleTime} onChange={(event) => setForm({ ...form, scheduleTime: event.target.value })} />
                                    </Stack>
                                )}
                                <TextField size="small" multiline minRows={3} label="Custom message" placeholder="Leave blank to use the HR settings template" value={form.message} onChange={(event) => setForm({ ...form, message: event.target.value })} />
                                <Typography variant="caption" sx={{ color: '#4b5563' }}>Preview: {preview}</Typography>
                                <Stack direction="row" spacing={1} flexWrap="wrap">
                                    <Button variant="contained" sx={{ bgcolor: '#15803d' }} onClick={() => submit('approve')}>Approve completion</Button>
                                    <Button variant="outlined" onClick={() => submit('extend')}>Extend tenure</Button>
                                    <Button color="warning" onClick={() => submit('pending')}>Keep pending</Button>
                                </Stack>
                            </Stack>
                        </Box>
                        <Box>
                            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>Scheduled messages</Typography>
                            {(review.schedules || []).length === 0 && <Typography variant="body2">None scheduled.</Typography>}
                            {(review.schedules || []).map((item) => (
                                <Stack key={item.id} direction="row" spacing={1} alignItems="center" sx={{ mt: 1 }}>
                                    <Typography variant="body2" sx={{ flex: 1 }}>{item.noticeType} · {item.status} · {item.scheduledAt ? new Date(item.scheduledAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : ''}</Typography>
                                    {item.status === 'Scheduled' && <Button size="small" onClick={() => updateNotice(item.id, { cancel: true })}>Cancel</Button>}
                                </Stack>
                            ))}
                        </Box>
                    </Stack>
                )}
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>Close</Button>
            </DialogActions>
        </Dialog>
    );
};

export default TenureReviewDialog;
