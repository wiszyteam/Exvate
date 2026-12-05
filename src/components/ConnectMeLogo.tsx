import React from 'react';

interface ConnectMeLogoProps {
  size?: number;
  showWordmark?: boolean;
}

export const ConnectMeLogo: React.FC<ConnectMeLogoProps> = ({ size = 34, showWordmark = true }) => {
  return (
    <span className="inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0">
      <svg
        width={size}
        height={size}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <defs>
          <linearGradient id="cmLogoGrad" x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#A78BFA" />
            <stop offset="55%" stopColor="#8B5CF6" />
            <stop offset="100%" stopColor="#5B21B6" />
          </linearGradient>
        </defs>
        <rect x="2" y="2" width="36" height="36" rx="11" fill="#131021" stroke="url(#cmLogoGrad)" strokeWidth="2" />
        <path
          d="M25.5 14.2C23.9 12.6 21.7 11.7 19.3 11.7C14.5 11.7 10.7 15.4 10.7 20C10.7 24.6 14.5 28.3 19.3 28.3C21.7 28.3 23.9 27.4 25.5 25.8"
          stroke="#F4F3F8"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        <path
          d="M21 23.5V16.2L25 20.8L29 16.2V23.5"
          stroke="#A78BFA"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="29" cy="12" r="2.2" fill="#8B5CF6" />
      </svg>
      {showWordmark && (
        <span className="font-display text-lg font-bold tracking-tight text-white">
          Connect<span className="cm-accent-text">Me</span>
        </span>
      )}
    </span>
  );
};
