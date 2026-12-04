// frontend/src/components/Sidebar.jsx

import React, { useState, useTransition } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';

import DashboardIcon from '@mui/icons-material/Dashboard';
import PeopleIcon from '@mui/icons-material/People';
import EventNoteIcon from '@mui/icons-material/EventNote';
import AdminPanelSettingsIcon from '@mui/icons-material/AdminPanelSettings';
import TimelapseIcon from '@mui/icons-material/Timelapse';
import AssessmentIcon from '@mui/icons-material/Assessment';
import NotificationsIcon from '@mui/icons-material/Notifications';
import Badge from '@mui/material/Badge';
import useNewNotifications from '../hooks/useNewNotifications';
import PolicyIcon from '@mui/icons-material/Policy';
import BarChartIcon from '@mui/icons-material/BarChart';
import GroupsIcon from '@mui/icons-material/Groups';
import Inventory2Icon from '@mui/icons-material/Inventory2';
import { useAuth } from '../context/AuthContext';
import { usePermissions } from '../hooks/usePermissions';
import { useAuthz } from '../hooks/useAuthz';
import { roleAllowedInList } from '../utils/roleUtils';
import './Sidebar.css';

const Logo = () => (
    <img src="/BL.svg" alt="Company Logo" style={{ height: '40px' }} width="40" height="40" />
);

const Sidebar = ({ onNotificationClick, isMobileOpen = false, onClose = () => {} }) => {
    const { user } = useAuth();
    const { unreadCount } = useNewNotifications();
    const { canAccess } = usePermissions();
    const { can, canAny, permissions: finePermissions } = useAuthz();
    const navigate = useNavigate();
    const [isPending, startTransition] = useTransition();
    const rbacSeeded = finePermissions.length > 0;
    const canOthersSummary = rbacSeeded
        ? can('attendance.summary.others.view')
        : ['Admin', 'HR'].includes(user?.role);

    const menuItems = [
        { text: 'Home', icon: <DashboardIcon />, path: '/dashboard', roles: ['Employee', 'Intern', 'HR', 'Admin', 'Operations'] },
        {
            text: 'Summary',
            icon: <AssessmentIcon />,
            path: canOthersSummary ? '/admin/attendance-summary' : '/attendance-summary',
            roles: ['Employee', 'Intern', 'HR', 'Admin', 'Operations'],
            tourId: 'sidebar-attendance',
        },
        {
            text: 'Employees',
            icon: <PeopleIcon />,
            path: '/employees',
            roles: ['HR', 'Admin'],
            permissionCheck: () => (rbacSeeded ? can('employee.view') : true),
        },
        {
            text: 'Scheduling',
            icon: <TimelapseIcon />,
            path: '/scheduling-management',
            roles: ['Admin'],
            permissionCheck: () => (rbacSeeded ? canAny(['shifts.view', 'locations.view', 'holidays.manage']) : true),
        },
        {
            text: 'Policies & CIF',
            icon: <PolicyIcon />,
            path: '/admin/policies',
            roles: ['Admin'],
            permissionCheck: () => (rbacSeeded ? canAny(['policies.view', 'cif.view']) : true),
        },
        {
            text: 'Manage Section',
            icon: <AdminPanelSettingsIcon />,
            path: '/manage-section',
            roles: ['Admin'],
            permissionCheck: () => (rbacSeeded ? canAny(['users.permissions.override', 'roles.permissions.manage', 'roles.view']) : true),
        },
        {
            text: 'Probation',
            icon: <AssessmentIcon />,
            path: '/probation',
            roles: ['Admin', 'HR'],
            permissionCheck: () => (rbacSeeded ? can('probation.view') : true),
        },
        {
            text: 'Leaves',
            icon: <EventNoteIcon />,
            path: (rbacSeeded ? can('leave.org.view') : ['Admin', 'HR'].includes(user?.role))
                ? '/admin/leaves'
                : '/leaves',
            roles: ['Employee', 'Intern', 'HR', 'Admin'],
            permissionCheck: () => canAccess.leaves(),
            tourId: 'sidebar-leaves',
        },
        {
            text: 'Requests',
            icon: <Inventory2Icon />,
            path: '/requests',
            roles: ['Employee', 'Intern', 'HR'],
        },
        {
            text: 'Reports',
            icon: <AdminPanelSettingsIcon />,
            path: '/reports',
            roles: ['Admin', 'HR'],
            permissionCheck: () => (rbacSeeded ? can('reports.view') : canAccess.viewReports()),
            tourId: 'sidebar-reports',
        },
        {
            text: 'Analytics',
            icon: <BarChartIcon />,
            path: '/analytics/attendance',
            roles: ['Admin', 'HR'],
            permissionCheck: () => (rbacSeeded ? can('analytics.view') : true),
        },
        {
            text: 'Operational Dashboard',
            icon: <AssessmentIcon />,
            path: '/operational-dashboard',
            roles: ['Employee', 'Intern', 'HR', 'Admin', 'Operations'],
            permissionCheck: () => canAccess.operationalDashboard(),
            tooltip: 'HR Queries, IT Tickets, Activity Logs',
        },
        {
            text: 'Live Board',
            tooltip: 'Live Attendance',
            icon: <GroupsIcon />,
            path: '/live-attendance',
            roles: ['Employee', 'Intern', 'HR', 'Admin'],
            permissionCheck: () => canAccess.viewLiveAttendance(),
        },
    ];

    const notificationItem = {
        text: 'Notifications',
        icon: <NotificationsIcon />,
        roles: ['Employee', 'Intern', 'HR', 'Admin', 'Operations']
    };

    if (!user) {
        return <aside className="sidebar"></aside>;
    }

    return (
        <aside className={`sidebar ${isMobileOpen ? 'mobile-open' : ''}`}>
            <div className="sidebar-header">
                <Logo />
            </div>

            <nav className="sidebar-nav">
                {menuItems.filter(item => {
                    if (!roleAllowedInList(item.roles, user.role)) return false;
                    if (item.permissionCheck && !item.permissionCheck()) return false;
                    return true;
                }).map((item) => (
                    <NavLink
                        key={item.text}
                        to={typeof item.path === 'function' ? item.path(user) : item.path}
                        className={({ isActive }) => `sidebar-link${isActive ? ' active' : ''}`}
                        data-tooltip={item.tooltip || item.text}
                        data-tour={item.tourId || undefined}
                        onClick={(e) => {
                            e.preventDefault();
                            const targetPath = typeof item.path === 'function' ? item.path(user) : item.path;
                            startTransition(() => {
                                navigate(targetPath);
                            });
                            onClose();
                        }}
                    >
                        <div className="icon-container">
                            {item.icon}
                        </div>
                        <span className="sidebar-label">{item.text}</span>
                    </NavLink>
                ))}
            </nav>

            {roleAllowedInList(notificationItem.roles, user.role) && (
                <div className="sidebar-footer">
                     <div
                        className="sidebar-link"
                        data-tooltip={notificationItem.text}
                        onClick={() => { onNotificationClick(); onClose(); }}
                        style={{ cursor: 'pointer' }}
                    >
                        <div className="icon-container">
                            <Badge badgeContent={unreadCount} color="error" max={99}>
                                {notificationItem.icon}
                            </Badge>
                        </div>
                        <span className="sidebar-label">{notificationItem.text}</span>
                    </div>
                </div>
            )}
        </aside>
    );
};

export default Sidebar;
