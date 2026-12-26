import React from 'react';

interface IconProps {
  size?: number;
  className?: string;
}

export const Crown3DIcon: React.FC<IconProps> = ({ size = 28, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="beCrownGold" x1="8" y1="10" x2="40" y2="38" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FFF0A8" />
        <stop offset="48%" stopColor="#F5BD38" />
        <stop offset="100%" stopColor="#B8760A" />
      </linearGradient>
    </defs>
    <path
      d="M7 33L4.5 14.5L15 22L24 9L33 22L43.5 14.5L41 33H7Z"
      fill="url(#beCrownGold)"
      stroke="#FFE694"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
    <rect x="8" y="34" width="32" height="5.5" rx="2.5" fill="#D89212" stroke="#FFE694" strokeWidth="1.2" />
    <circle cx="24" cy="9" r="2.6" fill="#FFF7C8" />
    <circle cx="4.8" cy="14" r="2.2" fill="#FFE694" />
    <circle cx="43.2" cy="14" r="2.2" fill="#FFE694" />
    <circle cx="24" cy="26" r="2.4" fill="#3B82F6" stroke="#BFDBFE" strokeWidth="1" />
  </svg>
);

export const CashStack3DIcon: React.FC<IconProps> = ({ size = 36, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
    <rect x="6" y="25" width="34" height="15" rx="3" fill="#15803D" stroke="#86EFAC" strokeWidth="1.2" />
    <rect x="8" y="18" width="34" height="15" rx="3" fill="#22C55E" stroke="#BBF7D0" strokeWidth="1.2" />
    <rect x="10" y="11" width="34" height="15" rx="3" fill="#4ADE80" stroke="#DCFCE7" strokeWidth="1.4" />
    <rect x="22" y="11" width="10" height="29" rx="1.5" fill="#FACC15" fillOpacity="0.9" />
    <circle cx="27" cy="18.5" r="3.2" fill="#14532D" />
    <text x="27" y="20.4" textAnchor="middle" fill="#FDE047" fontSize="5.5" fontWeight="800">$</text>
  </svg>
);

export const Storefront3DIcon: React.FC<IconProps> = ({ size = 34, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
    <rect x="8" y="20" width="32" height="21" rx="3" fill="#1E3A8A" stroke="#93C5FD" strokeWidth="1.3" />
    <path d="M5 19L9 10H39L43 19H5Z" fill="#EF4444" stroke="#FCA5A5" strokeWidth="1.3" strokeLinejoin="round" />
    <path d="M14 10L12.5 19M24 10V19M34 10L35.5 19" stroke="#FEE2E2" strokeWidth="2.2" />
    <rect x="13" y="25" width="11" height="10" rx="1.5" fill="#60A5FA" fillOpacity="0.7" stroke="#DBEAFE" strokeWidth="1.1" />
    <rect x="28" y="25" width="8" height="16" rx="1.5" fill="#F59E0B" stroke="#FDE68A" strokeWidth="1.1" />
  </svg>
);

export const Villa3DIcon: React.FC<IconProps> = ({ size = 34, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
    <path d="M6 23L24 9L42 23H6Z" fill="#EA580C" stroke="#FED7AA" strokeWidth="1.4" strokeLinejoin="round" />
    <rect x="10" y="23" width="28" height="17" rx="2.5" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="1.2" />
    <rect x="14" y="27" width="7" height="7" rx="1.2" fill="#38BDF8" stroke="#0284C7" strokeWidth="1" />
    <rect x="26" y="27" width="7" height="13" rx="1.2" fill="#D97706" stroke="#FEF3C7" strokeWidth="1" />
    <rect x="6" y="39" width="36" height="3" rx="1.5" fill="#16A34A" />
  </svg>
);

export const Car3DIcon: React.FC<IconProps> = ({ size = 34, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
    <path
      d="M7 29L10.5 19.5C11.6 16.7 14.3 15 17.3 15H30.7C33.7 15 36.4 16.7 37.5 19.5L41 29V35.5C41 36.6 40.1 37.5 39 37.5H36C34.9 37.5 34 36.6 34 35.5V34H14V35.5C14 36.6 13.1 37.5 12 37.5H9C7.9 37.5 7 36.6 7 35.5V29Z"
      fill="#2563EB"
      stroke="#93C5FD"
      strokeWidth="1.4"
    />
    <path d="M13.5 22L15.8 17.2H32.2L34.5 22H13.5Z" fill="#BAE6FD" />
    <rect x="10" y="26" width="6" height="3" rx="1.2" fill="#FDE047" />
    <rect x="32" y="26" width="6" height="3" rx="1.2" fill="#FDE047" />
    <rect x="18" y="27.5" width="12" height="2.5" rx="1" fill="#0F172A" />
  </svg>
);

export const InvestBag3DIcon: React.FC<IconProps> = ({ size = 34, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
    <path d="M18 10H30L27.5 16H20.5L18 10Z" fill="#FBBF24" stroke="#FEF08A" strokeWidth="1.2" />
    <path
      d="M12 31C12 22.5 17.5 16 24 16C30.5 16 36 22.5 36 31C36 37 31 41 24 41C17 41 12 37 12 31Z"
      fill="#D97706"
      stroke="#FDE68A"
      strokeWidth="1.4"
    />
    <rect x="19" y="15" width="10" height="3" rx="1.5" fill="#B45309" />
    <text x="24" y="33" textAnchor="middle" fill="#FFFBEB" fontSize="14" fontWeight="800">$</text>
  </svg>
);
