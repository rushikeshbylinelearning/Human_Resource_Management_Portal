import { Alert, Box, Typography } from '@mui/material';
import useNewNotifications from '../hooks/useNewNotifications';

const TITLES = {
    internship_completed_congrats: 'Internship completed',
    probation_confirmation_welcome: 'Probation completed',
    tenure_extended: 'Tenure extended',
    tenure_pending_employee: 'Completion update',
};

const LifecycleNoticeBanner = () => {
    const { notifications, markAsRead } = useNewNotifications();
    const items = (notifications || []).filter((item) => TITLES[item.type] && !item.read);
    if (!items.length) return null;
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, mb: 2 }}>
            {items.map((item) => (
                <Alert
                    key={item.id}
                    severity={item.type === 'tenure_extended' ? 'info' : 'success'}
                    onClose={() => markAsRead(item.id)}
                    sx={{
                        borderRadius: '12px',
                        alignItems: 'flex-start',
                        bgcolor: item.type === 'tenure_extended' ? '#eff6ff' : '#f0fdf4',
                    }}
                >
                    <Typography sx={{ fontWeight: 700, mb: 0.5 }}>{TITLES[item.type]}</Typography>
                    <Typography sx={{ whiteSpace: 'pre-line' }}>{item.message}</Typography>
                    {item.metadata?.endDate && (
                        <Typography variant="caption" sx={{ display: 'block', mt: 0.75 }}>
                            Effective date {item.metadata.endDate}
                        </Typography>
                    )}
                </Alert>
            ))}
        </Box>
    );
};

export default LifecycleNoticeBanner;
