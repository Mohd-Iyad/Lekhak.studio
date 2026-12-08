import React from 'react';
import logoMark from '../assets/brand/logo-mark.png';
import { APP_NAME } from '../brand';

/** The lekhak.studio app tile (from design-proposals/references) with its wordmark. */
export const BrandMark: React.FC<{ size?: 'sm' | 'md' | 'lg'; showName?: boolean }> = ({ size = 'sm', showName = true }) => {
  const box = size === 'lg' ? 'h-12 w-12 rounded-[12px]' : size === 'md' ? 'h-8 w-8 rounded-[8px]' : 'h-5 w-5 rounded-[5px]';
  const text = size === 'lg' ? 'text-[2rem]' : size === 'md' ? 'text-lg' : 'text-[13px]';
  const [first, ...rest] = APP_NAME.split('.');
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <img src={logoMark} alt="" aria-hidden="true" className={`${box} shrink-0 shadow-[0_0_14px_rgba(140,108,240,0.35)]`} draggable={false} />
      {showName && (
        <span className={`${text} font-semibold tracking-tight text-ink leading-none`}>
          {first}
          {rest.length > 0 && <span className="font-normal text-muted">.{rest.join('.')}</span>}
        </span>
      )}
    </span>
  );
};
