import React, { useState } from 'react';

interface UserAvatarProps {
  src?: string | null;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  online?: boolean;
  ring?: boolean;
  className?: string;
}

const SIZE_MAP = {
  xs: 'w-7 h-7 text-xs',
  sm: 'w-9 h-9 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-14 h-14 text-base',
  xl: 'w-24 h-24 text-2xl',
};

export const UserAvatar: React.FC<UserAvatarProps> = ({
  src,
  name,
  size = 'md',
  online,
  ring = false,
  className = '',
}) => {
  const [failed, setFailed] = useState(false);
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'C';

  const showImg = Boolean(src && !failed);

  return (
    <span className={`relative inline-flex shrink-0 ${className}`}>
      <span
        className={`cm-on-dark ${SIZE_MAP[size]} rounded-full overflow-hidden flex items-center justify-center font-display font-semibold text-white bg-gradient-to-br from-[#2B1F4E] via-[#1C1633] to-[#110F1A] ${
          ring ? 'ring-2 ring-[#8B5CF6] ring-offset-2 ring-offset-[#08070D]' : 'border border-white/10'
        }`}
      >
        {showImg ? (
          <img
            src={src!}
            alt={`${name} avatar`}
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <span>{initials}</span>
        )}
      </span>
      {typeof online === 'boolean' && (
        <span
          aria-label={online ? 'Online' : 'Offline'}
          className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-[#08070D] ${
            online ? 'bg-emerald-400' : 'bg-zinc-600'
          }`}
        />
      )}
    </span>
  );
};
