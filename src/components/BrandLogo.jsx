import React from 'react';

export function BrandLogo({ size = 36, appName = 'Duetto', showText = true, subtitle }) {
  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <div
        className="relative flex items-center justify-center rounded-xl shrink-0 glass-card"
        style={{ width: size, height: size }}
      >
        <svg
          width={Math.round(size * 0.68)}
          height={Math.round(size * 0.68)}
          viewBox="0 0 48 48"
          fill="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="duettoGrad" x1="0" y1="0" x2="48" y2="48" gradientUnits="userSpaceOnUse">
              <stop stopColor="var(--accent)" />
              <stop offset="1" stopColor="var(--accent-2)" />
            </linearGradient>
          </defs>
          <circle cx="18" cy="24" r="12" fill="url(#duettoGrad)" fillOpacity="0.92" />
          <circle cx="30" cy="24" r="12" fill="var(--accent-2)" fillOpacity="0.68" />
          <path
            d="M24 14.3a12 12 0 0 1 0 19.4 12 12 0 0 1 0-19.4Z"
            fill="#FFFFFF"
            fillOpacity="0.28"
          />
        </svg>
      </div>
      {showText && (
        <div className="min-w-0 leading-tight">
          <div className="font-bold tracking-tight text-white truncate text-base sm:text-lg">
            {appName}
          </div>
          {subtitle && (
            <div className="text-[11px] text-slate-400 truncate">{subtitle}</div>
          )}
        </div>
      )}
    </div>
  );
}
