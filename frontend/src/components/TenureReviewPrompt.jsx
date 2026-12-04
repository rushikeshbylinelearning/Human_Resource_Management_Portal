import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import useNewNotifications from '../hooks/useNewNotifications';
import { useAuth } from '../context/AuthContext';
import TenureReviewDialog from './TenureReviewDialog';

const TenureReviewPrompt = () => {
    const { user } = useAuth();
    const { notifications, markAsRead } = useNewNotifications();
    const navigate = useNavigate();
    const [dismissed, setDismissed] = useState('');
    const [reviewId, setReviewId] = useState('');
    const alert = (notifications || []).find((item) => item.type === 'tenure_review_due' && !item.read && item.id !== dismissed);
    if (!user) return null;
    const employeeId = alert?.metadata?.employeeId;
    return (
        <>
            <Dialog open={Boolean(alert)} onClose={() => alert && setDismissed(alert.id)} maxWidth="sm" fullWidth>
                <DialogTitle>HR action required</DialogTitle>
                <DialogContent>
                    <Typography sx={{ whiteSpace: 'pre-line' }}>{alert?.message}</Typography>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => { setDismissed(alert.id); markAsRead(alert.id); }}>Later</Button>
                    <Button
                        variant="contained"
                        onClick={() => {
                            markAsRead(alert.id);
                            setDismissed(alert.id);
                            if (user.role === 'Admin' || user.role === 'HR') {
                                const tab = alert.metadata?.lifecycle === 'internship' ? 'internship' : 'probation';
                                navigate(`/probation?tab=${tab}&review=${employeeId}&focus=${employeeId}`);
                                return;
                            }
                            setReviewId(employeeId);
                        }}
                    >
                        Open tenure review
                    </Button>
                </DialogActions>
            </Dialog>
            <TenureReviewDialog employeeId={reviewId} open={Boolean(reviewId)} onClose={() => setReviewId('')} />
        </>
    );
};

export default TenureReviewPrompt;
