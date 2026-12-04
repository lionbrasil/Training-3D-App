import React from 'react';

interface LionLogoProps {
  compact?: boolean;
  lightText?: boolean;
  appName?: string;
  customLogoUrl?: string;
  accentColor?: string;
}

export const LionLogo: React.FC<LionLogoProps> = ({
  compact = false,
  lightText = true,
  appName = 'LION MINING TRAINING',
  customLogoUrl = '',
  accentColor = '#F28C28',
}) => {
  const words = appName.trim().split(/\s+/);
  const lastWord = words.length > 1 ? words[words.length - 1] : '';
  const leadingWords = words.length > 1 ? words.slice(0, -1).join(' ') : appName;

  return (
    <div className="flex items-center gap-2 sm:gap-2.5 shrink-0 select-none min-w-0">
      {customLogoUrl ? (
        <img
          src={customLogoUrl}
          alt={appName}
          className={`${compact ? 'w-8 h-8' : 'w-9 h-9'} rounded-lg object-cover border border-white/15 shrink-0 bg-[#202A36]`}
        />
      ) : (
        <svg
          width={compact ? 30 : 36}
          height={compact ? 30 : 36}
          viewBox="0 0 64 64"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
          className="shrink-0"
        >
          <path
            d="M32 4L56 15V34C56 46.5 45.8 55.8 32 60C18.2 55.8 8 46.5 8 34V15L32 4Z"
            fill="#202A36"
            stroke={accentColor}
            strokeWidth="3"
          />
          <path d="M32 14L44 23L40 39L32 47L24 39L20 23L32 14Z" fill={accentColor} />
          <path d="M32 20L38.5 25.5L36 36L32 40L28 36L25.5 25.5L32 20Z" fill="#101B2D" />
          <path d="M27.5 29L32 26.5L36.5 29L35 33.5H29L27.5 29Z" fill="#FFFFFF" />
        </svg>
      )}
      <span
        className={`font-display font-bold tracking-tight whitespace-nowrap truncate max-w-[165px] sm:max-w-none ${
          compact ? 'text-sm sm:text-base' : 'text-lg'
        } ${lightText ? 'text-white' : 'text-[#101B2D] dark:text-[#E9EDF2]'}`}
      >
        {leadingWords}{' '}
        {lastWord && <span style={{ color: accentColor }}>{lastWord}</span>}
      </span>
    </div>
  );
};
