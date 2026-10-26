'use client';

import React from 'react';
import { ArrowRight } from 'lucide-react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary-sand' | 'secondary-dark' | 'outline-dark' | 'ghost-link' | 'circle-action';
  size?: 'sm' | 'md' | 'lg';
  withArrow?: boolean;
  children?: React.ReactNode;
  icon?: React.ReactNode;
}

export function Button({
  variant = 'primary-sand',
  size = 'md',
  withArrow = false,
  children,
  icon,
  className = '',
  ...props
}: ButtonProps) {
  // Base classes
  const baseClasses =
    'inline-flex items-center justify-center font-sans font-medium transition-all duration-200 select-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#126e68] focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed';

  // Variant classes
  const variantClasses = {
    'primary-sand':
      'bg-white text-[#126e68] border border-[#126e68]/40 hover:border-[#126e68] hover:bg-[#eef2ed] active:bg-[#eef2ed] shadow-sm hover:shadow-md hover:translate-y-[-1px] rounded-full',
    'secondary-dark':
      'bg-white text-[#126e68] hover:bg-[#eef2ed] active:bg-[#eef2ed] shadow-sm hover:shadow-md rounded-full border border-[#126e68]/40 hover:border-[#126e68]',
    'outline-dark':
      'bg-white/90 backdrop-blur-sm text-[#126e68] hover:bg-[#eef2ed] active:bg-[#eef2ed] border border-[#126e68]/40 hover:border-[#126e68] rounded-full shadow-sm',
    'ghost-link':
      'text-[#126e68] hover:text-[#126e68] underline underline-offset-4 decoration-[#126e68]/40 hover:decoration-[#126e68] font-semibold p-0 !h-auto',
    'circle-action':
      'bg-white text-[#126e68] border border-[#126e68]/40 hover:border-[#126e68] rounded-full shadow-sm hover:scale-105 active:scale-95',
  }[variant];

  // Size classes
  const sizeClasses = {
    sm: 'text-xs px-4 py-2 gap-1.5',
    md: 'text-sm px-6 py-3 gap-2',
    lg: 'text-base px-7 py-3.5 gap-2.5',
  }[size];

  if (variant === 'circle-action') {
    return (
      <button
        className={`${baseClasses} ${variantClasses} w-9 h-9 p-0 flex items-center justify-center shrink-0 ${className}`}
        {...props}
      >
        {icon || <ArrowRight className="w-4 h-4 text-[#126e68]" />}
      </button>
    );
  }

  if (variant === 'ghost-link') {
    return (
      <button
        className={`${baseClasses} ${variantClasses} ${className}`}
        {...props}
      >
        <span>{children}</span>
        {withArrow && <ArrowRight className="w-4 h-4 ml-1.5 transition-transform group-hover:translate-x-1" />}
      </button>
    );
  }

  return (
    <button
      className={`${baseClasses} ${variantClasses} ${sizeClasses} ${className}`}
      {...props}
    >
      {icon && <span className="shrink-0">{icon}</span>}
      <span>{children}</span>
      {withArrow && (
        <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-1 shrink-0" />
      )}
    </button>
  );
}
