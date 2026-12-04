import { useEffect, useMemo, useRef, useState } from 'react';
import {
    Accordion, AccordionDetails, AccordionSummary, Alert, Autocomplete, Box, Button,
    CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Drawer,
    FormControlLabel, IconButton, Switch, TextField, Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import axios from '../api/axios';

const PRESET_REMINDERS = [30, 15, 7, 3];
const PRESET_REVIEW = [1, 2, 3];
const PLACEHOLDERS = [
    ['employee_name', 'Employee name'],
    ['employee_id', 'Employee ID'],
    ['department', 'Department'],
    ['designation', 'Designation'],
    ['end_date', 'End date'],
    ['completion_date', 'Completion date'],
    ['new_end_date', 'New completion date'],
    ['days_remaining', 'Days remaining'],
    ['hr_name', 'HR name'],
    ['lifecycle', 'Lifecycle type'],
];
const SAMPLE = {
    employee_name: 'Asha Rao',
    employee_id: 'EMP001',
    department: 'HR',
    designation: 'Executive',
    end_date: '30 June 2026',
    completion_date: '30 June 2026',
    new_end_date: '31 July 2026',
    days_remaining: '15',
    hr_name: 'HR',
    lifecycle: 'probation',
};
const REPEAT_LABELS = {
    once: 'once for each reminder point',
    daily: 'every day',
    every_2_days: 'every 2 days',
    every_3_days: 'every 3 days',
    weekly: 'every week',
    custom: 'on a custom interval',
};
const NOTICE_MESSAGES = [
    ['internshipCongrats', 'Internship completion', 'Sent to the intern after HR approves the internship.'],
    ['probationCongrats', 'Probation confirmation', 'Sent to the employee after HR confirms probation.'],
    ['extensionMessage', 'Extension', 'Sent when HR extends the internship or probation.'],
];
const TEMPLATE_MESSAGES = [
    ['confirmationWelcome', 'Welcome after confirmation', 'Used when a confirmation is recorded directly.'],
    ['internshipApproaching', 'Internship reminder', 'Sent before an internship ends.'],
    ['internshipDue', 'Internship, on the completion date', 'Sent on the internship completion date.'],
    ['internshipOverdue', 'Internship, after the date passes', 'Sent if the internship date has passed.'],
    ['probationApproaching', 'Probation reminder', 'Sent before probation ends.'],
    ['probationDue', 'Probation, on the completion date', 'Sent on the probation completion date.'],
    ['probationOverdue', 'Probation, after the date passes', 'Sent if the probation date has passed.'],
];

const clone = (value) => JSON.parse(JSON.stringify(value));
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const firstLine = (value) => String(value || '').replace(/\s+/g, ' ').trim();
const previewText = (value) => firstLine(value).replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_, key) => SAMPLE[key] || '');

const listDays = (days) => {
    const sorted = [...(days || [])].sort((left, right) => right - left);
    if (!sorted.length) return 'No days selected';
    if (sorted.length === 1) return `${sorted[0]} day before completion`;
    const last = sorted[sorted.length - 1];
    return `${sorted.slice(0, -1).join(', ')} and ${last} days before completion`;
};

const unknownPlaceholders = (value) => {
    const found = [];
    const pattern = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;
    let match = pattern.exec(String(value || ''));
    while (match) {
        if (!PLACEHOLDERS.some(([key]) => key === match[1])) found.push(match[1]);
        match = pattern.exec(String(value || ''));
    }
    return found;
};

const validateDraft = (draft) => {
    const errors = {};
    const checkDays = (days, key, label) => {
        if (!Array.isArray(days) || days.length > 12) {
            errors[key] = `${label} can include up to 12 days.`;
            return;
        }
        if (days.some((day) => !Number.isInteger(Number(day)) || Number(day) < 1 || Number(day) > 365)) {
            errors[key] = 'Use a whole number of days from 1 to 365.';
        }
    };
    checkDays(draft.internshipAlerts?.daysBefore, 'internshipDays', 'Internship reminders');
    checkDays(draft.probationAlerts?.daysBefore, 'probationDays', 'Probation reminders');
    checkDays(draft.reviewAlerts?.daysBefore, 'reviewDays', 'HR review');
    if (!/^\d{2}:\d{2}$/.test(String(draft.frequency?.deliveryTime || ''))) {
        errors.deliveryTime = 'Use a time such as 09:00.';
    }
    const maxCount = Number(draft.frequency?.maxCount);
    if (!Number.isInteger(maxCount) || maxCount < 1 || maxCount > 30) {
        errors.maxCount = 'Use a maximum from 1 to 30.';
    }
    Object.entries(draft.employeeNotices || {}).forEach(([key, value]) => {
        if (typeof value === 'string' && unknownPlaceholders(value).length) {
            errors[`notice:${key}`] = `Remove the unknown placeholder {{${unknownPlaceholders(value)[0]}}}.`;
        }
    });
    Object.entries(draft.templates || {}).forEach(([key, value]) => {
        if (unknownPlaceholders(value).length) {
            errors[`template:${key}`] = `Remove the unknown placeholder {{${unknownPlaceholders(value)[0]}}}.`;
        }
    });
    return errors;
};

const ReminderDays = ({ days, presets, onChange, error, customLabel }) => {
    const [entry, setEntry] = useState('');
    const [localError, setLocalError] = useState('');
    const selected = (days || []).map(Number);
    const toggle = (day) => {
        const next = selected.includes(day) ? selected.filter((item) => item !== day) : [...selected, day];
        onChange([...new Set(next)].sort((left, right) => right - left));
    };
    const addCustom = () => {
        const day = Number(entry);
        if (!Number.isInteger(day) || day < 1 || day > 365) {
            setLocalError('Enter a whole number from 1 to 365.');
            return;
        }
        if (selected.includes(day)) {
            setLocalError('That day is already selected.');
            return;
        }
        if (selected.length >= 12) {
            setLocalError('You can keep up to 12 reminder days.');
            return;
        }
        setLocalError('');
        setEntry('');
        onChange([...selected, day].sort((left, right) => right - left));
    };
    return (
        <Box>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                {presets.map((day) => {
                    const on = selected.includes(day);
                    return (
                        <Button
                            key={day}
                            type="button"
                            aria-pressed={on}
                            onClick={() => toggle(day)}
                            sx={{
                                minHeight: 32,
                                px: 1.5,
                                borderRadius: '999px',
                                textTransform: 'none',
                                fontWeight: 500,
                                border: '1px solid',
                                borderColor: on ? '#111827' : '#e5e7eb',
                                color: '#111827',
                                bgcolor: on ? '#f3f4f6' : '#fff',
                            }}
                        >
                            {day === 1 ? '1 day before' : `${day} days before`}
                        </Button>
                    );
                })}
            </Box>
            {selected.some((day) => !presets.includes(day)) && (
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1 }}>
                    {selected.filter((day) => !presets.includes(day)).map((day) => (
                        <Button
                            key={day}
                            type="button"
                            onClick={() => toggle(day)}
                            aria-label={`Remove ${day} days before`}
                            sx={{ minHeight: 32, px: 1.5, borderRadius: '999px', textTransform: 'none', border: '1px solid #e5e7eb', color: '#111827' }}
                        >
                            {day === 1 ? '1 day before' : `${day} days before`} ×
                        </Button>
                    ))}
                </Box>
            )}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 1.5, flexWrap: 'wrap' }}>
                <Typography sx={{ color: '#4b5563' }}>{customLabel}</Typography>
                <TextField
                    size="small"
                    type="number"
                    value={entry}
                    onChange={(event) => { setEntry(event.target.value); setLocalError(''); }}
                    onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addCustom(); } }}
                    inputProps={{ min: 1, max: 365, 'aria-label': 'Custom number of days' }}
                    sx={{ width: 88 }}
                />
                <Typography sx={{ color: '#4b5563' }}>days before completion.</Typography>
                <Button type="button" onClick={addCustom} sx={{ textTransform: 'none', color: '#111827' }}>Add</Button>
            </Box>
            {(localError || error) && <Typography sx={{ color: '#b91c1c', mt: 0.5 }}>{localError || error}</Typography>}
        </Box>
    );
};

const LifecycleSettingsDrawer = ({ open, settings, assignees, onClose, onSaved, onError }) => {
    const [draft, setDraft] = useState(null);
    const [baseline, setBaseline] = useState(null);
    const [sections, setSections] = useState({ reminders: true });
    const [editing, setEditing] = useState(null);
    const [saving, setSaving] = useState(false);
    const [fieldErrors, setFieldErrors] = useState({});
    const [formError, setFormError] = useState('');
    const [confirmClose, setConfirmClose] = useState(false);
    const editorRef = useRef(null);
    const loadedForOpen = useRef(false);

    useEffect(() => {
        if (!open) {
            loadedForOpen.current = false;
            setDraft(null);
            setBaseline(null);
            setEditing(null);
            setFieldErrors({});
            setFormError('');
            setConfirmClose(false);
            return;
        }
        if (settings && !loadedForOpen.current) {
            loadedForOpen.current = true;
            setDraft(clone(settings));
            setBaseline(clone(settings));
        }
    }, [open, settings]);

    const dirty = useMemo(() => draft && baseline && !same(draft, baseline), [draft, baseline]);
    const authorized = useMemo(
        () => (assignees || []).filter((person) => person.role === 'Admin' || person.role === 'HR'),
        [assignees]
    );

    const patch = (section, values) => {
        setDraft((current) => ({ ...current, [section]: { ...current[section], ...values } }));
    };

    const requestClose = () => {
        if (dirty) setConfirmClose(true);
        else onClose();
    };

    const save = async () => {
        const errors = validateDraft(draft);
        setFieldErrors(errors);
        if (Object.keys(errors).length) {
            const messageKey = Object.keys(errors).find((key) => key.startsWith('notice:') || key.startsWith('template:'));
            setSections((current) => ({
                ...current,
                reminders: Boolean(errors.internshipDays || errors.probationDays) || current.reminders,
                review: Boolean(errors.reviewDays) || current.review,
                messages: Boolean(messageKey) || current.messages,
                advanced: Boolean(errors.deliveryTime || errors.maxCount) || current.advanced,
            }));
            if (messageKey) {
                const [group, id] = messageKey.split(':');
                const source = group === 'notice' ? NOTICE_MESSAGES : TEMPLATE_MESSAGES;
                const match = source.find(([messageId]) => messageId === id);
                if (match) setEditing({ id, title: match[1], hint: match[2], group });
            }
            setFormError('Check the highlighted settings before saving.');
            return;
        }
        setSaving(true);
        setFormError('');
        try {
            const response = await axios.put('/probation/settings', draft);
            const next = clone(response.data || draft);
            setDraft(next);
            setBaseline(next);
            onSaved('Lifecycle settings saved.');
        } catch (err) {
            const message = err.response?.data?.error || 'Settings could not be saved.';
            setFormError(message);
            onError(message);
        } finally {
            setSaving(false);
        }
    };

    const insertPlaceholder = (key) => {
        const node = editorRef.current;
        const token = `{{${key}}}`;
        const current = editing?.group === 'notice'
            ? draft.employeeNotices?.[editing.id] || ''
            : draft.templates?.[editing.id] || '';
        const start = node?.selectionStart ?? current.length;
        const end = node?.selectionEnd ?? current.length;
        const next = `${current.slice(0, start)}${token}${current.slice(end)}`;
        if (editing?.group === 'notice') patch('employeeNotices', { [editing.id]: next });
        else patch('templates', { [editing.id]: next });
    };

    const summaryRecipients = () => {
        const names = [];
        if (draft?.recipients?.notifyResponsibleHr !== false) names.push('Assigned HR');
        if (draft?.recipients?.includeAssignedHrIntern !== false) names.push('HR intern');
        if (draft?.recipients?.notifyReportingManager) names.push('reporting manager');
        if (draft?.recipients?.notifyHr) names.push('all HR users');
        if (draft?.recipients?.selectedHrUserId) names.push('one additional person');
        if (draft?.recipients?.selectedHrInternUserId) names.push('one extra HR intern');
        return names.length ? names.join(', ') : 'Admins only';
    };

    const personOptions = (selectedId) => {
        const selected = (assignees || []).find((person) => person._id === selectedId);
        if (selected && !authorized.some((person) => person._id === selected._id)) return [selected, ...authorized];
        return authorized;
    };

    const messageValue = editing?.group === 'notice'
        ? draft?.employeeNotices?.[editing.id] || ''
        : draft?.templates?.[editing?.id] || '';

    return (
        <>
            <Drawer anchor="right" open={open} onClose={requestClose}>
                <Box sx={{ width: { xs: '100vw', sm: 560 }, height: '100%', display: 'flex', flexDirection: 'column', bgcolor: '#fff', color: '#111827' }}>
                    <Box sx={{ px: 3, pt: 2.5, pb: 2, display: 'flex', alignItems: 'flex-start', gap: 2 }}>
                        <Box sx={{ flex: 1 }}>
                            <Typography variant="h6" sx={{ fontWeight: 700 }}>Lifecycle Settings</Typography>
                            <Typography sx={{ color: '#6b7280', mt: 0.5 }}>Manage reminders, HR approvals and employee messages.</Typography>
                        </Box>
                        <IconButton aria-label="Close settings" onClick={requestClose}><CloseIcon /></IconButton>
                    </Box>
                    <Box sx={{ flex: 1, overflowY: 'auto', px: 3, pb: 3 }}>
                        {!draft && <Typography sx={{ color: '#6b7280' }}>Loading settings…</Typography>}
                        {draft && (
                            <>
                                {formError && <Alert severity="error" sx={{ mb: 2 }}>{formError}</Alert>}
                                <Box sx={{ pb: 2, mb: 1, borderBottom: '1px solid #e5e7eb' }}>
                                    <Typography sx={{ fontWeight: 600, mb: 0.5 }}>Reminders</Typography>
                                    <Typography sx={{ color: '#4b5563' }}>Internship: {listDays(draft.internshipAlerts?.daysBefore)}.</Typography>
                                    <Typography sx={{ color: '#4b5563' }}>Probation: {listDays(draft.probationAlerts?.daysBefore)}.</Typography>
                                    <Typography sx={{ color: '#4b5563', mt: 1 }}>HR review: {draft.reviewAlerts?.enabled === false ? 'off' : listDays(draft.reviewAlerts?.daysBefore)}.</Typography>
                                    <Typography sx={{ color: '#4b5563', mt: 1 }}>Recipients: {summaryRecipients()}.</Typography>
                                    <Typography sx={{ color: '#4b5563', mt: 1 }}>Employee messages: {draft.recipients?.notifyEmployeeOnConfirmation === false ? 'welcome message off' : 'enabled'}.</Typography>
                                </Box>

                                <Accordion expanded={Boolean(sections.reminders)} onChange={() => setSections((current) => ({ ...current, reminders: !current.reminders }))} disableGutters elevation={0} sx={{ '&:before': { display: 'none' }, borderBottom: '1px solid #e5e7eb' }}>
                                    <AccordionSummary expandIcon={<ExpandMoreIcon />}>When should we send reminders?</AccordionSummary>
                                    <AccordionDetails>
                                        <Typography sx={{ color: '#6b7280', mb: 2 }}>Choose when HR should be notified before an internship or probation period ends.</Typography>
                                        <Typography sx={{ fontWeight: 600, mb: 1 }}>Internship reminders</Typography>
                                        <ReminderDays
                                            days={draft.internshipAlerts?.daysBefore}
                                            presets={PRESET_REMINDERS}
                                            error={fieldErrors.internshipDays}
                                            customLabel="Remind HR"
                                            onChange={(daysBefore) => patch('internshipAlerts', { daysBefore })}
                                        />
                                        <Typography sx={{ fontWeight: 600, mb: 1, mt: 2 }}>Probation reminders</Typography>
                                        <ReminderDays
                                            days={draft.probationAlerts?.daysBefore}
                                            presets={PRESET_REMINDERS}
                                            error={fieldErrors.probationDays}
                                            customLabel="Remind HR"
                                            onChange={(daysBefore) => patch('probationAlerts', { daysBefore })}
                                        />
                                        <FormControlLabel
                                            control={<Switch checked={draft.internshipAlerts?.onCompletion !== false && draft.probationAlerts?.onCompletion !== false} onChange={(event) => {
                                                const onCompletion = event.target.checked;
                                                setDraft((current) => ({
                                                    ...current,
                                                    internshipAlerts: { ...current.internshipAlerts, onCompletion },
                                                    probationAlerts: { ...current.probationAlerts, onCompletion },
                                                }));
                                            }} />}
                                            label="Remind HR on the completion date"
                                        />
                                        <FormControlLabel
                                            control={<Switch checked={draft.frequency?.overdueEnabled !== false} onChange={(event) => {
                                                const overdue = event.target.checked;
                                                setDraft((current) => ({
                                                    ...current,
                                                    frequency: { ...current.frequency, overdueEnabled: overdue },
                                                    internshipAlerts: { ...current.internshipAlerts, overdue },
                                                    probationAlerts: { ...current.probationAlerts, overdue },
                                                }));
                                            }} />}
                                            label="Continue reminders if the completion date passes"
                                        />
                                        {draft.frequency?.overdueEnabled !== false && (
                                            <Typography sx={{ color: '#6b7280', pl: 1 }}>
                                                After the date passes, HR is reminded {REPEAT_LABELS[draft.frequency?.mode] || 'once for each reminder point'}, until the record is closed.
                                            </Typography>
                                        )}
                                    </AccordionDetails>
                                </Accordion>

                                <Accordion expanded={Boolean(sections.review)} onChange={() => setSections((current) => ({ ...current, review: !current.review }))} disableGutters elevation={0} sx={{ '&:before': { display: 'none' }, borderBottom: '1px solid #e5e7eb' }}>
                                    <AccordionSummary expandIcon={<ExpandMoreIcon />}>When should HR review an employee?</AccordionSummary>
                                    <AccordionDetails>
                                        <Typography sx={{ color: '#6b7280', mb: 2 }}>Notify HR before an internship or probation period reaches its completion date so they can review the employee. This opens the lifecycle review. It is not the employee congratulations message.</Typography>
                                        <FormControlLabel
                                            control={<Switch checked={draft.reviewAlerts?.enabled !== false} onChange={(event) => patch('reviewAlerts', { enabled: event.target.checked })} />}
                                            label="Send the HR review reminder"
                                        />
                                        <ReminderDays
                                            days={draft.reviewAlerts?.daysBefore}
                                            presets={PRESET_REVIEW}
                                            error={fieldErrors.reviewDays}
                                            customLabel="Notify HR"
                                            onChange={(daysBefore) => patch('reviewAlerts', { daysBefore })}
                                        />
                                        <FormControlLabel
                                            control={<Switch checked={draft.frequency?.stopAfterCompletion !== false} onChange={(event) => patch('frequency', { stopAfterCompletion: event.target.checked, stopAfterConversion: event.target.checked })} />}
                                            label="Stop reminders after HR completes the review"
                                        />
                                    </AccordionDetails>
                                </Accordion>

                                <Accordion expanded={Boolean(sections.people)} onChange={() => setSections((current) => ({ ...current, people: !current.people }))} disableGutters elevation={0} sx={{ '&:before': { display: 'none' }, borderBottom: '1px solid #e5e7eb' }}>
                                    <AccordionSummary expandIcon={<ExpandMoreIcon />}>Who should receive these reminders?</AccordionSummary>
                                    <AccordionDetails>
                                        <Typography sx={{ color: '#6b7280', mb: 1 }}>Choose which people in your organization should be informed. Admins are included.</Typography>
                                        <FormControlLabel control={<Switch checked={draft.recipients?.notifyResponsibleHr !== false} onChange={(event) => patch('recipients', { notifyResponsibleHr: event.target.checked })} />} label="Assigned HR person" />
                                        <Typography sx={{ color: '#6b7280', pl: 7, mb: 1 }}>The HR person on the employee record, when one is assigned.</Typography>
                                        <FormControlLabel control={<Switch checked={draft.recipients?.includeAssignedHrIntern !== false} onChange={(event) => patch('recipients', { includeAssignedHrIntern: event.target.checked })} />} label="Assigned HR intern" />
                                        <Typography sx={{ color: '#6b7280', pl: 7, mb: 1 }}>The HR intern responsible for that record.</Typography>
                                        <FormControlLabel control={<Switch checked={Boolean(draft.recipients?.notifyReportingManager)} onChange={(event) => patch('recipients', { notifyReportingManager: event.target.checked })} />} label="Reporting manager" />
                                        <Typography sx={{ color: '#6b7280', pl: 7, mb: 1 }}>The employee’s reporting manager.</Typography>
                                        <FormControlLabel control={<Switch checked={Boolean(draft.recipients?.notifyHr)} onChange={(event) => patch('recipients', { notifyHr: event.target.checked })} />} label="All HR users" />
                                        <Typography sx={{ color: '#6b7280', pl: 7, mb: 2 }}>Notify every authorized HR user.</Typography>
                                        <Typography sx={{ fontWeight: 600, mb: 1 }}>Additional people</Typography>
                                        <Autocomplete
                                            options={personOptions(draft.recipients?.selectedHrUserId)}
                                            value={personOptions(draft.recipients?.selectedHrUserId).find((person) => person._id === draft.recipients?.selectedHrUserId) || null}
                                            onChange={(_, person) => patch('recipients', { selectedHrUserId: person?._id || null, notifySelectedHrUser: Boolean(person) })}
                                            getOptionLabel={(person) => `${person.fullName} · ${person.role}`}
                                            renderInput={(params) => <TextField {...params} label="Also notify this person" size="small" />}
                                            sx={{ mb: 1.5 }}
                                        />
                                        <Autocomplete
                                            options={personOptions(draft.recipients?.selectedHrInternUserId)}
                                            value={personOptions(draft.recipients?.selectedHrInternUserId).find((person) => person._id === draft.recipients?.selectedHrInternUserId) || null}
                                            onChange={(_, person) => patch('recipients', { selectedHrInternUserId: person?._id || null })}
                                            getOptionLabel={(person) => `${person.fullName} · ${person.role}`}
                                            renderInput={(params) => <TextField {...params} label="HR intern for every review" size="small" />}
                                        />
                                    </AccordionDetails>
                                </Accordion>

                                <Accordion expanded={Boolean(sections.messages)} onChange={() => setSections((current) => ({ ...current, messages: !current.messages }))} disableGutters elevation={0} sx={{ '&:before': { display: 'none' }, borderBottom: '1px solid #e5e7eb' }}>
                                    <AccordionSummary expandIcon={<ExpandMoreIcon />}>What messages should employees receive?</AccordionSummary>
                                    <AccordionDetails>
                                        <Typography sx={{ color: '#6b7280', mb: 1.5 }}>Manage the messages employees see when their internship or probation status changes.</Typography>
                                        <FormControlLabel
                                            control={<Switch checked={draft.employeeNotices?.allowScheduling !== false} onChange={(event) => patch('employeeNotices', { allowScheduling: event.target.checked })} />}
                                            label="Let HR choose when the employee receives the message"
                                        />
                                        <FormControlLabel
                                            control={<Switch checked={draft.recipients?.notifyEmployeeOnConfirmation !== false} onChange={(event) => patch('recipients', { notifyEmployeeOnConfirmation: event.target.checked })} />}
                                            label="Send the welcome message when probation is confirmed"
                                        />
                                        {[...NOTICE_MESSAGES.map(([id, title, hint]) => ({ id, title, hint, group: 'notice' })), ...TEMPLATE_MESSAGES.map(([id, title, hint]) => ({ id, title, hint, group: 'template' }))].map((item) => {
                                            const value = item.group === 'notice' ? draft.employeeNotices?.[item.id] : draft.templates?.[item.id];
                                            const active = editing?.id === item.id && editing?.group === item.group;
                                            return (
                                                <Box key={`${item.group}-${item.id}`} sx={{ py: 1.5, borderTop: '1px solid #f3f4f6' }}>
                                                    <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, alignItems: 'flex-start' }}>
                                                        <Box>
                                                            <Typography sx={{ fontWeight: 600 }}>{item.title}</Typography>
                                                            <Typography sx={{ color: '#6b7280' }}>{firstLine(value).slice(0, 110) || 'No message yet.'}</Typography>
                                                        </Box>
                                                        <Button type="button" onClick={() => setEditing(active ? null : item)} sx={{ textTransform: 'none', color: '#111827', flexShrink: 0 }}>
                                                            {active ? 'Close' : 'Edit message'}
                                                        </Button>
                                                    </Box>
                                                    {active && (
                                                        <Box sx={{ mt: 1.5 }}>
                                                            <Typography sx={{ color: '#6b7280', mb: 1 }}>{item.hint}</Typography>
                                                            <TextField
                                                                fullWidth
                                                                multiline
                                                                minRows={5}
                                                                inputRef={editorRef}
                                                                value={messageValue}
                                                                onChange={(event) => (item.group === 'notice'
                                                                    ? patch('employeeNotices', { [item.id]: event.target.value })
                                                                    : patch('templates', { [item.id]: event.target.value }))}
                                                                error={Boolean(fieldErrors[`${item.group}:${item.id}`])}
                                                                helperText={fieldErrors[`${item.group}:${item.id}`] || ' '}
                                                            />
                                                            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mb: 1 }}>
                                                                {PLACEHOLDERS.map(([key, label]) => (
                                                                    <Button key={key} type="button" onClick={() => insertPlaceholder(key)} sx={{ textTransform: 'none', minHeight: 32, border: '1px solid #e5e7eb', borderRadius: '999px', color: '#111827', px: 1.25 }}>
                                                                        {label}
                                                                    </Button>
                                                                ))}
                                                            </Box>
                                                            <Typography sx={{ fontWeight: 600 }}>Preview</Typography>
                                                            <Typography sx={{ color: '#374151', whiteSpace: 'pre-line' }}>{previewText(messageValue) || 'The preview will appear here.'}</Typography>
                                                        </Box>
                                                    )}
                                                </Box>
                                            );
                                        })}
                                    </AccordionDetails>
                                </Accordion>

                                <Accordion expanded={Boolean(sections.advanced)} onChange={() => setSections((current) => ({ ...current, advanced: !current.advanced }))} disableGutters elevation={0} sx={{ '&:before': { display: 'none' } }}>
                                    <AccordionSummary expandIcon={<ExpandMoreIcon />}>Advanced settings</AccordionSummary>
                                    <AccordionDetails>
                                        <Typography sx={{ color: '#6b7280', mb: 1.5 }}>These control how often reminders repeat and which days are counted. The usual choices above are enough for most teams.</Typography>
                                        <TextField
                                            select
                                            fullWidth
                                            size="small"
                                            label="Repeat overdue reminders"
                                            value={draft.frequency?.mode || 'once'}
                                            onChange={(event) => patch('frequency', { mode: event.target.value })}
                                            SelectProps={{ native: true }}
                                            sx={{ mb: 1.5 }}
                                        >
                                            {Object.entries(REPEAT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                                        </TextField>
                                        {draft.frequency?.mode === 'custom' && (
                                            <TextField size="small" type="number" fullWidth label="Repeat every number of days" value={draft.frequency?.customIntervalDays || 1} onChange={(event) => patch('frequency', { customIntervalDays: Number(event.target.value) })} sx={{ mb: 1.5 }} />
                                        )}
                                        <TextField size="small" type="time" fullWidth label="Send reminders at" InputLabelProps={{ shrink: true }} value={draft.frequency?.deliveryTime || '09:00'} onChange={(event) => patch('frequency', { deliveryTime: String(event.target.value || '').slice(0, 5) })} error={Boolean(fieldErrors.deliveryTime)} helperText={fieldErrors.deliveryTime || ' '} sx={{ mb: 1 }} />
                                        <TextField size="small" type="number" fullWidth label="Maximum reminders for one milestone" value={draft.frequency?.maxCount ?? 3} onChange={(event) => patch('frequency', { maxCount: Number(event.target.value) })} error={Boolean(fieldErrors.maxCount)} helperText={fieldErrors.maxCount || ' '} sx={{ mb: 1 }} />
                                        <TextField select fullWidth size="small" label="Count reminder days as" value={draft.frequency?.dayBasis || 'calendar'} onChange={(event) => patch('frequency', { dayBasis: event.target.value })} SelectProps={{ native: true }}>
                                            <option value="calendar">Calendar days</option>
                                            <option value="working">Working days</option>
                                        </TextField>
                                    </AccordionDetails>
                                </Accordion>
                            </>
                        )}
                    </Box>
                    <Box sx={{ px: 3, py: 2, borderTop: '1px solid #e5e7eb', display: 'flex', justifyContent: 'flex-end', gap: 1 }}>
                        <Button onClick={requestClose} disabled={saving} sx={{ textTransform: 'none', color: '#111827' }}>Cancel</Button>
                        <Button variant="contained" onClick={save} disabled={!draft || saving} sx={{ textTransform: 'none', bgcolor: '#D32F2F', boxShadow: 'none', '&:hover': { bgcolor: '#B71C1C', boxShadow: 'none' } }}>
                            {saving ? <CircularProgress size={18} sx={{ color: '#fff' }} /> : 'Save changes'}
                        </Button>
                    </Box>
                </Box>
            </Drawer>
            <Dialog open={confirmClose} onClose={() => setConfirmClose(false)}>
                <DialogTitle>Discard unsaved changes?</DialogTitle>
                <DialogContent>Your changes to lifecycle settings have not been saved.</DialogContent>
                <DialogActions>
                    <Button onClick={() => setConfirmClose(false)} sx={{ textTransform: 'none' }}>Keep editing</Button>
                    <Button onClick={() => { setConfirmClose(false); onClose(); }} sx={{ textTransform: 'none', color: '#b91c1c' }}>Discard</Button>
                </DialogActions>
            </Dialog>
        </>
    );
};

export default LifecycleSettingsDrawer;
